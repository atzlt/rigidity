import type { Container } from "pixi.js";
import type { GameState, Transition } from "../core";
import type { ViewContext } from "./view";

/** Live instance returned by a layer factory. The runtime owns its container. */
export interface LayerInstance<S extends GameState = GameState> {
  container: Container;
  /** Called on mount and with the after-state during reconcile and finalize. */
  update?(state: S, transition?: Transition<S>): void;
  /** Cleanup hook called before the layer container is destroyed. */
  destroy?(): void;
}

/** Factory and stacking band for a custom board layer. */
export interface LayerSpec<S extends GameState = GameState> {
  /** Layer stacking band; defaults to `LAYER_Z_DEFAULT`. */
  zIndex?: number;
  /** Creates the layer's display objects; called once on mount. */
  create(ctx: ViewContext<S>): LayerInstance<S>;
}
