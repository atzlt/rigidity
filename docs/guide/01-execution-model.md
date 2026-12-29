# 1. How a game runs a turn

When we press a key in a Rigidity game, a small pipeline runs. A rule decides whether the action makes sense, a session records the new state, and the runtime asks the presentation to show what changed.

## The pieces of a turn

A game works with a handful of values, each with one job:

- **State** `S` is a plain-data snapshot of the puzzle: its map, its entities, and any game-specific fields. A parser or host creates the first state, and rules produce new states from it.
- **Action** `A` is a typed value that means "the player wants to do this". It might be a direction, an interact command, or anything else the game defines. Input bindings or direct dispatches supply actions.
- **Delta** is an object describing one effect of an accepted action, such as moving an entity. Rules return deltas for the presentation to animate.
- **Session** stores a level's state history. It accepts or rejects actions, computes whether the level is solved, and returns transitions.
- **Transition** `Transition<S, A>` describes one accepted change: its kind, the state before and after, and its deltas.
- **Presentation** `Presentation<S, A>` configures how the game is drawn and controlled: projection, entity visuals, layers, animation, input, and visual lifecycle callbacks.
- **Game** `Game<S, A>` pairs its rules and presentation in `{ rules, presentation }`. The definition owns no mounted resources and can be reused.
- **Runtime** `GameRuntime<S, A>` connects a game and session to a Pixi stage. It creates and updates visuals, runs animations and hooks, and handles input.

Rules produce state and deltas, the session packages the change as a transition, and the runtime turns that transition into visible behavior.

## A step, in slow motion

Suppose the player presses the right arrow in a game whose action type is `Direction | "interact"` and whose input binds `ArrowRight` to `"right"`:

```text
keydown "ArrowRight"
  → runtime reads presentation.input.actions["ArrowRight"] → "right"
  → runtime.dispatch("right")
      → session.dispatch("right")
          → draft = clone(current)
          → deltas = rules.step(draft, "right")
          → if deltas === null: discard, return null
          → history.push(draft)
          → solved = rules.isSolved(draft)
          → return Transition { kind: "step", action: "right", before, after: draft, deltas }
      → runtime starts the transition pipeline
```

The session keeps one array of snapshots from the initial state to the current state. Appending the accepted draft makes it the current state; every earlier entry remains available as undo history.

Inside `step`, returning `null` rejects the action. The draft is discarded, so there is no history entry, transition, or animation. Returning an array — possibly an empty array — accepts the action. The draft becomes the current state, and the ordered deltas describe the change for the presentation.

Deltas are not a diff of the states. They are the rule's explicit description of what happened. A move might emit one `transition` delta; a push might emit two in the order the presentation should process them. Two different actions that reach the same final state can emit different deltas, so animation can express _how_ the state changed rather than only what the final state is.

Undo and reset have no rule action to call, so the session derives their deltas by comparing before and after. They still produce ordinary transitions that enter the same pipeline.

## The runtime's four stages

Once a transition exists, the runtime moves through four stages.

### 1. Reconcile

The runtime compares `transition.before` and `transition.after` and matches entities by `id`:

- An entity only in `after` gets a new visual inside a runtime-owned host container (the container that positions and sorts the entity's visual) at its after-state projected pixel position.
- An entity in both states keeps its existing visual and host. The animator applies transition-time changes through deltas, tween bindings, or registered motions. Hosts are re-sorted from the after state. If the entity keeps the same `id` but changes `type`, or moves to a different entity layer, the old visual is destroyed and a new one is created from the new definition.
- An entity only in `before` keeps its visual alive as a pending removal and is destroyed after the animator finishes.
- If the map's column or row count changed, the runtime recomputes the projection and lays out layers and visuals for the after state before matching hosts.
- Custom layers receive `update(afterState, transition)`.

### 2. Animate

The runtime calls `animator.play(transition)` and awaits it. The animator receives the full transition (`kind`, `action`, `before`, `after`, `deltas`) and works through the current projection and entity handles. The default animator builds a GSAP timeline from deltas and registered motions. A custom animator may do anything asynchronous as long as `play` resolves when its work finishes or is cancelled.

### 3. Finalize cleanup

After the animation settles or is cancelled, the runtime:

1. destroys visuals and hosts pending removal;
2. re-sorts entity hosts and calls custom layers with `(afterState, undefined)`.

The animator owns every transition-time change to surviving positions and display properties. A state change without a corresponding delta, binding, or motion leaves the corresponding visual unchanged; deltas are the presentation contract, not optional hints. Before its `play()` promise resolves, the animator must leave survivors in the representation the next turn expects.

### 4. Hooks and solved presentation

The runtime calls `hooks.transition(transition, ctx)`. If the transition was a `step` that made the session solved, it then calls `presentation.lifecycle.solved` and finally `hooks.solved(transition, ctx)`. All of these may be asynchronous. While they run, the runtime is still busy and game actions remain locked. Undo and reset never trigger the solved presentation, even when they land on a solved state.

```text
action accepted (inputEnabled)
  ├─ reconcile entity hosts/layers/projection(after, transition)
  ├─ await animator.play(transition)
  ├─ cleanup removed hosts, update layers(after)
  ├─ await hooks.transition(transition)
  ├─ if kind === "step" and session solved:
  │    await presentation.lifecycle.solved
  │    await hooks.solved(transition)
  └─ busy = false → next action accepted
```

## Visual ownership

The runtime and the animation code share a simple contract:

> **On mount, the runtime lays out geometry for the current projection and leaves all transition-time visual changes to the animator.**

- `layout(projection)` builds and sizes pixel geometry for the current projection. It runs when a visual or layer mounts and again when the viewport or grid extent changes.
- `visual.update(entity, state)` applies a manual appearance refresh. Implement it when a custom visual must re-read state-derived values such as texture or visibility, then call it from the motion that handles the transition. For numeric values that should interpolate automatically, use `tween` bindings; for other animation, add work in a registered motion.
- Movement, fades, textures, tints, and other changes during turns come from deltas, declared `tween` bindings, and registered motions. The default animator ends its tweens at their targets; zero-duration tweens apply their targets immediately.
- The runtime owns each entity host for initial placement, relayout, and row order, and it owns entity lifecycle. Animator motions may drive host position or alpha during turns.
- Visuals declare tweenable numeric properties explicitly through `tween` bindings. Rigidity cannot infer mappings from arbitrary drawing code.

## Rejection, locking, and interruption

`runtime.dispatch(action)` returns `null` without calling the session when:

- the runtime is not mounted or presentation `enter` / `hooks.start` has not finished;
- a transition, animation, or hook is still running (`busy`);
- the runtime is closing;
- the session is already solved.

The session also returns `null` when rules reject the action or the level is solved; no history entry or animation occurs.

| Capability                            | Requires                                            |
| ------------------------------------- | --------------------------------------------------- |
| Game action (`dispatch`, action keys) | Mounted, started, idle, not closing, level unsolved |
| Control (`undo`, `reset`, `quit`)     | Mounted, not closing                                |

The control gate is deliberately weaker. Undo, reset, and quit can interrupt animations and pending hooks. Starting undo or reset while busy:

1. increments the runtime transition generation;
2. calls `animator.cancel?.()`, which must stop work and resolve the old `play` promise;
3. starts the new transition immediately.

The old pipeline checks the generation after each awaited point and returns early, skipping remaining cleanup and hooks. The new transition reconciles and finalizes its own after state. An animator's `cancel()` must resolve its pending promise, or old asynchronous work stays parked.

Likewise, a `play` promise that never resolves locks game actions indefinitely because the runtime stays busy. Undo, reset, and quit remain available. Treat a stuck animator promise as a bug, not a pause feature.

Quit follows a different path: it disables new work, detaches input, cancels active animation, starts `hooks.quit` and `presentation.lifecycle.leave` concurrently, waits for both, destroys the scene, and then runs `hooks.closed`. Pending transition and solved work is suppressed by generation and closing checks. `unmount()` is the quieter host teardown path: it runs `leave`, destroys the scene, and then runs `closed` without calling `hooks.quit`.

## Keep effect descriptions simple

A delta says what changed; it does not contain a nested animation plan. The rule returns an ordered list such as `[playerMove, boxMove]`, and the animator decides whether those effects run together or in sequence. This keeps game rules independent of animation timing: the same deltas can be tested without rendering, animated differently by another presentation, or interpreted by a custom animator.

If a game needs reusable choreography, put that logic in motion handlers or a custom animator. The session still records ordinary state snapshots and transitions, so custom presentation does not change how dispatch, undo, or reset work.

## Invariants and consequences

- **State is plain, cloneable data.** No display objects, DOM nodes, or functions; rules mutate drafts only.
- **Entity `id` values are stable within a session.** Visuals match by `id`; removing and re-adding an entity creates a new identity. Games with a persistent cast hide or restyle visuals instead.
- **Projection extent follows map dimensions and viewport.** Built-in layers redraw from state; dynamic terrain is best represented as entities, visuals, layers, or by remounting.
- **Only solved or unsolved.** There is no loss status; failure can be host-derived or host UI.
- **History is per session and unbounded.** Host-level progression and cross-level undo live outside sessions; a host can save a cloned history and restore it with `restoreSession` or the runtime's `history` option.
- **Rules emit deltas; the runtime invents no state changes.** Presentation reads state and transitions but never mutates `session.state`.
- **The host owns the environment.** `GameRuntime` mounts into a host stage; `play()` is a convenient wrapper, not a full game shell.

Setting the animator's move duration to `0` still runs the transition through reconciliation, `animator.play` (which applies target values), cleanup, and hooks; only visible tweening disappears. A rejected action produces no status change, history entry, or hook call because rejection happens before a transition exists.
