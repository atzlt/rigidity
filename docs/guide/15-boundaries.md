# 15. Boundaries and design decisions

Every framework is partly defined by what it refuses to do. Rigidity stays small on purpose; these limits keep the core testable and make the extension seams easy to see.

## Scope

In scope:

- grid state and typed action rules;
- sessions, transitions, unbounded per-level history, undo/reset, saved history restoration;
- ordered deltas as effect descriptions;
- Pixi presentation in screen pixels: projection, entity visuals, ordered layers, default board/entity layers, extensible default animator;
- explicit typed input and runtime lifecycle hooks;
- presentation visual lifecycle callbacks;
- an optional CodeMirror level workbench;
- static hosting guidance.

Out of scope:

- menus, chapter or level-select UIs, settings, progression, dialogues;
- audio systems, touch gesture frameworks, gamepad support out of the box;
- networking, multiplayer, server-side validation;
- non-grid games or arbitrary scene-graph editors;
- a generic UI toolkit or CSS framework;
- global themes or placeholder entity art.

A host provides those around the board. The runtime is small and mountable so it can live inside a larger game shell.

## Two statuses, no loss state

`Session.status` is `"unsolved" | "solved"`. There is no failure or `"lost"` status. A puzzle that wants failure can model it as host state derived from session state, show host UI, and offer undo, reset, and quit; if failure should block actions, the host can use host controls or wrap the runtime. The framework does not need a third status enum.

## Static map geometry

The built-in board layer reads `state.map` in `update` and `layout` and draws the current walkable cells and grid, and the runtime's projection extent is derived from map dimensions at mount and whenever a transition changes those dimensions. A mid-level map dimension change triggers a new projection and layout; dynamic terrain is easiest to represent as entities, visuals, or layers, or by remounting the runtime for a new level. Games should generally treat walls and floor as level structure and moving entities in cells.

## Flat, terminal deltas

Rules emit ordered terminal deltas. Choreography is composed in registered animator motions or custom animators. There is no non-terminal motion tree, serialization, or motion compiler in core. A game can build helpers or templates on top of deltas if desired; the output remains `Delta[]`, so `Session` and `GameRuntime` need no changes.

Similarly, `Rules` is one `step`/`isSolved` object; splitting logic into helper modules is normal TypeScript. There is no dependency graph, priority system, or declarative rule DSL.

## Rules mutate only drafts; state is plain data

`step` receives a mutable clone of plain cloneable data and returns deltas or `null`. There is no immutable-update helper or effect monad in core. State must be cloneable so unbounded history, undo/reset, snapshots, and before/after transitions work; display objects, DOM nodes, functions, and non-cloneable resources do not belong in state. `Rules.clone` exists for special plain-data cases (custom structures, performance); presentation and runtime resources belong in visual, layer, and animator closures or in `VisualContext.shared` / `AnimatorContext.shared`.

Entity `id` values are stable within a session; visuals match by `id`. The framework never deletes entities from state on its own in response to transitions; rules add and remove entities and the runtime creates and destroys visuals accordingly. Games with a persistent cast can keep entities and hide or restyle them in visuals.

## Two control gates and explicit input policy

Action input is locked while a transition animation, hooks, or presentation solved callback runs, or the level is solved. Undo, reset, and quit remain available and can interrupt animations. This gating behavior is fixed; there are no accept-repeat or prevent-default toggle knobs. Handled keys prevent default; modifier chords and editable targets are ignored; repeated keydowns are accepted; action keys wait for idle.

Keyboard bindings themselves are intentionally explicit: `Presentation.input` declares typed `actions` plus optional `undo`/`reset`/`quit` key lists. There are no implicit WASD, arrow, or undo/reset/quit defaults, preventing a framework action vocabulary from leaking into games with custom actions. Hosts needing different input behavior disable keyboard (`keyboard: false`) and drive runtime methods from their own front end.

An animator promise that never resolves locks actions indefinitely by design; undo, reset, and quit remain available. A stuck animator is a bug to fix, not a pause mechanism.

## No theme, no overlays, no invented art

- **Projection owns cell geometry.** There is no cell size setting in a global theme, no board-local scaled container, and no exported z-index bands. Logical cells map to screen pixel rectangles in one `Projection`.
- **Visual properties live in the object that owns them.** Colors, fonts, backgrounds, and floor/grid style belong to layers; sprite tint, order, and size belong to visuals; animation timing belongs to the animator; page CSS and canvas background belong to the host.
- **Overlays do not exist as a separate concept.** Full-cell masks, traces, and tooltips are ordinary custom layers placed in the ordered stack.
- **No placeholder fallback.** Missing entity visual definitions draw nothing. The framework never invents art or debug tiles; examples and games supply their own visuals.
- **No `preserveAlpha` or `managed` flags.** Runtime-owned hosts handle placement, row order, and spawn/despawn fades; visuals own their subtrees and declare tweenable properties through `tween` bindings. `order` is a local tie-breaker, not a global z-index.

## Presentation is replaceable, with a clear contract

Every presentation piece has an extension or replacement path:

- projection defaults and combinators vs custom `ProjectionFactory`;
- sprite specs vs custom `EntityVisual` factories, with multiple entity layers via predicates;
- default board layer vs custom layers vs full layer stack;
- default animator plus `register` motions and wrappers vs full custom `AnimatorFactory`;
- presentation lifecycle `enter`/`solved`/`leave` vs host hooks;
- host `GameRuntime` stage and viewport vs `play()` wrapper;
- workbench editor extensions vs host-owned styling and editor.

The stability contract:

- Mount calls `layout(projection)` on visuals and layers; the runtime never calls `visual.update` automatically. Deltas, declared tween bindings, and animator motions own all transition-time visual changes. Layers allocate in `create`, draw in `layout`, and optionally repaint on state changes in `update`.
- Runtime owns each entity host's initial placement, relayout, and row order during reconciliation; animator motions drive host position and alpha and visual properties during turns. There is no finalize snap or visual reset.
- `layout(projection)` rebuilds pixel geometry on mount and projection changes; visuals and layers use derived `cellRect(projection, x, y)` helpers, not fixed board dimensions. `visual.update` remains optional for a custom motion or lifecycle callback that must replace appearance wholesale.
- Runtime hooks and presentation callbacks may be async, and errors are isolated and logged.

## Typed actions and delta payloads

Action types are a compile-time contract: `Rules<S, A>`, `Session<S, A>`, `Transition<S, A>`, `Presentation<S, A>`, runtime `dispatch(action: A)`, and `InputBindings<A>` all share `A`. `Direction` and core helpers remain provided for grid games, but games choose their own action unions (for example `Direction | "interact"`). There is no `action: string` or runtime direction guard in core; `transition.action` is typed `A | undefined`.

Delta payload fields are typed as `unknown`; use guards (`isTransitionDelta`, `isUpdateDelta`, or custom) before reading. Conventional shapes (`transition`, `spawn`, `despawn`, `update`) are documented contracts; custom delta types belong to the game and its registered animator motions. Changing delta order or shape is a presentation-contract change even if state results match, so pin it in tests when animation depends on it.

## Per-level history; host owns game-wide state

Each `Session` has unbounded undo history for one level, including reset entries. There is no global history across sessions or levels. For chapter-level undo, cross-level persistence, or playthrough progress, manage host state and save cloned `SessionHistory` arrays; restore a saved level with `restoreSession` or the runtime's `history` option. `reset()` preserves history; create a new session to start a fresh attempt.

## When to extend where

| Need                             | Intended seam                                      | Notes                                                                                       |
| -------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Special state snapshotting       | `Rules.clone`                                      | Default lodash `cloneDeep`; custom only when needed.                                        |
| New action semantics             | `Rules.step` with `A`                              | Validate, mutate draft, return deltas or `null`.                                            |
| Cell-to-pixel placement/resizing | `Presentation.projection`                          | `fitProjection`, `fixedProjection`, combinators.                                            |
| Entity drawing                   | `EntityVisual` factory or sprite spec              | Under runtime host; `root`/`content`, `layout`, `order`, `tween`; optional manual `update`. |
| Board/floor/grid look            | `boardLayer(options)` or custom layer              | Style lives on the layer.                                                                   |
| Full-cell mask/traces/tooltips   | Custom `Layer` in `Presentation.layers`            | Allocate in `create`, draw in `layout`; place before or after entity layers as needed.      |
| Entity subset in separate layer  | `entityLayer({ include })`                         | Each entity matches at most one entity layer.                                               |
| Custom delta visual              | Delta type + `animator.register` motion            | Shares timeline and cancellation; automatic bindings still run.                             |
| Change built-in motion           | Register for `transition`/`spawn`/`despawn`        | Built-in exports can be wrapped or reused.                                                  |
| Replace all animation            | `Presentation.animator` factory                    | Implement `play`/`cancel`; always settle promises.                                          |
| Animated numeric visual property | `EntityVisual.tween` binding                       | Initialize target in factory; animator owns the tween thereafter. Host fades are separate.  |
| Animated visual transform        | Registered motion or custom animator               | Motion must restore or end at desired visual values; runtime does not snap survivors.       |
| Shared per-runtime handles       | `VisualContext.shared` / `AnimatorContext.shared`  | Use symbols; no module globals.                                                             |
| Visual entrance/win/exit         | `Presentation.lifecycle`                           | Shared by scenes, `play`, and workbench.                                                    |
| Host HUD/navigation              | `GameHooks`                                        | Lifecycle callbacks passed to runtime or `play`.                                            |
| Host layout/menus/HUD            | `GameRuntime` with own app and viewport            | Call `setViewport` on resize.                                                               |
| Full-screen prototype            | `play(game, initialState, options)`                | Owns app lifecycle; returns handle.                                                         |
| Level editing                    | `mountWorkbench` + `LevelFormat<S>` + `Game<S, A>` | Host styles semantic DOM; dynamic import.                                                   |
| Different input/UI styling       | `keyboard: false` plus host input; host CSS        | Workbench classes are host-styled.                                                          |
| New level syntax                 | `LevelFormat<S>`                                   | Parse text to initial state, throw meaningful errors, optional stringify.                   |
| Restore a saved level            | `SessionHistory<S>` + `restoreSession`/`history`   | Save a cloned history array; rules stay separate.                                           |

## Compatibility and change expectations

Rigidity is a small evolving framework (currently `0.1.0`). Its package entry points and TypeScript declarations are the compatibility surface, but some details are not promised:

- action values are game-defined and typed only by the host game's `A`; there is no string representation guarantee beyond what the game chooses;
- delta base payload is `unknown`; custom shapes are game-owned;
- `clone` defaults to lodash `cloneDeep`; don't rely on internals;
- default projection, board, entity layer, and animator timing are convenience defaults and may evolve; game-specific behavior should own a custom projection, layer, visual, or motion if exact geometry or timing matters;
- workbench CSS is host-owned; class names are semantic hooks, not a visual theme contract.

Design changes that add new core concepts (non-terminal motions, loss status, global theme, dynamic map topology) are intentionally not made casually. Prefer extending via projections, visuals, layers, registered motions, custom animators, lifecycle, and host code.
