import { Container, Sprite, Texture } from "pixi.js";
import type { Entity, GameState, Transition } from "../core";
import { cellRect, type Projection } from "./projection";

/**
 * A loaded Pixi texture or a string that resolves to one.
 *
 * String references use the Pixi `Assets` cache when an alias is present;
 * otherwise `Texture.from` treats the string as a texture source such as a
 * URL.
 */
export type TextureRef = Texture | string;

/**
 * A literal configuration value or a callback derived from live game data.
 *
 * Sprite visual options use this type when their value can depend on the
 * current entity and state. Rigidity evaluates the callback when it creates
 * the sprite visual and when its {@link EntityVisual.update | `update(entity, state)`} method is called.
 * Register a motion that calls `visual.update(afterEntity, afterState,
 * transition)` to refresh a discrete appearance change such as a texture swap.
 * Use a {@link VisualPropertyBinding} when a numeric property should animate automatically.
 */
export type ValueOr<S, T, E extends Entity = Entity> = T | ((entity: E, state: S) => T);

/**
 * Connects a numeric entity property to a numeric property on a Pixi object.
 * The default animator uses the binding when a delta changes that entity
 * property, or explicitly targets it in a `transition` delta. `map` converts
 * the state value to the display value at both ends of the tween. Bindings
 * affect the visual object, not the runtime-owned host used for positioning
 * and spawn/despawn fades.
 *
 * Each `(id, property)` pair is animated at most once per transition. Explicit
 * targets in `transition.to` take precedence over automatically detected
 * changes. Initialize the display property from the initial entity using the
 * same mapping so it starts in sync with game state.
 *
 * @see EntityVisual.tween
 * @see MotionContext.tweenProperty
 * @example
 * const bindings: Record<string, VisualPropertyBinding> = {
 *   glow: { target: root, property: "alpha", map: (v) => 0.4 + 0.6 * v },
 *   scaleX: { target: sprite.scale, property: "x", map: (v) => 0.8 + 0.2 * v },
 *   tint: { target: sprite, property: "tint" },
 * };
 */
export interface VisualPropertyBinding {
  /** Object whose numeric property is written, for example a `Container` or `Sprite`. */
  target: object;
  /** Writable numeric property name on `target` (for example `"alpha"`, or `"x"` on a scale object). */
  property: string;
  /** Optional conversion from the entity property value to the target property value, applied to both endpoints. */
  map?: (value: number) => number;
}

/**
 * The runtime-owned host and visual for one entity. Get a handle from
 * {@link GameRuntime.entity | `runtime.entity(id)`} or an animator context. A removed entity remains
 * available through its despawn animation and is destroyed during cleanup.
 */
export interface EntityHandle<S extends GameState, A> {
  /** Stable logical entity id. */
  readonly id: number;
  /** Runtime-owned host container positioned in stage pixels; animator motions move and fade this container. */
  readonly host: Container;
  /** The entity's visual implementation. */
  readonly visual: EntityVisual<S, A, Entity>;
}

/**
 * The display objects and callbacks used to draw one entity. A factory returns
 * an `EntityVisual`; the runtime puts its `root` container inside a host that
 * controls cell position, stacking, and spawn/despawn fades. The visual owns
 * the Pixi objects under `root`. Its {@link EntityVisual.layout | `layout`} method runs after creation and
 * when the projection changes.
 *
 * Return this object from an {@link EntityVisualFactory} function. The runtime calls
 * the factory when the entity mounts or changes type. For a single sprite,
 * use a `SpriteVisualSpec` when its texture, size, anchor, offset, tint, alpha,
 * visibility, and ordering options are enough. The matching `EntityVisuals`
 * key narrows the factory's entity parameter to that entity type.
 *
 * Implement `update(entity, state, transition?)` when a custom visual must
 * re-read state and apply a discrete appearance change, such as replacing a
 * texture. A registered motion can call it with the after-entity and state.
 * Use `tween` bindings for numeric properties that the default animator should
 * interpolate. Keep an entity's `id` stable to preserve its visual between
 * turns.
 *
 * @example
 * import { Container, Graphics } from "pixi.js";
 * import type { Direction, Entity, GameState } from "@atzlt/rigidity/core";
 * import type { EntityVisualFactory, EntityVisuals } from "@atzlt/rigidity/pixi";
 *
 * interface SwitchEntity extends Entity { type: "switch"; glow: number; }
 * interface MyState extends GameState { map: boolean[][]; entities: SwitchEntity[]; }
 * type MyAction = Direction;
 *
 * const switchVisual: EntityVisualFactory<MyState, MyAction, SwitchEntity> = (ctx, entity) => {
 *   const root = new Container();
 *   const base = new Graphics();
 *   const lamp = new Graphics();
 *   root.addChild(base, lamp);
 *   lamp.alpha = 0.2 + 0.8 * entity.glow;
 *   return {
 *     root,
 *     tween: { glow: { target: lamp, property: "alpha", map: (v) => 0.2 + 0.8 * v } },
 *     layout() {
 *       const { cellWidth: w, cellHeight: h } = ctx.projection;
 *       base.clear().roundRect(w * 0.18, h * 0.3, w * 0.64, h * 0.4, 8).fill(0x334155);
 *       lamp.clear().circle(w / 2, h * 0.42, w * 0.1).fill(0xffd76d);
 *     },
 *   };
 * };
 *
 * const entityVisuals: EntityVisuals<MyState, MyAction> = { switch: switchVisual };
 */
export interface EntityVisual<S extends GameState, A, E extends Entity = Entity> {
  /** Required Pixi subtree, mounted as a child of the runtime-owned host and destroyed with it. */
  readonly root: Container;
  /**
   * Optional primary transform node used for presentation animations such as
   * scaling or rotating a sprite. `visualContent(visual)` returns `content ??
   * root`. The runtime itself only moves and fades the host.
   */
  readonly content?: Container;
  /**
   * Optional manual appearance refresh. Implement it when the visual must
   * re-read entity or state data and apply a discrete change, such as replacing
   * a texture or visibility state. A custom motion can call it with the
   * after-entity, after-state, and transition. Use `tween` bindings for
   * automatic interpolation of numeric properties.
   */
  update?(entity: E, state: S, transition?: Transition<S, A>): void;
  /**
   * Called immediately after the visual mounts and again whenever the
   * projection changes (viewport resize or map-dimension change). Build or
   * redraw pixel geometry here from `projection`; allocate persistent objects in
   * the factory.
   */
  layout?(projection: Projection): void;
  /**
   * Optional overlap tie-breaker within the owning entity layer, evaluated with
   * the current entity and state. Runtime ordering is projected row, then
   * `order`, then state order, then id; defaults to 0.
   */
  order?(entity: E, state: S): number;
  /**
   * Declarative numeric bindings keyed by entity state property name. The
   * default animator tweens a binding when a delta names the entity's id and
   * the property changed numerically, or when a `transition` delta's `to`
   * supplies an explicit numeric target for that key.
   */
  tween?: Record<string, VisualPropertyBinding>;
  /** Called before the runtime destroys the host and `root`. Release listeners, external references, or shared entries here; do not destroy `root` yourself. */
  destroy?(): void;
}

/**
 * Use this function when a {@link SpriteVisualSpec} cannot describe the entity's
 * display tree. It receives a {@link VisualContext} and the entity, then returns
 * an {@link EntityVisual}. Assign it to the matching key in
 * {@link Presentation.entityVisuals | `Presentation.entityVisuals`}, either
 * inline or by name. Rigidity calls it when the entity mounts or changes type,
 * not on each turn. Create persistent Pixi objects in the function and return
 * them under `root`; put projection-dependent drawing in the returned visual's
 * {@link EntityVisual.layout | `layout`} method. Rigidity calls it after creation and whenever the
 * projection changes.
 *
 * `E` is the entity subtype selected by the corresponding
 * {@link EntityVisuals | `EntityVisuals`} key.
 * Keep `S["entities"]` as a discriminated union so TypeScript checks the
 * factory against the selected type. Most code can assign an inline function
 * and let TypeScript infer its parameters and return type; name this type when
 * annotating or reusing a factory.
 */
export type EntityVisualFactory<S extends GameState, A, E extends Entity = Entity> = (
  ctx: VisualContext<S>,
  entity: E,
) => EntityVisual<S, A, E>;

/**
 * Declarative definition for one sprite. Use it as the value for an entity key
 * in `Presentation.entityVisuals` when you do not need to build a custom Pixi
 * display tree. Rigidity creates a `Container` root with one `Sprite` child and
 * exposes that sprite as `content`.
 *
 * `texture` is required. All other properties are optional and may be literals
 * or {@link ValueOr | `(entity, state) => value`} callbacks. The entity callback parameter is
 * narrowed to the subtype for the selected {@link EntityVisuals} key. Rigidity reads
 * these values when the visual is created and when its {@link EntityVisual.update | `update`} method is
 * called; it does not reevaluate them just because a turn changed state. A
 * custom motion can call `update(afterEntity, afterState, transition)` for a
 * discrete appearance change such as a texture swap. Use tween bindings or a
 * registered motion for changes that should animate.
 *
 * @example
 * import type { Entity, GameState } from "@atzlt/rigidity/core";
 * import type { SpriteVisualSpec } from "@atzlt/rigidity/pixi";
 *
 * interface BoxEntity extends Entity { type: "box"; locked: boolean; }
 * interface MyState extends GameState { map: boolean[][]; entities: BoxEntity[]; }
 * type MyAction = "left" | "right";
 *
 * const boxVisual: SpriteVisualSpec<MyState, BoxEntity> = {
 *   texture: "box",
 *   size: 0.9,
 *   anchor: [0.5, 0.5],
 *   tint: (entity) => (entity.locked ? 0x888888 : 0xffffff),
 *   order: 2,
 * };
 */
export interface SpriteVisualSpec<S extends GameState, E extends Entity = Entity> {
  /** Texture instance, asset alias, or URL. Returning `undefined` hides the sprite. */
  texture: ValueOr<S, TextureRef | undefined, E>;
  /** Sprite width as a fraction of the projected cell width; height follows texture aspect. Defaults to 1. */
  size?: ValueOr<S, number, E>;
  /**
   * Sprite anchor in normalized texture space: `[0, 0]` is the texture's
   * top-left, `[0.5, 0.5]` its center, `[1, 1]` its bottom-right. The anchor
   * point is placed at `(anchor + offset) * projectedCellSize` inside the
   * host's cell. Defaults to `[0.5, 0.5]`.
   */
  anchor?: ValueOr<S, readonly [number, number], E>;
  /** Offset in cell fractions added to `anchor` when positioning the sprite. Positive y moves down. Defaults to `[0, 0]`. */
  offset?: ValueOr<S, readonly [number, number], E>;
  /** Sprite opacity. Defaults to 1. */
  alpha?: ValueOr<S, number, E>;
  /** Sprite tint multiplied into the texture. Defaults to `0xffffff`. */
  tint?: ValueOr<S, number, E>;
  /** Whether the sprite is drawn. Defaults to true. */
  visible?: ValueOr<S, boolean, E>;
  /** Overlap tie-breaker within the owning entity layer. Defaults to 0. */
  order?: ValueOr<S, number, E>;
}

/**
 * Current game data and shared services for visual and layer factories.
 * `projection` and `state` always read the runtime's current values.
 *
 * `shared` is a per-runtime scratch map available to visuals, layers, and the
 * animator. Components can put shared objects in it under a unique `Symbol`
 * key; the entries are discarded when the runtime closes. Delete entries your
 * component owns in `destroy`. Game state belongs in the session, not here.
 */
export interface VisualContext<S extends GameState> {
  /** Current logical-to-screen projection. */
  readonly projection: Projection;
  /** Current session state. */
  readonly state: S;
  /** Per-runtime scratch map shared with layers and the animator; reset when a new runtime mounts. */
  readonly shared: Map<unknown, unknown>;
  /** Resolves a `Texture` unchanged; for string refs, returns the `Assets` cache entry when present, otherwise `Texture.from(ref)`. */
  texture(ref: TextureRef): Texture;
}

type StateEntity<S extends GameState> = S["entities"][number];

type EntityForType<
  S extends GameState,
  K extends StateEntity<S>["type"],
> = string extends StateEntity<S>["type"] ? Entity : Extract<StateEntity<S>, { type: K }>;

/**
 * The visual definitions for a game, keyed by entity `type`. Each key narrows
 * the matching factory's entity parameter and each sprite spec callback to
 * that entity subtype. Supply this type as {@link Presentation.entityVisuals},
 * or let a {@link Presentation} annotation infer it.
 *
 * For this mapping to narrow callbacks, declare `S["entities"]` as a union of
 * entity interfaces with literal `type` fields. If the field is only typed as
 * `Entity[]`, TypeScript has no subtype information to recover.
 *
 * @see Presentation.entityVisuals
 * @see EntityVisualDefinition
 */
export type EntityVisuals<S extends GameState, A> = {
  [K in StateEntity<S>["type"]]?: EntityVisualDefinition<S, A, EntityForType<S, K>>;
};

/**
 * The value accepted under one entity key in {@link EntityVisuals}: either a
 * {@link SpriteVisualSpec} for a single sprite or an
 * {@link EntityVisualFactory} function for a custom Pixi display tree. `E` is
 * the entity subtype selected by that key; applications normally use this type
 * through `EntityVisuals` rather than writing it directly.
 *
 * @see EntityVisuals
 * @see SpriteVisualSpec
 * @see EntityVisualFactory
 */
export type EntityVisualDefinition<S extends GameState, A, E extends Entity = Entity> =
  EntityVisualFactory<S, A, E> | SpriteVisualSpec<S, E>;

/**
 * Selects the display object intended for presentation-level transforms.
 *
 * Returns `visual.content` when supplied, otherwise `visual.root`. The runtime
 * itself still positions and fades the separate entity host.
 *
 * @see EntityVisual
 * @see Animator
 */
export function visualContent<S extends GameState, A, E extends Entity>(
  visual: EntityVisual<S, A, E>,
): Container {
  return visual.content ?? visual.root;
}

function resolveValue<S extends GameState, T, E extends Entity>(
  value: ValueOr<S, T, E> | undefined,
  entity: E,
  state: S,
  fallback: T,
): T {
  if (value === undefined) return fallback;
  return typeof value === "function" ? (value as (entity: E, state: S) => T)(entity, state) : value;
}

function isFactory<S extends GameState, A, E extends Entity>(
  definition: EntityVisualDefinition<S, A, E>,
): definition is EntityVisualFactory<S, A, E> {
  return typeof definition === "function";
}

function createSpriteVisual<S extends GameState, A, E extends Entity>(
  spec: SpriteVisualSpec<S, E>,
  ctx: VisualContext<S>,
  initialEntity: E,
): EntityVisual<S, A, E> {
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

/** @internal Runtime factory dispatcher. */
export function createEntityVisual<S extends GameState, A>(
  definition: EntityVisualDefinition<S, A, Entity> | undefined,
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
  return createSpriteVisual(definition, ctx, entity);
}
