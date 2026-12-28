# 12. Next steps and exercises

You have built a complete small game and touched every major layer of Rigidity. This chapter summarizes the route and gives you exercises that apply the ideas without holding your hand at every line.

## What you built

| Chapter | Code                                        | Concept                                                                         |
| ------- | ------------------------------------------- | ------------------------------------------------------------------------------- |
| 1       | `package.json`, `index.html`, `src/main.ts` | Host project installing `rigidity`, `pixi.js`, and `gsap` from packages.        |
| 2       | `src/state.ts`, `src/level.ts`, tests       | `PushState`; parser from text directly to initial state; round-trip tests.      |
| 3       | `src/rules.ts`, tests                       | `Rules<S>` with `step`/`isSolved`; `createSession(rules, initialState)`.        |
| 4       | `step` movement                             | Validate → mutate → return deltas, `Session.dispatch`, rejected actions.        |
| 5       | box pushing                                 | Multiple ordered deltas, blocked pushes, clean rejection.                       |
| 6       | `isSolved`, undo/reset tests                | Solved gate, unbounded history, reset-inclusive undo, diff deltas.              |
| 7       | `src/presentation.ts`, `play()`             | Theme, viewport fit, placeholder fallback, keyboard controls.                   |
| 8       | `src/views.ts`                              | View factories, `update`, `zBias`, visual state derived from `(entity, state)`. |
| 9       | hooks in `src/main.ts`                      | Host HUD synchronization with lifecycle hooks.                                  |
| 10      | `src/animator.ts`, `bump` delta             | Custom deltas, default animator composition, finalize restoration.              |
| 11      | `?editor`, dynamic import                   | CodeMirror workbench, parse/session error display, lazy editor bundle.          |

Keep your completed project nearby as a reference while working through the exercises.

## Exercises

### 1. Color a box with a tween binding

The default animator can automatically tween view properties when an entity property changes on any delta naming that entity. In this exercise, add a numeric `glow` field to boxes that is `1` when the box is on a goal and `0` otherwise.

Hints:

- Add the property when creating boxes in `parsePushLevel` (for example `glow: 0`), and add it to your entity type or a `BoxEntity` helper type.
- After every accepted move, recompute `glow` for the moved box (or all boxes) using goals and `samePos`. Since `step` mutates the draft, update it before returning deltas.
- In the box view, declare:
  ```ts
  tween: {
    glow: {
      target: container,
      property: "alpha",
      map: (value) => 0.75 + 0.25 * value,
    },
  },
  ```
  and set `preserveAlpha: true` on the view so mount/snap leave container alpha alone. Make `update` set the alpha from the same mapping so finalize restores it.
- The default animator compares the entity's before and after `glow` whenever a delta names the box, so the `transition` and `bump` deltas emitted by the rules are enough. No new handler is needed.

Test it by pushing boxes onto and off goals, and by undoing/resetting to see the alpha animate back.

### 2. Add a move counter HUD

Store the accepted move count in host code rather than game state:

- In the `transition` hook, increment a counter only when `transition.kind === "step"`.
- For undo, decrement it if there is history, or derive the count from `session.historyLength` and reset semantics. Make sure reset behaves the way you want in the HUD even though the session keeps history.
- Display the counter beside the status text using a separate DOM element outside `#app`.

This is an exercise in keeping derived host UI outside game state while using the transition stream as your event source.

### 3. Mark reachable cells with a layer or overlay

Use a geometric helper to compute reachable floor cells from the player (for example, a bounded flood fill or `bfs` from `rigidity/core`). Draw markers over those cells:

- Try an **overlay**: return a `boolean[][]` mask from `overlays[].mask(state)` and give it a translucent color.
- Or try a **layer** with `zIndex: BACKDROP_Z`, drawing small dots with Pixi `Graphics` in `update(state)`.
- Compare how each behaves across a transition: layers receive `update(state, transition)` during reconcile and `update(state, undefined)` at finalize. Should your markers change immediately or after animation?

### 4. Add a second level and a simple level picker

Keep the same rules and format, add another ASCII string, and host a button or link to switch levels. Create a new `createSession(pushRules, parsePushLevel(text))` for each level and pass it to `play(session, { ... })` or tear down the previous handle with `destroy()`. Think about whether you want per-level history (each session has its own) or game-wide progress.

### 5. Add a host-side pause or restart button

Use `runtime.undo()`, `runtime.reset()`, and `runtime.quit()` from host DOM controls. Because `quit()` returns a promise and runs hooks, wait for it before removing or replacing the host UI. Try wiring a button that calls `handle.runtime.reset()` during an in-flight animation: it should cancel the animation and apply the reset.

### 6. Read one channel of the guide

Pick a topic you used only mechanically in the tutorial and read its chapter in the [guide](../guide/index.md):

- [How a game runs a turn](../guide/01-execution-model.md) and [deltas in depth](../guide/05-deltas.md) explain the model behind chapters 4–6 and 10.
- [Entity views and bindings](../guide/07-entity-views.md) and [the default animator](../guide/09-animation.md) go well beyond the shapes and bump.
- [Runtime and input](../guide/11-runtime-and-input.md) and [lifecycle hooks](../guide/12-hooks.md) cover the edge cases of interruption, teardown, and async hooks.
- [Integration and deployment](../guide/14-integration.md) covers taking the project to a static host.

For exact signatures and member descriptions, keep the generated [API reference](../reference/index.md) handy.

You now know enough to build another grid puzzle. The next step is choosing which rules and presentation pieces your new game needs — and replacing any layer that gets in your way.
