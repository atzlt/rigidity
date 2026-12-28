# Guide

This guide is the long-form explanation of how Rigidity works and why it is shaped the way it is. The [tutorial](../tutorial/index.md) gives you a guided build; this guide is for understanding the model well enough to design your own rules, views, and animations, and to know which layer to reach for when the defaults are not enough.

You can read the chapters in order, or use the overview below to jump to a topic. Each chapter explains concepts in prose, shows concrete TypeScript examples, and calls out common mistakes and extension points. Exact signatures and member descriptions live in the generated [API reference](../reference/index.md).

## The three packages

Rigidity is split into three entry points so a game only pulls in what it needs:

| Entry point       | What it provides                                                                     | What it deliberately avoids              |
| ----------------- | ------------------------------------------------------------------------------------ | ---------------------------------------- |
| `rigidity/core`   | State types, entity and geometry helpers, `Rules`, `Delta`, `Session`, `Transition`. | DOM, rendering, GSAP, animation.         |
| `rigidity/pixi`   | Theme and layout, views, overlays, layers, animator, `GameRuntime`, input, `play()`. | Game-specific rules and asset ownership. |
| `rigidity/editor` | `mountWorkbench`, a CodeMirror editor for level text and embedded gameplay.          | Gameplay logic, screens, menus.          |

The split is not just packaging. It marks the boundary between **what happened** (a state change and its deltas) and **what it should look like** (views, animators, and host UI). Keeping that boundary explicit makes logic testable without a browser and presentation replaceable without touching rules.

## The short version of the flow

1. `Session.dispatch(action)` clones the state and calls `Rules.step(draft, action)`.
2. `step` either returns `null` (rejected, draft discarded) or returns an ordered list of `Delta`s (accepted, draft becomes the new state).
3. The session wraps the change in a `Transition` with full `before` and `after` snapshots.
4. `GameRuntime` reconciles views, updates layers and overlays, plays an animator with the deltas, snaps everything to the after state, and runs lifecycle hooks.

Everything else in Rigidity elaborates on or replaces one of those steps.

## Chapters

1. [How a game runs a turn](./01-execution-model.md) — the full lifecycle, the stability contract, interruption, and why deltas are flat and terminal.
2. [Rules, state, and entities](./02-rules-and-state.md) — designing state and rules, entity helpers, geometry, and writing `step` so rejected actions stay clean.
3. [Levels and text formats](./03-level-formats.md) — turning text directly into an initial game state and round-tripping with `LevelFormat<S>`.
4. [Sessions, transitions, and history](./04-sessions-and-history.md) — dispatch, undo, reset, unbounded history, status, and state-diffed deltas.
5. [Deltas in depth](./05-deltas.md) — the delta contract, conventional shapes, custom deltas, ordering, and how deltas interact with animation.
6. [Presentation, theme, and layout](./06-presentation-and-theme.md) — the presentation object, theme defaults, viewport layout, stacking bands, and fallback behavior.
7. [Entity views and bindings](./07-entity-views.md) — sprite specs, factories, the `EntityView` contract, lifecycle, and tween bindings.
8. [Overlays, layers, and shared context](./08-overlays-and-layers.md) — board-wide drawing, transition-aware updates, and runtime-local coordination.
9. [The default animator](./09-animation.md) — how the built-in delta animator builds and plays its GSAP timeline, and how to shape it with data.
10. [Custom animation](./10-custom-animation.md) — composing delta handlers, writing a custom animator, cancellation, and async effects.
11. [Runtime and input](./11-runtime-and-input.md) — hosting a board, `GameRuntime` versus `play()`, viewports, action locking, and keyboard input.
12. [Lifecycle hooks](./12-hooks.md) — using `start`, `transition`, `solved`, `quit`, and `closed`, with their async and teardown semantics.
13. [Level workbench](./13-workbench.md) — the optional CodeMirror tool, its options, and how to integrate it with a host.
14. [Integration and deployment](./14-integration.md) — dependency installation, duplicate peer copies, asset and level bundling, and static hosting.
15. [Boundaries and design decisions](./15-boundaries.md) — deliberate limits, compatibility notes, and where to extend the framework.

## A note on examples

Most examples are deliberately small variations on a grid puzzle. They are written against the conceptual types, not copied from any one game, so you can adapt entity names and delta tags directly. Code fences marked `ts` are normal TypeScript; code fences marked `text` show execution traces or diagrams.
