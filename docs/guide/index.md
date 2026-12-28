# Guide

This guide is the long-form explanation of how Rigidity works and why it is shaped the way it is. The [tutorial](../tutorial/index.md) gives you a guided build; this guide helps you design your own rules, visuals, layers, and animations and know which seam to use when defaults are not enough.

Read chapters in order or jump to a topic below. Exact signatures and member descriptions live in the generated [API reference](../reference/index.md).

## The three packages

Rigidity is split into three entry points so a game only pulls in what it needs:

| Entry point       | What it provides                                                                                                                                                                              | What it deliberately avoids                                           |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `rigidity/core`   | State types, entity/geometry helpers, `Rules<S, A>`, `Delta`, `Session<S, A>`, `Transition<S, A>`.                                                                                            | DOM, rendering, GSAP, animation.                                      |
| `rigidity/pixi`   | Projection, entity visuals, ordered layers (default board/entity layers + custom layers), default/extensible animator, `GameRuntime`, explicit typed input, `play()`, presentation lifecycle. | Game-specific rules, global themes, placeholder art, asset ownership. |
| `rigidity/editor` | `mountWorkbench`, a semantic CodeMirror editor shell for level text and embedded gameplay.                                                                                                    | Gameplay logic, screens, menus, injected page styling.                |

The split marks the boundary between **what happened** (state change and deltas) and **what it looks like** (entity visuals, layers, animator, presentation lifecycle, host UI). Logic is testable without a browser and presentation is replaceable without touching rules.

## The short version of the flow

1. `Session.dispatch(action: A)` clones state and calls `Rules<S, A>.step(draft, action)`.
2. `step` returns `null` (rejected, draft discarded) or an ordered `Delta[]` (accepted, draft becomes new state).
3. The session wraps the change in `Transition<S, A>` with full `before`/`after` snapshots.
4. `GameRuntime` reconciles entity visuals/hosts, updates layers, projects cells to pixels, plays the animator, finalizes/snaps, runs `hooks.transition`, then for a solved step runs `presentation.lifecycle.solved` and `hooks.solved`.

## Chapters

1. [How a game runs a turn](./01-execution-model.md) — lifecycle, stability contract, interruption, flat deltas.
2. [Rules, state, and entities](./02-rules-and-state.md) — state design, typed actions, entity/geometry helpers, `step`/`isSolved`/deltas.
3. [Levels and text formats](./03-level-formats.md) — parsing text directly into state and `LevelFormat<S>`.
4. [Sessions, transitions, and history](./04-sessions-and-history.md) — typed dispatch, unbounded history, status, diff-derived undo/reset deltas.
5. [Deltas in depth](./05-deltas.md) — conventional shapes, custom deltas, ordering, automatic binding tweening.
6. [Presentation, projection, and layers](./06-presentation-and-theme.md) — `Presentation<S,A>`, projection/composition, default layer stack, input bindings, viewport.
7. [Entity visuals and bindings](./07-entity-views.md) — sprite specs, `EntityVisual` factories, runtime hosts, `update`/`layout`/`order`/`tween`, assets.
8. [Layers and shared context](./08-overlays-and-layers.md) — custom layers, `boardLayer`, multiple `entityLayer`s, ordered stack, `VisualContext.shared`.
9. [The default animator](./09-animation.md) — timing, built-in motions, projection-based movement, spawn/despawn host fades, bindings, cancellation.
10. [Custom animation](./10-custom-animation.md) — registering motions, overriding built-ins, custom animator factories, async safety.
11. [Runtime and input](./11-runtime-and-input.md) — `Game<S,A>`, `GameRuntime` vs `play()`, viewport/projection, locking, explicit typed key bindings.
12. [Lifecycle hooks](./12-hooks.md) — hooks and presentation lifecycle ordering, async/error behavior, solved presentation.
13. [Level workbench](./13-workbench.md) — game-only options, semantic host-styled DOM, embedded `play`, drafts, handle.
14. [Integration and deployment](./14-integration.md) — package installation, host responsibilities, assets/levels, static hosting.
15. [Boundaries and design decisions](./15-boundaries.md) — deliberate limits, ownership, extension table, compatibility expectations.

Most examples are small grid-puzzle variations written against conceptual types so entity names and delta tags can be adapted directly. Code fences marked `ts` are TypeScript; `text` fences show traces or diagrams.
