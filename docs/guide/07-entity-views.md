# 7. Entity visuals and bindings

Entity visuals are where logical entities meet Pixi display objects. Rigidity never invents entity art: a game maps each entity `type` to a sprite spec or a custom `EntityVisual` factory. Both forms share the same runtime host wrapper, lifecycle, and tween bindings.

## Two kinds of visual definitions

`Presentation.entityVisuals` is a map from entity type to `EntityVisualDefinition<S, A>`:

```ts
interface EntityVisual<S extends GameState, A> {
  readonly root: Container;
  readonly content?: Container;
  update?(entity: Entity, state: S, transition?: Transition<S, A>): void;
  layout?(projection: Projection): void;
  order?(entity: Entity, state: S): number;
  tween?: Record<string, VisualPropertyBinding>;
  destroy?(): void;
}

type EntityVisualDefinition<S, A> =
  EntityVisualFactory<S, A> | EntityVisualCreator<S, A> | SpriteVisualSpec<S>;
```

- A **sprite spec** is data: texture, size, anchor, offset, alpha, tint, visibility, and order, each a literal or a function of `(entity, state)`. It is the fastest way to draw image entities.
- A **custom factory** is a function `(ctx, entity) => EntityVisual` or an object with `create(ctx, entity)`. Use it for custom drawing, multiple children, pointer handling, or state-dependent geometry.
- If an entity type has no definition, the runtime mounts an empty visual in the entity host. Nothing is drawn; there is no placeholder fallback.

## Sprite specs

```ts
interface SpriteVisualSpec<S> {
  texture: ValueOr<S, TextureRef | undefined>;
  size?: ValueOr<S, number>; // fraction of cell width, default 1
  anchor?: ValueOr<S, readonly [number, number]>; // default [0.5, 0.5]
  offset?: ValueOr<S, readonly [number, number]>; // cell fractions, default [0, 0]
  alpha?: ValueOr<S, number>; // default 1
  tint?: ValueOr<S, number>; // default 0xffffff
  visible?: ValueOr<S, boolean>; // default true
  order?: ValueOr<S, number>; // overlap tie-breaker, default 0
}
```

`ValueOr<S, T>` means a literal `T` or a function `(entity, state) => T`. This lets a sprite derive appearance from entity and global state without a custom factory:

```ts
const entityVisuals = {
  player: {
    texture: "player",
    size: 1,
    anchor: [0.5, 0.5],
    order: 4,
  },
  door: {
    texture: (entity) => (entity.open ? "door-open" : "door-closed"),
    size: 1,
    anchor: [0.5, 1],
    visible: (entity, state) => state.showsDoors,
    order: 1,
  },
  box: {
    texture: "box",
    alpha: (entity) => 0.3 + 0.7 * entity.opacity,
    tint: (entity) => (entity.locked ? 0x888888 : 0xffffff),
    order: 2,
  },
};
```

The spec's functions are evaluated when the sprite visual is created and whenever its manual `update(entity, state)` method is called. They are typed with the base `Entity`, so cast to our game's entity type when reading extra fields. The runtime does not call `update` automatically, so transition-time changes should use `tween` bindings or a registered motion that calls `visual.update`. The example's `door` and `box` state functions are read on mount and after an explicit update.

Sprite geometry is computed from the current projection: the sprite is scaled so its width is `size * rect.width`, where `rect = cellRect(ctx.projection, entity.pos.x, entity.pos.y)`. Height follows texture aspect. The visual root's local origin is the top-left of the projected cell, and the inner sprite is positioned at `(anchor.x + offset.x) * rect.width`, `(anchor.y + offset.y) * rect.height`.

- `size` is a fraction of a projected cell, not fixed pixels.
- `anchor` decides which point of the texture sits at the sprite's position: `[0.5, 0.5]` centers it; `[0, 0]` places the texture top-left; `[0.5, 1]` places the texture's bottom-center. With no offset, `[0.5, 0.5]` puts the texture center at the cell center, and `[0.5, 1]` puts the texture's bottom edge on the cell's bottom edge.
- `offset` is added in cell fractions. Positive `x` moves right and positive `y` moves down; defaults to `[0, 0]`.
- `texture` strings are resolved by `VisualContext.texture`: first by checking Pixi's `Assets` cache for aliases, then falling back to `Texture.from(ref)`. A `Texture` instance can be passed directly. Returning `undefined` hides the sprite.
- The sprite view exposes the `Sprite` itself as `visual.content`; `visualContent(visual)` returns `content ?? root`, which presentation animations can transform.

## Custom visuals

A custom factory receives a live `VisualContext` and the entity once, when the visual is mounted:

```ts
const entityVisuals: Record<string, EntityVisualDefinition<MyState, MyAction>> = {
  switch: {
    create(ctx, entity): EntityVisual<MyState, MyAction> {
      const root = new Container();
      const base = new Graphics();
      const lamp = new Graphics();
      root.addChild(base, lamp);

      lamp.alpha = 0.2 + 0.8 * (entity as { glow: number }).glow;

      return {
        root,
        content: root,
        order: () => 1,
        tween: {
          glow: { target: lamp, property: "alpha", map: (v) => 0.2 + 0.8 * v },
        },
        layout() {
          const w = ctx.projection.cellWidth;
          const h = ctx.projection.cellHeight;
          base.clear();
          base.roundRect(w * 0.18, h * 0.3, w * 0.64, h * 0.4, 8).fill(0x334155);
          lamp.clear();
          lamp.circle(w / 2, h * 0.42, w * 0.1).fill(0xffd76d);
          root.pivot.set(w / 2, h / 2);
          root.position.set(w / 2, h / 2);
        },
        destroy() {
          // Remove listeners or external resources here if any.
        },
      };
    },
  },
};
```

The factory allocates persistent objects and initializes visual properties that tween bindings own. `layout` redraws pixel geometry from the current projection. Each field has a distinct job:

- **`root`** is required. The runtime puts it inside its own entity host container, places the host at the projected cell, orders it, and destroys it when the entity visual is removed or the runtime tears down.
- **`content`** is optional. `visualContent(visual)` returns `content ?? root`. It exists for presentation-driven transform animations (entrance, exit, win scaling) so scaling can happen around the visual body's natural origin. Built-in movement and host fades target the host; custom motions can transform `content`.
- **`update?(entity, state, transition?)`** is an optional manual hook. The runtime never calls it automatically: mount and projection changes call `layout`, while the animator owns transition-time changes through deltas, `tween` bindings, and registered motions. Call it explicitly from a custom motion or lifecycle callback when a visual needs a complete appearance replacement that cannot be expressed as a tween.
- **`layout(projection)`** runs once when the visual mounts and again when the projection changes. Build or redraw pixel geometry here (for example cell-sized `Graphics`); the factory only allocates objects because mount calls `layout` immediately after creation.
- **`order(entity, state)`** is an optional numeric tie-breaker inside the owning entity layer. Runtime entity ordering is projected row first, then `order`, then state order, then id; it defaults to `0`.
- **`tween`** is an optional map from entity state property name to a `VisualPropertyBinding`. The default animator uses it for automatic changed-property tweening and for explicit `transition` delta targets.
- **`destroy()`** is called right before the runtime destroys the host. Use it for non-container resources or shared-context entries. The runtime destroys the host and its children, including `root`; do not destroy `root` yourself in normal removal.

`VisualContext` is live and is passed to custom visual and layer factories:

```ts
interface VisualContext<S> {
  readonly projection: Projection; // current logical-to-pixel projection
  readonly state: S; // current session state
  readonly shared: Map<unknown, unknown>;
  texture(ref: TextureRef): Texture;
}
```

Its `projection` and `state` getters always read the runtime's current values. Animators receive the same projection, shared map, and texture resolver through `AnimatorContext` instead of `state`.

### Textures and assets

Rigidity does not preload entity art for us. Preload assets in the host before mounting gameplay:

```ts
import { Assets } from "pixi.js";

await Assets.init({ manifest: { bundles: [...] } });
await Assets.loadBundle("level");
```

Then pass cached aliases (`"player"`) or `Texture` instances into sprite specs. `VisualContext.texture` resolves aliases from the Assets cache and falls back to `Texture.from(ref)`. Preloading avoids ordering races.

## The runtime host wrapper

Each entity visual lives inside a runtime-owned host container:

```text
EntityLayer.root
└── entity host       ← runtime-owned: screen position, row order, spawn/despawn alpha
    └── EntityVisual.root
```

This separation removes ownership flags:

- The runtime positions the host on mount, relayout, and new-entity reconcile; animator motions move the **host** in screen pixels during turns.
- The default animator fades the **host** for spawn and despawn.
- The visual owns everything beneath `root`, including its own alpha, scale, sprites, and drawings.
- The runtime never overwrites a visual property just to reset animation state, and finalize does not snap survivors.
- A visual opts into animator-controlled properties only through explicit `tween` bindings.

There is no `managed` or `preserveAlpha` switch. If a custom visual wants different placement, it can position its children inside `root`; the host itself remains the entity's logical screen position.

## `tween` bindings

A `VisualPropertyBinding` describes one numeric property that may be tweened:

```ts
interface VisualPropertyBinding {
  target: object; // object with a numeric property, e.g. Container
  property: string; // property name on target
  map?: (value: number) => number; // entity value -> visual value
}
```

Example bindings:

```ts
const visual: EntityVisual<MyState, MyAction> = {
  root,
  tween: {
    alpha: { target: root, property: "alpha" },
    glow: {
      target: root,
      property: "alpha",
      map: (v) => 0.4 + 0.6 * v,
    },
    rotation: { target: sprite, property: "rotation" },
    scaleX: { target: sprite.scale, property: "x", map: (v) => 0.8 + 0.2 * v },
    tint: { target: sprite, property: "tint" },
  },
};

// In the factory, initialize from the starting entity with the same mappings:
root.alpha = 0.4 + 0.6 * (initialEntity as MyEntity).glow;
sprite.rotation = (initialEntity as MyEntity).rotation;
sprite.scale.x = 0.8 + 0.2 * (initialEntity as MyEntity).scaleX;
sprite.tint = (initialEntity as MyEntity).tint;
```

Rules for bindings:

- Both the before and after entity values must be numbers for automatic tweening to apply. Booleans, strings, and points are skipped.
- The target property must be numeric and writable. `target` may be a nested object such as `sprite.scale` with property `"x"`.
- `map` applies to both endpoints. For explicit `transition` delta keys, the start comes from the before entity property (or `0` when absent) and the end is the delta target; the target must be numeric.
- The binding key matches the entity property name, not the target property name.
- Initialize the visual property from the initial entity with the same mapping when the visual is created; after that, the tween binding owns that property when the animator tweens it.
- Automatic changed-binding tweening runs for any delta naming the entity's `id`. Explicit `transition` delta targets tween through bindings as well. See [chapter 5](./05-deltas.md) and [chapter 9](./09-animation.md).

A common pattern keeps the mapping in one place:

```ts
const alphaFor = (value: number) => 0.4 + 0.6 * value;

// In the factory, initialize from the starting entity:
root.alpha = alphaFor(initialEntity.glow);

const visual = {
  root,
  tween: { glow: { target: root, property: "alpha", map: alphaFor } },
};
```

## Visual lifecycle across transitions

For each transition (step, undo, or reset), the runtime reconciles entity hosts against the after state:

- **New entity** — the visual is created from its type definition with the initial (after-state) entity, mounted in an entity host at the after-state projected cell, and laid out with `layout(projection)`. It belongs to whichever entity layer matches its `include` predicate; if no entity layer matches it, no visual is mounted.
- **Surviving entity** — the existing visual and host are kept untouched. If its entity `type` changed, the old visual is destroyed and a new one is created. Host ordering is updated from the after state.
- **Removed entity** — the visual stays alive in its host and is marked pending removal. After the animator finishes, cleanup destroys it.

The runtime does not call `visual.update` on survivors before or after animation and does not move survivors to after-state positions. The animator owns every visual change through deltas, bindings, and registered motions. Custom layers receive `(after, transition)` during reconcile and `(after, undefined)` after animation; removed hosts are destroyed at cleanup.

A visual removed because its entity was removed keeps its last appearance during despawn animation. If an entity's `id` persists but its `type` changes, the old visual's `destroy` runs and a new visual is built from the new type's definition.

## Hiding entities versus deleting them

For games with a fixed cast (reusable boxes, plates, doors), keep entities in state and hide or restyle them in the visual:

- sprite spec `visible: false` or `texture: undefined`;
- a tween binding or custom motion driving numeric properties such as `root.alpha`, `sprite.scale`, or tint from a numeric state field;
- a custom motion for non-numeric changes such as `root.visible` or a texture swap, or an explicit `visual.update(...)` call when appearance must be replaced wholesale.

Stable `id` values preserve hosts and tween bindings. Add or remove entities in rules only when an entity truly exists conditionally (projectiles, collectibles), where creating and destroying a visual is desired.

## Interactivity

A custom visual or sprite spec can enable pointer events on its display objects:

```ts
const sprite = new Sprite(texture);
sprite.eventMode = "static";
sprite.cursor = "pointer";
sprite.on("pointertap", () => {
  // Host callback; do not mutate session.state directly from a visual.
});
```

Clean up listeners or external references in `destroy`. For shared tooltip or selection UI, coordinate through `VisualContext.shared` with a layer, as described in [chapter 8](./08-overlays-and-layers.md). Never mutate game state directly from a visual; dispatch through the runtime or host callbacks.

## Common visual mistakes

- **Leaving a visual changed after a motion.** The runtime has no final `update` pass and does not snap survivors; a custom motion that tweens or replaces visual properties must end at the desired values or reset transient transforms itself.
- **Using a Point property as a binding target.** A binding writes a single numeric property. Target `sprite.scale` with property `"x"` or `"y"`, not `sprite` with `"scale"`.
- **Expecting `update` to run automatically.** Mount calls `layout`; the runtime never calls `update` automatically, so deltas, tween bindings, and motions own all changes during turns.
- **Forgetting projection changes.** If a custom visual draws at fixed pixel sizes, implement `layout` and read `ctx.projection` helpers instead.
- **Accessing destroyed visuals.** `runtime.entity(id)` returns the live handle including pending removals until cleanup. Do not keep stale references without checking existence.
- **Letting visuals own game logic.** A visual renders `(entity, state)` and may call host callbacks; rules and session own state.
