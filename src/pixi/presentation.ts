import type { GameState } from "../core";
import type { AnimatorFactory } from "./animator";
import type { InputBindings } from "./input";
import type { LayerDefinition } from "./layers";
import type { ProjectionFactory } from "./projection";
import type { GameContext } from "./runtime";
import type { EntityVisualDefinition } from "./visual";

/**
 * Visual-only lifecycle callbacks owned by the presentation and shared by
 * every host (`play`, scenes, workbench). Each receives the runtime's
 * `GameContext`, may be synchronous or return a promise, and is awaited by the
 * runtime. Errors are logged as
 * `rigidity: presentation <name> failed`, and later lifecycle stages still run.
 *
 * - `enter` runs on every successful mount, including a runtime restored from
 *   a saved history, after layers and visuals are built and input is attached,
 *   before `hooks.start` and before input becomes enabled. Returning a promise
 *   delays readiness; actions attempted during it return `null`.
 * - `solved` runs only for a `step` transition that leaves the session
 *   solved, after `hooks.transition` and before `hooks.solved`. Undo and reset
 *   never trigger it, even when they land on a solved state. An async callback
 *   keeps game actions locked until it settles.
 * - `leave` runs before scene destruction on both `quit()` and `unmount()`.
 *   Awaiting it holds teardown until exit visuals finish.
 *
 * Put board-level entrance, win, and exit visuals here so every host gets
 * them; host HUD updates, audio, persistence, and navigation belong in
 * `GameHooks`.
 */
export interface PresentationLifecycle<S extends GameState, A> {
  /** Runs after the scene and all visuals/layers are mounted and input is attached, before `hooks.start` and before input is enabled. May be async; awaited by `mount()`. */
  enter?(ctx: GameContext<S, A>): void | Promise<void>;
  /** Runs for a `step` transition that leaves the session solved, after `hooks.transition` and before `hooks.solved`. May be async; game actions remain locked while it runs. */
  solved?(ctx: GameContext<S, A>): void | Promise<void>;
  /** Runs before scene destruction on both `quit()` and `unmount()`. May be async; awaited by the close path so exit animations finish before teardown. */
  leave?(ctx: GameContext<S, A>): void | Promise<void>;
}

/**
 * Visual, input, animation, and lifecycle configuration for a `Game`. Every
 * field is optional; defaults are documented per field. The runtime reads the
 * presentation when mounting and owns everything created from it for that
 * runtime's lifetime; a presentation is configuration data and never mutates
 * session state.
 *
 * Layout is local to the presentation: there is no global theme, overlay
 * list, or z-index band table. Colors, fonts, and board style belong to layer
 * options or custom layers; sprite geometry belongs to visual definitions;
 * timing belongs to the animator factory; canvas background and page CSS
 * belong to the host. Missing entity visual definitions draw nothing—there is
 * no placeholder fallback.
 *
 * `layers` paint bottom to top. Omitting it uses `[boardLayer(),
 * entityLayer()]`; `layers: []` paints no layers. `input` is explicit—no keys
 * are bound unless listed. Lifecycle callbacks are shared by every host,
 * including the workbench, and run around mounts and teardowns.
 *
 * @see defineGame
 * @example
 * import { boardLayer, entityLayer, fixedProjection, type Presentation } from "rigidity/pixi";
 *
 * const presentation: Presentation<MyState, MyAction> = {
 *   projection: fixedProjection({ cellSize: 48 }),
 *   entityVisuals: {
 *     player: { texture: "player", size: 1, order: 2 },
 *     box: { texture: "box", size: 0.9, order: 1 },
 *   },
 *   layers: [
 *     boardLayer({ fill: 0x1c2940, gridColor: 0x8a9bb0, gridAlpha: 0.2 }),
 *     entityLayer(),
 *   ],
 *   input: {
 *     actions: { ArrowLeft: "left", ArrowRight: "right" },
 *     undo: ["z", "Z"],
 *     reset: ["r", "R"],
 *   },
 *   lifecycle: {
 *     enter({ runtime }) {
 *       playEntranceAnimation(runtime);
 *     },
 *     async solved({ runtime }) {
 *       await playWinAnimation(runtime);
 *     },
 *     async leave({ runtime }) {
 *       await playExitAnimation(runtime);
 *     },
 *   },
 * };
 */
export interface Presentation<S extends GameState, A> {
  /** Builds the logical-to-screen projection. Defaults to `fitProjection()`, which fits and centers the grid. */
  projection?: ProjectionFactory;
  /** Entity type to visual definition. Types without an entry draw nothing (an empty container); no placeholder art is generated. */
  entityVisuals?: Record<string, EntityVisualDefinition<S, A>>;
  /** Ordered bottom-to-top layer stack. Defaults to `[boardLayer(), entityLayer()]`; pass `[]` to paint no layers. */
  layers?: LayerDefinition<S, A>[];
  /** Transition animator factory. Defaults to `createDefaultAnimator()`, which handles movement, bindings, spawn, and despawn. */
  animator?: AnimatorFactory<S, A>;
  /** Explicit typed keyboard bindings. Empty by default; no keys are bound implicitly. */
  input?: InputBindings<A>;
  /** Optional visual lifecycle callbacks; omitting it runs no visual lifecycle callbacks. */
  lifecycle?: PresentationLifecycle<S, A>;
}
