import type { GameState } from "../core";
import type { AnimatorFactory } from "./animator";
import type { InputBindings } from "./input";
import type { LayerDefinition } from "./layers";
import type { ProjectionFactory } from "./projection";
import type { GameContext } from "./runtime";
import type { EntityVisuals } from "./visual";

/**
 * Callbacks for visual effects when a game enters, is solved, or leaves.
 * `enter` runs after visuals mount and before input is enabled. `solved` runs
 * after a step wins the game, after the transition hook and before the solved
 * hook; undo and reset do not call it. `leave` runs before scene destruction
 * on both quit and unmount. The runtime awaits returned promises, so entrance
 * and win effects delay game actions, and exit effects delay teardown.
 *
 * Use these callbacks for board-level visual effects. Put HUD updates, audio,
 * persistence, and navigation in `GameHooks`.
 *
 * @see Presentation
 * @see GameHooks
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
 * Chooses how a game appears and accepts input. Set `projection` to change how
 * cells fit the viewport, `entityVisuals` to draw game entities, and `layers`
 * to add or replace board drawing. Set `animator`, `input`, or `lifecycle` only
 * when the defaults do not match the game.
 *
 * The default projection fits and centers the grid; the default layers draw a
 * board and its entities; the default animator moves entities and fades them
 * in or out. Input has no default key bindings. Layers paint in array order,
 * from bottom to top. A type with no visual definition draws nothing. The host
 * remains responsible for the canvas background, page layout, and CSS.
 *
 * @see Game
 * @see GameRuntime
 *
 * @example
 * import type { Direction, GameState } from "@atzlt/rigidity/core";
 * import { boardLayer, entityLayer, fixedProjection, type Presentation } from "@atzlt/rigidity/pixi";
 *
 * interface MyState extends GameState { map: boolean[][]; entities: []; }
 * type MyAction = Direction;
 * declare function playEntranceAnimation(runtime: unknown): void;
 * declare function playWinAnimation(runtime: unknown): Promise<void>;
 * declare function playExitAnimation(runtime: unknown): Promise<void>;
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
  /**
   * Builds the logical-to-screen projection with a {@link ProjectionFactory}.
   * Defaults to `fitProjection()`, which fits and centers the grid.
   * @see ProjectionFactory
   * @see fitProjection
   * @see fixedProjection
   */
  projection?: ProjectionFactory;
  /**
   * {@link EntityVisuals} keyed by the literal `type` values in `S["entities"]`; declare
   * entities as a discriminated union for subtype-safe factories and sprite
   * callbacks. Missing types draw nothing.
   * @see EntityVisuals
   * @see EntityVisualFactory
   */
  entityVisuals?: EntityVisuals<S, A>;
  /**
   * Ordered bottom-to-top list of {@link LayerDefinition} entries. Defaults to
   * `[boardLayer(), entityLayer()]`;
   * pass `[]` to paint no layers.
   * @see LayerDefinition
   * @see CustomLayerDefinition
   * @see EntityLayerDefinition
   */
  layers?: LayerDefinition<S, A>[];
  /**
   * {@link AnimatorFactory} for transitions. Defaults to `createDefaultAnimator()`, which
   * handles movement, bindings, spawn, and despawn.
   * @see AnimatorFactory
   * @see createDefaultAnimator
   */
  animator?: AnimatorFactory<S, A>;
  /**
   * {@link InputBindings} for typed keyboard actions. Empty by default; no keys are bound
   * implicitly.
   * @see InputBindings
   */
  input?: InputBindings<A>;
  /**
   * Optional {@link PresentationLifecycle} callbacks; omitting it runs no visual lifecycle
   * callbacks.
   * @see PresentationLifecycle
   * @see GameHooks
   */
  lifecycle?: PresentationLifecycle<S, A>;
}
