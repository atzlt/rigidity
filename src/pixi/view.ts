import type { Container, Point, Texture } from "pixi.js";
import type { Entity, GameState, Transition } from "../core";
import type { AnimatorFactory } from "./animator";
import type { KeymapInput } from "./input";
import type { LayerSpec } from "./layers";
import type { CellOverlay } from "./overlays";
import type { ResolvedTheme, ThemeInput } from "./theme";

/** Stacking bands exported for board layers, from bottom to top. */
export const FLOOR_Z = -20000;
/** Board grid band. */
export const GRID_Z = -19000;
/** Recommended band for custom layers that should sit below entities. */
export const BACKDROP_Z = -18000;
/** Y-sorted entity layer band. */
export const ENTITY_LAYER_Z = 0;
/** Default band for custom layers when `LayerSpec.zIndex` is omitted. */
export const LAYER_Z_DEFAULT = 1000;
/** Default band for cell overlays when `CellOverlay.zIndex` is omitted. */
export const OVERLAY_Z_DEFAULT = 2000;
/** Recommended band for foreground layers and tools drawn above overlays. */
export const FOREGROUND_Z = 10000;
/** Entity z-index is `pos.y * ENTITY_Z_PER_ROW + zBias` inside the entity layer. */
export const ENTITY_Z_PER_ROW = 1000;

/** A texture instance, an asset alias, or a URL understood by Pixi's `Texture.from`. */
export type TextureRef = Texture | string;
/** What to draw when an entity type has no view: a dev placeholder or nothing. */
export type FallbackMode = "placeholder" | "none";

/** A literal value or a function that derives it from the entity and state. */
export type ValueOr<S, T, E extends Entity = Entity> = T | ((entity: E, state: S) => T);

/** Declarative sprite view for one entity type. */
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
  /** Sprite opacity; defaults to 1. */
  alpha?: ValueOr<S, number>;
  /** Tint color multiplied into the texture; defaults to white. */
  tint?: ValueOr<S, number>;
  /** Added to `pos.y * 1000` for y-sorting within the entity layer. */
  zBias?: ValueOr<S, number>;
  /** Whether the sprite is drawn; defaults to true. */
  visible?: ValueOr<S, boolean>;
}

/** A numeric target property that the default animator can tween. */
export interface ViewTween {
  /** Object whose numeric property is written (for example a Container or Sprite). */
  target: object;
  /** Property name on `target`. */
  property: string;
  /** Convert the entity property value to the target property value. */
  map?: (value: number) => number;
}

/** Live display objects for one entity, created from a spec or custom factory. */
export interface EntityView<S extends GameState = GameState> {
  container: Container;
  /**
   * Visual sub-container for host transform animations (for example scaling
   * at the sprite anchor). Defaults to `container`.
   */
  visual?: Container;
  /**
   * When true, the runtime leaves `container.alpha` under view control during
   * mount and snap operations instead of resetting it to 1.
   */
  preserveAlpha?: boolean;
  /**
   * Entity properties this view can animate, keyed by state property name.
   * The default animator tweens any changed binding whenever a delta names
   * the entity, and handles them explicitly through `transition` deltas.
   */
  tween?: Record<string, ViewTween>;
  /** Applies entity and state data to the view's display objects. */
  update?(entity: Entity, state: S, transition?: Transition<S>): void;
  /** Releases view-local resources when the view is destroyed. */
  destroy?(): void;
  /** When false the runtime leaves placement and z-ordering to the view. Default true. */
  managed?: boolean;
  /** Optional z offset for y-sorting; defaults to 0. */
  zBias?: (entity: Entity, state: S) => number;
}

/** Full-control view factory; receives the view context and creates one entity's view. */
export interface EntityViewFactory<S extends GameState = GameState> {
  create(ctx: ViewContext<S>, entity: Entity): EntityView<S>;
}

/** A view definition is either a sprite spec or a custom factory. */
export type EntityViewDefinition<S extends GameState = GameState> =
  EntitySpriteSpec<S> | EntityViewFactory<S>;

/** Shared context handed to factories, layers, and custom animators. */
export interface ViewContext<S extends GameState = GameState> {
  /** Resolved board theme. */
  readonly theme: ResolvedTheme;
  /** Per-runtime scratch space shared by views, layers, and the animator. */
  readonly shared: Map<unknown, unknown>;
  /** Cell size in board-local pixels (equals `theme.cellWidth`). */
  readonly cellSize: number;
  /** Board width in cells. */
  readonly gridWidth: number;
  /** Board height in cells. */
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

/** Container to animate for host transitions; sprite views expose their inner sprite. */
export function viewVisual<S extends GameState>(view: EntityView<S>): Container {
  return view.visual ?? view.container;
}

/** Complete visual, input, and animation configuration for a `GameRuntime`. */
export interface Presentation<S extends GameState = GameState> {
  /** Partial theme merged over `DEFAULT_THEME`. */
  theme?: ThemeInput;
  /** Maps entity type to a sprite spec or a custom factory. */
  views?: Record<string, EntityViewDefinition<S>>;
  /** Cell masks painted above entities (e.g. lights-off shading). */
  overlays?: CellOverlay<S>[];
  /** Custom Pixi layers drawn with the board. */
  layers?: LayerSpec<S>[];
  /** Replaces the default delta animator, or receives it through `createDefaultAnimator`. */
  animator?: AnimatorFactory<S>;
  /** `"placeholder"` (default) draws dev tiles for untyped entities; `"none"` hides them. */
  fallback?: FallbackMode;
  /** Partial keymap merged over the defaults. */
  keymap?: KeymapInput;
}
