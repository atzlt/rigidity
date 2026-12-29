# Guide

Rigidity is a framework for grid-based, turn-based puzzle games built on PixiJS and GSAP. The [tutorial](../tutorial/index.md) builds a complete small game step by step; the guide explains the ideas, contracts, and decisions behind the API. Exact signatures and member descriptions live in the generated [API reference](../reference/index.md).

## The three packages

Rigidity is split into three entry points so a game can take only the parts it needs:

| Entry point              | What it provides                                                                                                                                                                                         | What it deliberately avoids                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `@atzlt/rigidity/core`   | State types, entity/core helpers, `Rules<S, A>`, `Delta`, `Session<S, A>`, and `Transition<S, A>`.                                                                                                       | DOM, rendering, GSAP, animation.                                      |
| `@atzlt/rigidity/pixi`   | Projection, entity visuals, ordered layers (default board/entity layers plus custom layers), default and extensible animator, `GameRuntime`, explicit typed input, `play()`, and presentation lifecycle. | Game-specific rules, global themes, placeholder art, asset ownership. |
| `@atzlt/rigidity/editor` | `mountWorkbench`, a semantic CodeMirror editor shell for level text and embedded gameplay.                                                                                                               | Gameplay logic, screens, menus, injected page styling.                |

The split marks the boundary between **what happened** (state changes and deltas) and **what it looks like** (entity visuals, layers, animation, presentation lifecycle, and host UI). Rules stay testable without a browser, and presentation can change without touching rules.

## Chapters

1. [How a game runs a turn](./01-execution-model.md) — the pieces involved in one turn, the runtime pipeline, visual ownership, interruption, and flat deltas.
2. [Rules, state, and entities](./02-rules-and-state.md) — plain state, typed actions, entity helpers, `step`, `isSolved`, and cloning.
3. [Levels and text formats](./03-level-formats.md) — parsing text into initial state and describing a `LevelFormat<S>`.
4. [Sessions, transitions, and history](./04-sessions-and-history.md) — dispatch, state history, restoration, status, and diff-derived undo/reset deltas.
5. [Deltas in depth](./05-deltas.md) — conventional shapes, custom deltas, ordering, and what rules promise presentation.
6. [Presentation, projection, and layers](./06-presentation-and-theme.md) — `Presentation<S, A>`, projection and composition, the default layer stack, input bindings, and viewport.
7. [Entity visuals and bindings](./07-entity-views.md) — choosing sprite specs or custom factories, visual ownership, tween bindings, asset loading, and entity lifecycle.
8. [Layers and shared context](./08-overlays-and-layers.md) — custom layer definitions, `Layer`, `boardLayer`, multiple `entityLayer`s, ordered stacks, and `VisualContext.shared`.
9. [The default animator](./09-animation.md) — timing, built-in motions, projection-based movement, spawn/despawn host fades, bindings, and cancellation.
10. [Custom animation](./10-custom-animation.md) — registering motions, overriding built-ins, custom animator factories, and async safety.
11. [Runtime and input](./11-runtime-and-input.md) — `Game<S, A>`, `GameRuntime` versus `play()`, viewport and projection, locking, and explicit typed key bindings.
12. [Lifecycle hooks](./12-hooks.md) — hook and presentation lifecycle ordering, async and error behavior, and solved presentation.
13. [Level workbench](./13-workbench.md) — game-only options, semantic host-styled DOM, embedded `play`, drafts, and the handle.
14. [Integration and deployment](./14-integration.md) — package installation, host responsibilities, assets and levels, and static hosting.
15. [Boundaries and design decisions](./15-boundaries.md) — ownership, extension points, and deliberate limits of the runtime model.
