import type { Container, Point, Texture } from "pixi.js";
import type { Entity, GameState, Transition } from "../core";
import type { AnimatorFactory } from "./animator";
import type { KeymapInput } from "./input";
import type { LayerSpec } from "./layers";
import type { CellOverlay } from "./overlays";
import type { ResolvedTheme, ThemeInput } from "./theme";

/** Default z-index bands inside the board container. */
export const LAYER_Z_DEFAULT = 1000;
export const OVERLAY_Z_DEFAULT = 2000;
/** Entity z-index is `pos.y * ENTITY_Z_PER_ROW + zBias` inside the entity layer. */
export const ENTITY_Z_PER_ROW = 1000;

/** A texture instance, an asset alias, or a URL understood by Pixi's `Texture.from`. */
export type TextureRef = Texture | string;
export type FallbackMode = "placeholder" | "none";

export type ValueOr<S, T, E extends Entity = Entity> = T | ((entity: E, state: S) => T);

export interface EntitySpriteSpec<S extends GameState = GameState> {
  /** Texture to draw. Functions allow state-dependent textures (e.g. open/closed). */
  texture: ValueOr<S, TextureRef | undefined>;
  /** Sprite width as a fraction of a cell; height follows the texture aspect. Default 0.9. */
  size?: ValueOr<S, number>;
  /**
   * Sprite anchor. `[0, 0]` puts the texture's top-left at the cell's top-left,
   * `[0.5, 0.5]` centers it, `[1, 1]` bottom-right. Default `[0.5, 0.5]`.
   */
  anchor?: ValueOr<S, readonly [number, number]>;
  /** Offset in cells from the anchored position. Default `[0, 0]`. */
  offset?: ValueOr<S, readonly [number, number]>;
  alpha?: ValueOr<S, number>;
  tint?: ValueOr<S, number>;
  /** Added to `pos.y * 1000` for y-sorting within the entity layer. */
  zBias?: ValueOr<S, number>;
  visible?: ValueOr<S, boolean>;
}

export interface EntityView<S extends GameState = GameState> {
  container: Container;
  update?(entity: Entity, state: S, transition?: Transition<S>): void;
  destroy?(): void;
  /** When false the runtime leaves placement and z-ordering to the view. Default true. */
  managed?: boolean;
  /** Optional z offset for y-sorting; defaults to 0. */
  zBias?: (entity: Entity, state: S) => number;
}

export interface EntityViewFactory<S extends GameState = GameState> {
  create(ctx: ViewContext<S>, entity: Entity): EntityView<S>;
}

export type EntityViewDefinition<S extends GameState = GameState> =
  EntitySpriteSpec<S> | EntityViewFactory<S>;

/** Shared context handed to factories, layers, and custom animators. */
export interface ViewContext<S extends GameState = GameState> {
  readonly theme: ResolvedTheme;
  /** Cell size in board-local pixels (equals `theme.cellWidth`). */
  readonly cellSize: number;
  readonly gridWidth: number;
  readonly gridHeight: number;
  /** Board-local container that layers are added to. */
  readonly board: Container;
  /** The session's current state. */
  readonly state: S;
  /** Top-left corner of a cell in board-local pixels. */
  cellToWorld(x: number, y: number): Point;
  /** Center of a cell in board-local pixels. */
  cellCenter(x: number, y: number): Point;
  /** Resolves an asset alias, URL, or texture instance to a Pixi texture. */
  texture(ref: TextureRef): Texture;
}

export interface Presentation<S extends GameState = GameState> {
  theme?: ThemeInput;
  /** Maps entity type to a sprite spec or a custom factory. */
  views?: Record<string, EntityViewDefinition<S>>;
  /** Cell masks painted above entities (e.g. lights-off shading). */
  overlays?: CellOverlay<S>[];
  /** Custom Pixi layers drawn with the board. */
  layers?: LayerSpec<S>[];
  /** Replaces the default delta animator. */
  animator?: AnimatorFactory<S>;
  /** `"placeholder"` (default) draws dev tiles for untyped entities; `"none"` hides them. */
  fallback?: FallbackMode;
  keymap?: KeymapInput;
}
