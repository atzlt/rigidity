import { Container, Sprite, Texture } from "pixi.js";
import type { Entity, GameState, Transition } from "../core";
import { cellRect, type Projection } from "./projection";

/** A texture instance, an asset alias, or a URL understood by Pixi's `Texture.from`. */
export type TextureRef = Texture | string;

/** A literal value or a function that derives it from the entity and state. */
export type ValueOr<S, T, E extends Entity = Entity> = T | ((entity: E, state: S) => T);

/** A numeric entity property mapped to a display-object property. */
export interface VisualPropertyBinding {
  /** Object whose numeric property is written (for example a Container or Sprite). */
  target: object;
  /** Property name on `target`. */
  property: string;
  /** Optional conversion from the entity property value to the target value. */
  map?: (value: number) => number;
}

/** Runtime-owned handle for one mounted entity visual. */
export interface EntityHandle<S extends GameState, A> {
  /** Stable logical entity id. */
  readonly id: number;
  /** Runtime-owned host container placed in screen pixels. */
  readonly host: Container;
  /** The entity's visual implementation. */
  readonly visual: EntityVisual<S, A>;
}

/** Live visual for one entity, mounted inside a runtime-owned entity host. */
export interface EntityVisual<S extends GameState, A> {
  /** Visual-owned Pixi subtree. Runtime mounts it under the entity host. */
  readonly root: Container;
  /**
   * Optional primary transform node used for presentation animations (for
   * example scaling or moving a sprite). Defaults to `root`.
   */
  readonly content?: Container;
  /**
   * Optional manual appearance update. The runtime does not call this
   * automatically: visuals are laid out on mount and projection changes, while
   * deltas, tween bindings, and animator motions own runtime changes. Useful
   * when a custom motion needs to replace a visual's appearance wholesale.
   */
  update?(entity: Entity, state: S, transition?: Transition<S, A>): void;
  /** Called when the projection changes and pixel geometry must be rebuilt. */
  layout?(projection: Projection): void;
  /** Optional overlap tie-breaker within the owning entity layer. */
  order?(entity: Entity, state: S): number;
  /**
   * Entity properties this visual can animate, keyed by state property name.
   * The default animator tweens declared bindings when a delta names the entity.
   */
  tween?: Record<string, VisualPropertyBinding>;
  /** Releases view-local resources when the visual is destroyed. */
  destroy?(): void;
}

/** Factory that creates one entity's visual from the presentation context. */
export type EntityVisualFactory<S extends GameState, A> = (
  ctx: VisualContext<S>,
  entity: Entity,
) => EntityVisual<S, A>;

/** Declarative sprite visual for one entity type. */
export interface SpriteVisualSpec<S extends GameState> {
  /** Texture to draw. Functions allow state-dependent textures. */
  texture: ValueOr<S, TextureRef | undefined>;
  /** Sprite width as a fraction of the projected cell width. Defaults to 1. */
  size?: ValueOr<S, number>;
  /**
   * Sprite anchor. `[0, 0]` puts the texture's top-left at the cell's top-left,
   * `[0.5, 0.5]` centers it, `[1, 1]` bottom-right. Defaults to `[0.5, 0.5]`.
   */
  anchor?: ValueOr<S, readonly [number, number]>;
  /** Offset in cell fractions from the anchored position. Defaults to `[0, 0]`. */
  offset?: ValueOr<S, readonly [number, number]>;
  /** Sprite opacity. Defaults to 1. */
  alpha?: ValueOr<S, number>;
  /** Tint color multiplied into the texture. Defaults to white. */
  tint?: ValueOr<S, number>;
  /** Whether the sprite is drawn. Defaults to true. */
  visible?: ValueOr<S, boolean>;
  /** Overlap tie-breaker within an entity layer. Defaults to 0. */
  order?: ValueOr<S, number>;
}

/** Shared context handed to entity visuals, layers, and presentation lifecycle callbacks. */
export interface VisualContext<S extends GameState> {
  /** Current logical-to-screen projection. */
  readonly projection: Projection;
  /** Current session state. */
  readonly state: S;
  /** Per-runtime scratch space shared by visuals, layers, and the animator. */
  readonly shared: Map<unknown, unknown>;
  /** Resolves an asset alias, URL, or texture instance to a Pixi texture. */
  texture(ref: TextureRef): Texture;
}

/** Object-form custom visual factory. */
export interface EntityVisualCreator<S extends GameState, A> {
  create(ctx: VisualContext<S>, entity: Entity): EntityVisual<S, A>;
}

/** A visual definition is a custom factory (function or object) or a sprite spec. */
export type EntityVisualDefinition<S extends GameState, A> =
  EntityVisualFactory<S, A> | EntityVisualCreator<S, A> | SpriteVisualSpec<S>;

/** Returns the primary transform node of a visual. */
export function visualContent<S extends GameState, A>(visual: EntityVisual<S, A>): Container {
  return visual.content ?? visual.root;
}

function resolveValue<S extends GameState, T>(
  value: ValueOr<S, T> | undefined,
  entity: Entity,
  state: S,
  fallback: T,
): T {
  if (value === undefined) return fallback;
  return typeof value === "function"
    ? (value as (entity: Entity, state: S) => T)(entity, state)
    : value;
}

function isCreator<S extends GameState, A>(
  definition: EntityVisualDefinition<S, A>,
): definition is EntityVisualCreator<S, A> {
  return typeof (definition as { create?: unknown }).create === "function";
}

function isFactory<S extends GameState, A>(
  definition: EntityVisualDefinition<S, A>,
): definition is EntityVisualFactory<S, A> {
  return typeof definition === "function";
}

function createSpriteVisual<S extends GameState, A>(
  spec: SpriteVisualSpec<S>,
  ctx: VisualContext<S>,
  initialEntity: Entity,
): EntityVisual<S, A> {
  const root = new Container();
  const sprite = new Sprite();
  root.addChild(sprite);

  let entity = initialEntity;
  let state = ctx.state;

  const applyGeometry = () => {
    const rect = cellRect(ctx.projection, 0, 0);
    const size = resolveValue(spec.size, entity, state, 1);
    const anchor = resolveValue(spec.anchor, entity, state, [0.5, 0.5] as const);
    const offset = resolveValue(spec.offset, entity, state, [0, 0] as const);
    const sourceWidth = sprite.texture.width || 1;
    const scale = (size * rect.width) / sourceWidth;

    sprite.anchor.set(anchor[0], anchor[1]);
    sprite.scale.set(scale);
    sprite.position.set(
      (anchor[0] + offset[0]) * rect.width,
      (anchor[1] + offset[1]) * rect.height,
    );
  };

  const applyAppearance = () => {
    const textureRef = resolveValue(spec.texture, entity, state, undefined);
    const texture = textureRef === undefined ? undefined : ctx.texture(textureRef);
    if (!texture) {
      sprite.visible = false;
      return;
    }

    sprite.texture = texture;
    sprite.visible = resolveValue(spec.visible, entity, state, true);
    sprite.alpha = resolveValue(spec.alpha, entity, state, 1);
    sprite.tint = resolveValue(spec.tint, entity, state, 0xffffff);
  };

  applyAppearance();

  return {
    root,
    content: sprite,
    update(nextEntity, nextState) {
      entity = nextEntity;
      state = nextState;
      applyAppearance();
      applyGeometry();
    },
    layout() {
      applyGeometry();
    },
    order(current, currentState) {
      return resolveValue(spec.order, current, currentState, 0);
    },
  };
}

/**
 * Creates the visual for one entity. Missing definitions produce an empty
 * visual: the framework never draws placeholder graphics.
 */
export function createEntityVisual<S extends GameState, A>(
  definition: EntityVisualDefinition<S, A> | undefined,
  ctx: VisualContext<S>,
  entity: Entity,
): EntityVisual<S, A> {
  if (!definition) {
    return {
      root: new Container(),
      update() {},
    };
  }
  if (isFactory(definition)) return definition(ctx, entity);
  if (isCreator(definition)) return definition.create(ctx, entity);
  return createSpriteVisual(definition, ctx, entity);
}
