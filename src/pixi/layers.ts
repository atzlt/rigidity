import type { Container } from "pixi.js";
import type { GameState, Transition } from "../core";
import type { ViewContext } from "./view";

export interface LayerInstance<S extends GameState = GameState> {
  container: Container;
  update?(state: S, transition?: Transition<S>): void;
  /** Cleanup hook called before the layer container is destroyed. */
  destroy?(): void;
}

export interface LayerSpec<S extends GameState = GameState> {
  /** Defaults to a band above entities. */
  zIndex?: number;
  create(ctx: ViewContext<S>): LayerInstance<S>;
}
