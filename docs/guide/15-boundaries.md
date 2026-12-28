# 15. Boundaries and design decisions

Every framework is partly defined by what it refuses to do. This final chapter collects Rigidity's deliberate limits and explains the reasoning behind them, then maps common extension needs to the seams intended to handle them.

## Scope

In scope:

- grid state and rules;
- sessions, transitions, unbounded per-level history, undo/reset;
- deltas as ordered effect descriptions;
- Pixi presentation: theme, layout, entity views, overlays, layers, default animator;
- input and runtime lifecycle hooks;
- an optional CodeMirror level workbench;
- static hosting guidance.

Out of scope:

- menus, chapter/level-select UIs, settings, progression, dialogues;
- audio systems, touch gesture frameworks, gamepad support out of the box;
- networking, multiplayer, server-side validation;
- non-grid games or arbitrary scene-graph editors;
- a generic UI toolkit or CSS framework.

A host is expected to provide those around the board. The runtime is small and mountable precisely so it can live inside a larger game shell.

## Two statuses, no loss state

`Session.status` is `"unsolved" | "solved"`. There is no failure/`"lost"` status. This keeps the session state machine and solved hook simple. A puzzle that wants failure can:

- model it as a host-side condition computed from state (e.g., resource exhausted or timer out);
- show a host overlay/menu and offer undo/reset/quit;
- treat it as an unsolved state with a view effect.

If failure must block game actions, the host can call `runtime.quit()`/`unmount()` or choose UI that disables controls based on `runtime.inputEnabled`/host state, or wrap the runtime. The framework doesn't need a third status enum to support that.

## Static map geometry

`GameState.map` is rendered into the floor and grid once when the scene mounts. Mid-level map growth, shrinking, or cell walkability changes are not reflected in the drawn board. Rules can technically read a `map` that changes, but presentation geometry is static. Games that need dynamic terrain should represent dynamic pieces as entities/views/layers rather than mutating `map`, or remount the runtime for a new level.

The rationale is that the board's static geometry simplifies layout, y-sorting, cell masks, and static optimizations; puzzle games frequently treat walls/floor as fixed level structure with moving entities in cells.

## Flat, terminal deltas

As discussed in [chapter 1](./01-execution-model.md#why-flat-terminal-deltas), Rigidity has no non-terminal motion tree in the core. Rules emit ordered terminal deltas; choreography is composed in animation handlers/custom animators. This keeps sessions pure and testable and avoids framework machinery for motion graphs, serialization, and diff-derived transitions. If a game wants reusable motion templates, it can build a helper that outputs deltas or an optional motion compiler on top of deltas. The runtime never needs to know.

The same choice applies to rules organization: `Rules` is a single `step`/`isSolved` object; splitting into functions/modules is normal TypeScript, not a framework rule engine. There is no dependency graph, priority system, or declarative rule DSL. This is deliberate: games can choose whatever code structure fits, and the core stays small.

## Rules mutate only drafts; state is plain data

`step` receives a mutable draft of plain cloneable data and returns deltas or `null`. There is no immutable-update helper or effect monad in core. State must be cloneable so unbounded history, undo/reset, snapshots, and before/after transitions work; display objects, DOM nodes, functions, and non-cloneable resources don't belong in state. A custom `Rules.clone` exists for special plain-data cases (custom structures, performance), but presentation/runtime resources belong in views/layers/animator closures or `ViewContext.shared`.

Entity ids are stable within a session; views match by id. The framework never deletes entities from state on its own in response to transitions; rules add/remove entities and the runtime creates/destroys views accordingly. Games with a persistent cast can keep entities and hide them via views.

## Two statuses of control and fixed input policy

Action input is locked while a transition animation/hooks run or the level is solved; undo/reset/quit remain available and can interrupt animations. This behavior is fixed rather than a set of configuration knobs (no accept-repeat option, no prevent-default toggle, etc.). A consistent policy reduces integration bugs: handled keys prevent default, modifiers/editable targets are ignored, repeated keydowns are accepted, action keys wait for idle. Hosts needing different input behavior disable keyboard (`keyboard: false`) and call runtime methods from their own front end.

An animator promise that never resolves locks actions indefinitely by design; undo/reset/quit are still available so the player isn't stuck, but broken animations are bugs to fix, not a supported pause state.

## No invented entity art; placeholder only

The framework does not create entity graphics for a game. `views` is game-supplied; the dev placeholder tile (first letter) exists solely to make rules-only prototypes visible during development. `fallback: "none"` disables it for production/missing-art visibility. Asset preloading, art pipelines, spritesheets, and HUD are host concerns. `ViewContext.texture` only resolves references to textures; it doesn't fetch entity information or load assets proactively.

## Presentation is replaceable, but has a contract

Every presentation piece has an extension/replacement path: sprite specs vs view factories; overlays/layers; default animator with per-delta handlers; full custom animator; host `GameRuntime` stage/viewport vs `play()` wrapper; hooks vs host polling; workbench language/extensions. The `EntityView`/`LayerSpec`/`Animator` contracts are the stable seams. Inside views/layers, Pixi is a full escape hatch; inside animators, GSAP and any async code are available.

However, the stability contract remains: `view.update(entity, state)` derives canonical visuals from state because finalize snaps; animations must restore/cooperate. A view can set `managed: false` or `preserveAlpha: true` to take ownership of those aspects, but then it is responsible for them. Breaking finalize restoration means the after-state won't be visually canonical.

## Action strings and delta payloads

Actions are represented as strings in the current API, and core includes `Direction` helpers. The core doesn't enforce an action vocabulary; treat your game's action names as your own contract. The string representation is not documented as a fixed compatibility guarantee for third-party consumers; if that becomes important, wrap actions behind your own constants or adapters.

Delta payload fields are typed as `unknown`; use guards (`isTransitionDelta`, `isUpdateDelta`, or your own) before reading. The conventional shapes (`transition`, `spawn`, `despawn`, `update`) are documented contracts; custom delta types belong to the game and its animator handlers. Changing a rule's delta order or shape is a presentation-contract change even if state results match, so pin it in tests if animation depends on it.

## Per-level history; host owns game-wide state

Each `Session` has unbounded undo history for one level, including reset entries. There is no global history across sessions or levels. If a game wants chapter-level undo, undo across level transitions, or persistence of playthroughs, manage that in host state and create/restore sessions accordingly. `reset()` intentionally preserves history; to discard history for a new attempt, create a new session.

## When to extend where

| Need                               | Intended seam                                                  | Notes                                                                         |
| ---------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Special state snapshotting         | `Rules.clone`                                                  | Default lodash `cloneDeep`; custom only when needed.                          |
| New action semantics               | `Rules.step`                                                   | Validate → mutate draft → return deltas.                                      |
| Custom effect for an entity        | Delta type + `createDefaultAnimator` handler                   | Shares timeline/cancellation; automatic binding pass still runs.              |
| Replace all animation              | `Presentation.animator` factory                                | Implement `play`/`cancel`; always settle promises.                            |
| Animated numeric visual property   | `EntityView.tween` binding + update mapping                    | Pair with `preserveAlpha` if binding alpha.                                   |
| Animated transform                 | Handler/custom animator + update resets transform              | `update` must restore canonical transform.                                    |
| Custom entity drawing/Pixi objects | View factory                                                   | Own container lifecycle; use `visual`, `managed`, `preserveAlpha`, `destroy`. |
| Board-wide mask                    | `CellOverlay`                                                  | Uniform cell fill from `mask`/`cells`.                                        |
| Traces/tooltips/foreground UI      | `LayerSpec`                                                    | Use z bands, update(state, transition), `shared`.                             |
| Host HUD/navigation                | Hooks                                                          | Post-finalize reactions; `quit`/`closed` for teardown.                        |
| Host layout/menus/HUD              | `GameRuntime` w/ own app + viewport                            | `setViewport` on resize.                                                      |
| Full-screen prototype              | `play()`                                                       | Owns app/lifecycle; returns handle.                                           |
| Level editing                      | `mountWorkbench` + `LevelFormat<S>`                            | Dynamic import; language/extensions/draft key.                                |
| Different input behavior           | `keyboard: false` + host input                                 | Dispatch checks `inputEnabled`/return.                                        |
| Motion templates/reuse             | Helper functions outputting deltas or custom handler utilities | Framework keeps flat delta contract.                                          |
| New level syntax                   | `LevelFormat<S>`                                               | Text to initial state, throwable errors, optional stringify.                  |

## Compatibility and change expectations

Rigidity is a small, evolving framework (currently version `0.1.0`). Its entry points and TypeScript declarations are the compatibility surface for host games, but some details explicitly are not promised:

- action and direction strings are a current representation, not guaranteed external format;
- delta base payload is `unknown`; custom delta shapes are game-owned;
- `clone` defaults to lodash `cloneDeep` behavior; games with custom state data should not rely on internal details of that implementation;
- visual defaults (`DEFAULT_THEME`, placeholder tile look) are development defaults and can be overridden; don't build game mechanics from placeholder styling;
- animation timeline positions and exact default timing are implementation behavior for the built-in animator; game-specific animation should own its handlers/custom animator if exact timing matters across upgrades;
- CSS/workbench styling is a self-contained default UI, not a theming framework; hosts can pass CodeMirror themes/extensions or replace the workbench with their own editor.

Design changes that add new core concepts (for example, non-terminal motions, a loss status, dynamic map topology) are intentionally not made casually. The framework prefers extending via deltas, handlers, views, layers, and host code so existing games don't gain mandatory concepts.

## Summary

- Rigidity deliberately stays small: grid gameplay, sessions/deltas, optional Pixi presentation, input/hooks, optional editor; host owns shell/UI/assets/network.
- Constraints preserve simplicity and testability: plain cloneable state, static map geometry, two statuses, flat terminal deltas, unbounded per-level history, fixed input policy, no invented art.
- Extension seams cover special snapshots, rules, custom effects, alternate animation, custom views, board-wide layers/overlays, host layout, input, and editor.
- Delta order/payload, action string representation, and default presentation are documented current behavior, not all fixed compatibility guarantees; tests and custom handlers are your contract for game-specific effects.

That concludes the guide. For exact signatures and member docs, use the generated [API reference](../reference/index.md); for a hands-on build, return to the [tutorial](../tutorial/index.md).
