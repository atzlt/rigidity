# 1. How a game runs a turn

This chapter gives a complete mental model of one action: from key press to settled board, rejection path, interruption, and why Rigidity uses flat deltas.

## The cast

| Value                                 | Produced by                                            | Consumed by                                     |
| ------------------------------------- | ------------------------------------------------------ | ----------------------------------------------- |
| **State** `S`                         | Host/parser initial state; `Rules.step` mutates drafts | `Session`, entity visuals/layers, hooks         |
| **Action** `A`                        | Host input bindings or direct dispatch                 | `Session.dispatch`, `Rules.step`                |
| **Delta**                             | `Rules.step`; `Session` for undo/reset                 | Animator, hooks                                 |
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
          → history.push(current); current = draft
          → solved = rules.isSolved(draft)
          → return Transition { kind: "step", action: "right", before, after, deltas }
      → runtime starts the transition pipeline
```

Inside `step`:

- Return `null` to reject the action. The draft is discarded; no history, transition, or animation.
- Return an array (possibly empty) to accept. The draft becomes the current state and the ordered deltas are the animation description.

Deltas are not a diff. They are the rule's explicit description of what happened. A move may emit one `transition` delta; a push may emit two in the desired presentation order. Two actions reaching the same state may emit different deltas, letting animation express _how_ the state changed.

Undo and reset have no rule action, so the session derives deltas by diffing before and after states. They produce ordinary transitions entering the same pipeline.

## The runtime's phases

### 1. Reconcile

Using `transition.before` and `transition.after`, the runtime matches entities by `id`:

- An entity only in `after` gets a new visual in a runtime host at its after-state projected pixel position.
- An entity in both states keeps its existing visual/host untouched. The runtime does not call `visual.update`; the animator owns every visual change through deltas, tween bindings, and registered motions. Hosts are re-sorted from after state.
- An entity only in `before` keeps its visual alive temporarily (pending removal) and is destroyed after the animator finishes.
- If an entity keeps the same `id` but changes `type`, the old visual is destroyed and a new one is created from the new type definition.
- Custom layers receive `update(afterState, transition)`.

### 2. Animate

The runtime calls `animator.play(transition)` and awaits it. The animator receives the typed transition (`kind`, `action`, `before`, `after`, `deltas`) and works through the current `Projection` and entity handles. The default animator builds a GSAP timeline from deltas and registered motions; a custom animator may do anything asynchronous as long as `play` resolves when finished or cancelled.

### 3. Finalize cleanup

After animation settles (or is cancelled), the runtime:

1. Destroys visuals/hosts pending removal.
2. Re-sorts entity hosts and calls custom layers with `(afterState, undefined)`.

The runtime does not move or restyle survivors here. Every position, alpha, tint, or transform change must be produced by the animator from a delta, tween binding, or registered motion. A state change without a corresponding delta therefore leaves the visual unchanged—deltas are the presentation contract, not optional hints. A custom motion that changes visual properties when a turn ends is responsible for leaving them at the desired values.

### 4. Hooks and solved presentation

The runtime calls `hooks.transition(transition, ctx)`. If the transition was a `step` that made the session solved, it then calls `presentation.lifecycle.solved` and finally `hooks.solved(transition, ctx)`. All may be async. While they run, the transition is still busy and game actions remain locked.

```text
action accepted (canAct)
  ├─ reconcile entity hosts/layers(after, transition)
  ├─ await animator.play(transition)
  ├─ cleanup removed hosts, update layers(after)
  ├─ await hooks.transition(transition)
  ├─ if solved step:
  │    await presentation.lifecycle.solved
  │    await hooks.solved(transition)
  └─ busy = false → next action accepted
```

## Visual ownership contract

> **On mount, the runtime calls `layout(projection)` and leaves all transition-time visual changes to the animator.**

- `layout(projection)` builds/sizes the visual for the current projection; it is called once when the visual mounts and again on viewport or grid-extent changes.
- Runtime never calls `visual.update` automatically. `update` is an optional manual hook for a custom motion or lifecycle that must replace appearance wholesale.
- Movement, fades, textures, tints, and other changes during turns come from deltas, declared `tween` bindings, and registered motions. The default animator ends its tweens at their targets; zero-duration tweens apply their targets immediately.
- The runtime owns each entity host (`host` position for initial placement/relayout, row order) and entity lifecycle; animator motions may drive host position/alpha during turns. There are no `managed` or `preserveAlpha` flags.
- Visuals declare tweenable numeric properties explicitly through `tween` bindings. Rigidity cannot guess mappings from arbitrary drawing code.

## Rejection, locking, and interruption

`runtime.dispatch(action)` returns `null` without calling the session when:

- the runtime is not mounted or `start`/presentation `enter` has not finished;
- a transition, animation, or hook is still running (`busy`);
- the runtime is closing;
- the session is already solved.

The session also returns `null` when rules reject the action or the level is solved; no history/animation occurs.

| Capability                            | Requires                                            |
| ------------------------------------- | --------------------------------------------------- |
| Game action (`dispatch`, action keys) | Mounted, started, idle, not closing, level unsolved |
| Control (`undo`, `reset`, `quit`)     | Mounted, not closing                                |

The control gate is weaker: undo/reset/quit can interrupt animations and pending hooks. Starting undo/reset while busy:

1. increments runtime transition generation;
2. calls `animator.cancel?.()`, which must stop work and resolve the old `play` promise;
3. starts the new transition immediately.

The old pipeline checks generation after each awaited point and returns early, skipping remaining finalize/hooks. New transition reconciles/finalizes its own after state. An animator's `cancel()` must resolve its pending promise or old async work stays parked.

A `play` promise that never resolves locks game actions indefinitely because `busy` never clears; undo/reset/quit remain available. Treat a stuck animator promise as a bug, not a pause feature.

Quit differs: it disables new work, detaches input, cancels active animation, starts `hooks.quit` and `presentation.lifecycle.leave`, waits for them, destroys the scene, then runs `hooks.closed`. Pending transition/solved work from the cancelled animation is suppressed by generation/closing checks.

## Why flat terminal deltas?

Many animation systems model motion as a tree/graph with groups, sequences, delays, and reusable templates. Rigidity deliberately keeps deltas **terminal descriptions** with array order for sequencing; choreography lives in animator motions/custom animators. A motion tree would require expansion rules, serialization, cancellation semantics across nested effects, interaction with diff-derived undo/reset transitions, and renderer registration. That surface area is not worth it for a framework whose core is testable state transitions.

Rigidity rules are ordinary TypeScript functions; a game may split them into helper modules or build its own motion helpers over deltas. `Session` and `GameRuntime` need no changes.

## Invariants and consequences

- **State is plain, cloneable data.** No display objects, DOM, or functions; rules mutate drafts only.
- **Entity `id` values are stable within a session.** Visuals match by `id`; removing and re-adding creates a new identity. Games with persistent casts hide/restyle visuals instead.
- **Projection extent follows map dimensions and viewport.** Built-in layers redraw from state; dynamic terrain is best represented as entities/visuals/layers or by remounting.
- **Only solved or unsolved.** No loss status; failure can be host-derived/UI.
- **History is per-session and unbounded.** Host-level progression/cross-level undo lives outside.
- **Rules emit deltas; runtime invents no state changes.** Presentation reads state/transitions but never mutates `session.state`.
- **Host owns environment.** `GameRuntime` mounts into a host stage; `play()` is a convenience wrapper, not a full game shell.

## Try it yourself

With the tutorial project running, temporarily set the animator's move duration to `0` and make a move. Even with zero-duration motion, the transition still goes through reconciliation, `animator.play` (which applies target values immediately), cleanup, and hooks. Only visible tweening disappears.

Then try pushing a box into a wall: no status change, history entry, or hook call occurs. Rejection happens before a transition exists.

## Where next

You now have the full lifecycle. [Chapter 2](./02-rules-and-state.md) covers state and rules; to study presentation first, jump to [chapter 6](./06-presentation-and-theme.md).
