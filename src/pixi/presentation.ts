import type { GameState } from "../core";
import type { AnimatorFactory } from "./animator";
import type { InputBindings } from "./input";
import type { LayerDefinition } from "./layers";
import type { ProjectionFactory } from "./projection";
import type { GameContext } from "./runtime";
import type { EntityVisualDefinition } from "./visual";

/** Optional visual lifecycle callbacks owned by the presentation. */
export interface PresentationLifecycle<S extends GameState, A> {
  /** Entrance visuals after the scene is mounted, before input is enabled. */
  enter?(ctx: GameContext<S, A>): void | Promise<void>;
  /** Solved visuals; runs after the runtime transition hook and before solved hook. */
  solved?(ctx: GameContext<S, A>): void | Promise<void>;
  /** Exit visuals before teardown. */
  leave?(ctx: GameContext<S, A>): void | Promise<void>;
}

/** Complete visual, input, and animation configuration for a game. */
export interface Presentation<S extends GameState, A> {
  /** Builds the logical-to-screen projection. Defaults to a centered fit. */
  projection?: ProjectionFactory;
  /** Per-entity-type visual definitions. Missing types draw nothing. */
  entityVisuals?: Record<string, EntityVisualDefinition<S, A>>;
  /**
   * Ordered bottom-to-top layer stack. Defaults to
   * `[boardLayer(), entityLayer()]`.
   */
  layers?: LayerDefinition<S, A>[];
  /** Transition animator. Defaults to the built-in extensible delta animator. */
  animator?: AnimatorFactory<S, A>;
  /** Explicit typed keyboard bindings. There are no implicit defaults. */
  input?: InputBindings<A>;
  /** Optional visual lifecycle callbacks. */
  lifecycle?: PresentationLifecycle<S, A>;
}
