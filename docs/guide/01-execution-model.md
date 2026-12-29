# 1. How a game runs a turn

When we press a key in a Rigidity game, a small pipeline runs. A rule decides whether the action is legal, the session records the new state, and the runtime asks the presentation to animate the change. Seeing that pipeline clearly makes every other part of the framework easier to place.

## The cast

| Value                                 | Produced by                                            | Consumed by                                     |
| ------------------------------------- | ------------------------------------------------------ | ----------------------------------------------- |
| **State** `S`                         | Host/parser initial state; `Rules.step` mutates drafts | `Session` history, entity visuals/layers, hooks |
| **Action** `A`                        | Host input bindings or direct dispatch                 | `Session.dispatch`, `Rules.step`                |
| **Delta**                             | `Rules.step`; `Session` for undo/reset                 | Animator, hooks, custom layers                  |
| **Transition** `Transition<S, A>`     | `Session.dispatch`, `undo`, `reset`                    | `GameRuntime`, animator, hooks                  |
| **Presentation** `Presentation<S, A>` | Game author                                            | `GameRuntime`, entity visuals, layers, animator |
| **Game** `Game<S, A>`                 | Game author: `{ rules, presentation }`                 | `GameRuntime`, `play`, workbench                |

State is plain data: a map, entities, and any game-specific fields. A delta is a tagged plain object describing one effect. A transition packages one accepted change. Actions are typed by the game's action type `A`.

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

The session keeps one array of snapshots from the initial state to the current state. Appending the accepted draft to that array makes it the current state; earlier entries remain available as undo history.

Inside `step`:

- Returning `null` rejects the action. The draft is discarded, so no history entry, transition, or animation is produced.
- Returning an array (possibly empty) accepts the action. The draft becomes the current state and the ordered deltas describe the change for the presentation.

Deltas are not a diff. They are the rule's explicit description of what happened. A move may emit one `transition` delta; a push may emit two in the desired presentation order. Two actions reaching the same state may emit different deltas, letting animation express _how_ the state changed rather than only what the final state is.

Undo and reset have no rule action to call, so the session derives deltas by diffing the before and after states. They produce ordinary transitions that enter the same pipeline.

## The runtime's phases

### 1. Reconcile

Using `transition.before` and `transition.after`, the runtime matches entities by `id`:

- An entity only in `after` gets a new visual in a runtime host at its after-state projected pixel position.
- An entity in both states keeps its existing visual and host untouched. The runtime does not call `visual.update`; the animator owns every visual change through deltas, tween bindings, and registered motions. Hosts are re-sorted from the after state. If the entity keeps the same `id` but changes `type`, the old visual is destroyed and a new one is created from the new type definition.
- An entity only in `before` keeps its visual alive temporarily as a pending removal and is destroyed after the animator finishes.
- If the map's column or row count changed, the runtime recomputes the projection and lays out layers and visuals for the after state before matching hosts.
- Custom layers receive `update(afterState, transition)`.

### 2. Animate

The runtime calls `animator.play(transition)` and awaits it. The animator receives the typed transition (`kind`, `action`, `before`, `after`, `deltas`) and works through the current `Projection` and entity handles. The default animator builds a GSAP timeline from deltas and registered motions. A custom animator may do anything asynchronous as long as `play` resolves when the animation finishes or is cancelled.

### 3. Finalize cleanup

After animation settles or is cancelled, the runtime:

1. Destroys visuals and hosts pending removal.
2. Re-sorts entity hosts and calls custom layers with `(afterState, undefined)`.

The runtime does not move or restyle survivors here. Every position, alpha, tint, or transform change during a turn must be produced by the animator from a delta, tween binding, or registered motion. A state change without a corresponding delta or motion therefore leaves the visual as it was; deltas are the presentation contract, not optional hints. A custom motion that changes visual properties is responsible for leaving them at the values the next turn expects.

### 4. Hooks and solved presentation

The runtime calls `hooks.transition(transition, ctx)`. If the transition was a `step` that made the session solved, it then calls `presentation.lifecycle.solved` and finally `hooks.solved(transition, ctx)`. All of these may be async. While they run, the transition is still busy and game actions remain locked. Undo and reset never trigger the solved presentation, even when they land on a solved state.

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

## Visual ownership contract

> **On mount, the runtime calls `layout(projection)` and leaves all transition-time visual changes to the animator.**

- `layout(projection)` builds and sizes pixel geometry for the current projection. It is called once when the visual mounts and again on viewport or grid-extent changes.
- The runtime never calls `visual.update` automatically. `update` is an optional manual hook for a custom motion or lifecycle callback that must replace appearance wholesale.
- Movement, fades, textures, tints, and other changes during turns come from deltas, declared `tween` bindings, and registered motions. The default animator ends its tweens at their targets; zero-duration tweens apply their targets immediately.
- The runtime owns each entity host for initial placement, relayout, and row order, and owns entity lifecycle; animator motions may drive host position or alpha during turns. There are no `managed` or `preserveAlpha` flags.
- Visuals declare tweenable numeric properties explicitly through `tween` bindings. Rigidity cannot guess mappings from arbitrary drawing code.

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

The control gate is weaker: undo, reset, and quit can interrupt animations and pending hooks. Starting undo or reset while busy:

1. increments the runtime transition generation;
2. calls `animator.cancel?.()`, which must stop work and resolve the old `play` promise;
3. starts the new transition immediately.

The old pipeline checks the generation after each awaited point and returns early, skipping remaining cleanup and hooks. The new transition reconciles and finalizes its own after state. An animator's `cancel()` must resolve its pending promise, or old async work stays parked.

A `play` promise that never resolves locks game actions indefinitely because `busy` never clears; undo, reset, and quit remain available. Treat a stuck animator promise as a bug, not a pause feature.

Quit follows a different path: it disables new work, detaches input, cancels active animation, starts `hooks.quit` and `presentation.lifecycle.leave` concurrently, waits for both, destroys the scene, then runs `hooks.closed`. Pending transition and solved work is suppressed by generation and closing checks. `unmount()` is the quieter host teardown path: it runs `leave`, destroys the scene, then runs `closed` without calling `hooks.quit`.

## Why flat terminal deltas?

Many animation systems model motion as a tree or graph with groups, sequences, delays, and reusable templates. Rigidity deliberately keeps deltas as **terminal descriptions** with array order for sequencing; choreography lives in animator motions or custom animators. A motion tree would require expansion rules, serialization, cancellation across nested effects, interaction with diff-derived undo/reset transitions, and renderer registration. That surface area is not worth it for a framework whose core is testable state transitions.

Rules are ordinary TypeScript functions. A game may split them into helper modules or build its own motion helpers over deltas without changing `Session` or `GameRuntime`.

## Invariants and consequences

- **State is plain, cloneable data.** No display objects, DOM, or functions; rules mutate drafts only.
- **Entity `id` values are stable within a session.** Visuals match by `id`; removing and re-adding an entity creates a new identity. Games with a persistent cast hide or restyle visuals instead.
- **Projection extent follows map dimensions and viewport.** Built-in layers redraw from state; dynamic terrain is best represented as entities, visuals, layers, or by remounting.
- **Only solved or unsolved.** There is no loss status; failure can be host-derived or host UI.
- **History is per session and unbounded.** Host-level progression and cross-level undo live outside sessions; a host can save a cloned history and restore it with `restoreSession` or the runtime's `history` option.
- **Rules emit deltas; the runtime invents no state changes.** Presentation reads state and transitions but never mutates `session.state`.
- **The host owns the environment.** `GameRuntime` mounts into a host stage; `play()` is a convenient wrapper, not a full game shell.

A useful sanity check with the tutorial project running is to set the animator's move duration to `0` and make a move. Even with zero-duration motion, the transition still goes through reconciliation, `animator.play` (which applies target values), cleanup, and hooks. Only visible tweening disappears. Pushing a box into a wall produces no status change, history entry, or hook call because rejection happens before a transition exists.
