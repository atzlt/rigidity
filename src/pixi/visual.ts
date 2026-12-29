import { Container, Sprite, Texture } from "pixi.js";
import type { Entity, GameState, Transition } from "../core";
import { cellRect, type Projection } from "./projection";

/** A `Texture` instance, an asset alias in Pixi's `Assets` cache, or a URL understood by `Texture.from`. */
export type TextureRef = Texture | string;

/** A literal value or a function deriving it from the entity and state. */
export type ValueOr<S, T, E extends Entity = Entity> = T | ((entity: E, state: S) => T);

/**
 * Maps a numeric entity property to a writable numeric property on a Pixi
 * display object for the default animator. Both before and after entity values
 * must be numbers for automatic tweening; `map` converts each endpoint to the
 * target property's value.
 *
 * The default animator's automatic pass runs for every delta naming an entity
 * with a numeric `id` and tweens each binding whose state property changed
 * numerically between `transition.before` and `transition.after`. A
 * `transition` delta's explicit numeric `to` key also tween through the
 * binding, using the before property (or `0` when absent) as the start; keys
 * without a matching binding are ignored. Within one transition each
 * `(id, property)` pair is claimed once, with explicit `transition.to` keys
 * claimed before the automatic pass, so later deltas do not duplicate a tween.
 * Initialize the bound visual property from the initial entity with the same
 * mapping in the visual factory; after that the animator owns the property
 * whenever it tweens. Bindings target numeric properties on the visual's own
 * display objects, while spawn/despawn host fades are separate.
 *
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
 * Live handle for one entity visual during a runtime, returned by
 * `runtime.entity(id)` and animator contexts. A handle remains valid through a
 * transition, including for removed entities pending cleanup, but is destroyed
 * during finalize after despawn animation; do not retain it across transitions
 * or runtime teardown.
 */
export interface EntityHandle<S extends GameState, A> {
  /** Stable logical entity id. */
  readonly id: number;
  /** Runtime-owned host container positioned in stage pixels; animator motions move and fade this container. */
  readonly host: Container;
  /** The entity's visual implementation. */
  readonly visual: EntityVisual<S, A>;
}

/**
 * Live visual for one entity, mounted inside a runtime-owned host container.
 * The runtime owns host placement, stacking, visibility during removal, and
 * spawn/despawn host fades; the visual owns everything under `root`.
 *
 * Visuals are created once per mounted entity: on mount, when an entity is
 * added, or when an entity's `id` persists but its `type` changes. The runtime
 * mounts `root` inside its own host container, places that host at the
 * projected cell, and owns host stacking and spawn/despawn fades. The runtime
 * calls `layout(projection)` immediately after creation and again on viewport
 * or map-dimension changes, but never calls `update` automatically: movement,
 * fades, tints, and other changes during turns must come from deltas, declared
 * `tween` bindings, and registered motions. Finalize does not snap survivors
 * or reset visual properties, so a custom motion must end at the values the
 * next turn expects. The runtime destroys the host and its children, including
 * `root`, when the entity is removed or the runtime tears down.
 *
 * For a game with a fixed cast of entities, prefer keeping entities in state
 * and hiding or restyling them in the visual; deleting and re-adding creates a
 * new visual and discards bindings and transient state. Stable `id` values
 * preserve hosts and tween bindings across steps.
 *
 * @example
 * import { Container, Graphics } from "pixi.js";
 * import type { EntityVisualDefinition } from "rigidity/pixi";
 *
 * const switchVisual: EntityVisualDefinition<MyState, MyAction> = {
 *   create(ctx, entity) {
 *     const root = new Container();
 *     const base = new Graphics();
 *     const lamp = new Graphics();
 *     root.addChild(base, lamp);
 *     const glow = (entity as { glow: number }).glow;
 *     lamp.alpha = 0.2 + 0.8 * glow;
 *
 *     return {
 *       root,
 *       tween: {
 *         glow: { target: lamp, property: "alpha", map: (v) => 0.2 + 0.8 * v },
 *       },
 *       layout() {
 *         const { cellWidth: w, cellHeight: h } = ctx.projection;
 *         base.clear().roundRect(w * 0.18, h * 0.3, w * 0.64, h * 0.4, 8).fill(0x334155);
 *         lamp.clear().circle(w / 2, h * 0.42, w * 0.1).fill(0xffd76d);
 *       },
 *     };
 *   },
 * };
 */
export interface EntityVisual<S extends GameState, A> {
  /** Required Pixi subtree, mounted as a child of the runtime-owned host and destroyed with it. */
  readonly root: Container;
  /**
   * Optional primary transform node used for presentation animations such as
   * scaling or rotating a sprite. `visualContent(visual)` returns `content ??
   * root`. The runtime itself only moves and fades the host.
   */
  readonly content?: Container;
  /**
   * Optional manual appearance pass. The runtime never calls it automatically:
   * mount and projection changes call `layout`, while deltas, `tween`
   * bindings, and animator motions own transition-time changes. Call it
   * explicitly from a custom motion or lifecycle callback when appearance must
   * be replaced wholesale.
   */
  update?(entity: Entity, state: S, transition?: Transition<S, A>): void;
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
  order?(entity: Entity, state: S): number;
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
 * Factory that creates one entity's visual from the live visual context and its
 * initial entity snapshot. Runs once when the entity mounts or changes type;
 * allocate persistent objects here and draw pixel geometry in `layout`, which
 * the runtime calls immediately after creation and whenever the projection
 * changes.
 */
export type EntityVisualFactory<S extends GameState, A> = (
  ctx: VisualContext<S>,
  entity: Entity,
) => EntityVisual<S, A>;

/**
 * Declarative sprite visual for one entity type. The runtime creates a
 * `Container` root with one `Sprite` child (exposed as `content`).
 * `texture`, `visible`, `alpha`, `tint`, `order`, `size`, `anchor`, and
 * `offset` may be literals or functions of `(entity, state)`; functions are
 * read when the visual is created and whenever its manual `update` method is
 * called, not automatically on transitions. Transition-time changes use
 * `tween` bindings or registered motions. The spec's functions are typed with
 * the base `Entity`; cast to the game's entity type when reading extra fields.
 *
 * @example
 * import type { SpriteVisualSpec } from "rigidity/pixi";
 *
 * const boxVisual: SpriteVisualSpec<MyState> = {
 *   texture: "box",
 *   size: 0.9,
 *   anchor: [0.5, 0.5],
 *   tint: (entity) =>
 *     (entity as { locked?: boolean }).locked ? 0x888888 : 0xffffff,
 *   order: 2,
 * };
 */
export interface SpriteVisualSpec<S extends GameState> {
  /** Texture instance, asset alias, or URL. Returning `undefined` hides the sprite. */
  texture: ValueOr<S, TextureRef | undefined>;
  /** Sprite width as a fraction of the projected cell width; height follows texture aspect. Defaults to 1. */
  size?: ValueOr<S, number>;
  /**
   * Sprite anchor in normalized texture space: `[0, 0]` is the texture's
   * top-left, `[0.5, 0.5]` its center, `[1, 1]` its bottom-right. The anchor
   * point is placed at `(anchor + offset) * projectedCellSize` inside the
   * host's cell. Defaults to `[0.5, 0.5]`.
   */
  anchor?: ValueOr<S, readonly [number, number]>;
  /** Offset in cell fractions added to `anchor` when positioning the sprite. Positive y moves down. Defaults to `[0, 0]`. */
  offset?: ValueOr<S, readonly [number, number]>;
  /** Sprite opacity. Defaults to 1. */
  alpha?: ValueOr<S, number>;
  /** Sprite tint multiplied into the texture. Defaults to `0xffffff`. */
  tint?: ValueOr<S, number>;
  /** Whether the sprite is drawn. Defaults to true. */
  visible?: ValueOr<S, boolean>;
  /** Overlap tie-breaker within the owning entity layer. Defaults to 0. */
  order?: ValueOr<S, number>;
}

/**
 * Live runtime context passed to custom visual factories and layer factories.
 * Its `projection` and `state` getters always read the runtime's current
 * values; animators receive the same projection, shared map, and texture
 * resolver through `AnimatorContext` instead of state.
 *
 * `shared` is created once per mounted runtime and shared by all visuals,
 * layers, and the animator. Use it with a module-local `Symbol` key to publish
 * handles such as a backdrop graphic without module-level state; entries do
 * not survive runtime teardown. Layers should delete entries they own in
 * `destroy`. Never store game state in `shared`; game state belongs in the
 * session.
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

/** Object-form custom visual factory; equivalent to `EntityVisualFactory`, with `create` called once per mounted entity. */
export interface EntityVisualCreator<S extends GameState, A> {
  create(ctx: VisualContext<S>, entity: Entity): EntityVisual<S, A>;
}

/** A visual definition is a custom factory (function or `{ create }` object) or a declarative sprite spec. */
export type EntityVisualDefinition<S extends GameState, A> =
  EntityVisualFactory<S, A> | EntityVisualCreator<S, A> | SpriteVisualSpec<S>;

/** Returns `visual.content ?? visual.root`, the node presentation animations should scale or transform. */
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
 * Creates the visual for one entity. A missing definition produces an empty
 * `Container` visual that draws nothing; the framework never draws placeholder
 * graphics.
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
