# 7. Entity visuals and bindings

Entity visuals are where logical entities meet Pixi display objects. Rigidity never invents entity art: a game maps each entity `type` to a sprite spec or a custom `EntityVisual` factory. This chapter explains both forms, the `EntityVisual` contract, the runtime host wrapper, the visual lifecycle across transitions, and the `tween` bindings used by the default animator.

## Two kinds of visual definitions

`Presentation.entityVisuals` is a map from entity type to `EntityVisualDefinition<S, A>`:

```ts
interface EntityVisual<S extends GameState, A> {
  readonly root: Container;
  readonly content?: Container;
  update(entity: Entity, state: S, transition?: Transition<S, A>): void;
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
- If an entity type has no definition, the runtime mounts a host with an empty visual. Nothing is drawn; there is no placeholder fallback.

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

`ValueOr<S, T>` means a literal `T` or a function `(entity, state) => T`. This lets a sprite react to entity and global state without a factory:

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
    offset: [0, 0.5],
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

Sprite geometry is computed from the current projection: the sprite is scaled so its width is `size * rect.width`, where `rect = ctx.projection.cellRect(entity.pos.x, entity.pos.y)`. Height follows texture aspect. The visual root's local origin is the top-left of the projected cell, and the inner sprite is positioned at `(anchor.x + offset.x) * rect.width`, `(anchor.y + offset.y) * rect.height`.

- `size` is a fraction of a projected cell, not fixed pixels.
- `anchor` and `offset` control placement inside the cell. `[0.5, 0.5]` centers; `[0, 0]` places the texture top-left at cell top-left; `[0.5, 1]` and offset `[0, 0.5]` anchor the bottom center.
- `texture` strings are resolved by `VisualContext.texture`: first by checking Pixi's `Assets` cache for aliases, then falling back to `Texture.from(ref)`. A `Texture` instance can be passed directly. Returning `undefined` hides the sprite.
- The sprite view exposes the `Sprite` itself as `visual.content`; `visualContent(visual)` returns `content ?? root`, which host animations can transform.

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

      const draw = () => {
        const rect = ctx.projection.cellRect(entity.pos.x, entity.pos.y);
        const w = rect.width;
        const h = rect.height;
        base.clear();
        base.roundRect(w * 0.18, h * 0.3, w * 0.64, h * 0.4, 8).fill(0x334155);
        lamp.clear();
        lamp.circle(w / 2, h * 0.42, w * 0.1).fill(0xffd76d);
      };
      draw();

      return {
        root,
        content: root,
        order: () => 1,
        layout() {
          draw();
        },
        update(next) {
          lamp.visible = Boolean((next as SwitchEntity).active);
        },
        destroy() {
          // Remove listeners or external resources here if any.
        },
      };
    },
  },
};
```

Field by field:

- **`root`** is required. The runtime puts it inside its own entity host container, places the host at the projected cell, orders it, and destroys it when the entity visual is removed or the runtime tears down.
- **`content`** is optional. `visualContent(visual)` returns `content ?? root`. It exists for presentation-driven transform animations (entrance/exit/win scaling) so scaling can happen around the visual body's natural origin. The runtime only animates the host, not `content`.
- **`update(entity, state, transition?)`** runs on mount, during reconcile for surviving entities with the after state and active transition, and during finalize/snap with the after state and `undefined`. It receives the entity from the relevant snapshot. Derive canonical appearance from `(entity, state)` so finalize restores it.
- **`layout(projection)`** runs when the projection changes. Use it to recompute pixel geometry (for example cell-sized Graphics). It is also called after initial creation.
- **`order(entity, state)`** is an optional numeric tie-breaker inside the owning entity layer. Runtime entity ordering is projected row first, then `order`, then state order.
- **`tween`** is an optional map from entity state property name to a `VisualPropertyBinding`. The default animator uses it for automatic changed-property tweening and for explicit `transition` delta targets.
- **`destroy()`** is called right before the runtime destroys the host. Use it for non-container resources. The runtime destroys the host and its children, including `root`; do not destroy `root` yourself in normal removal.

`VisualContext` is live and shared by visuals, layers, and animators:

```ts
interface VisualContext<S> {
  readonly projection: Projection; // current logical-to-pixel projection
  readonly state: S; // current session state
  readonly shared: Map<unknown, unknown>;
  texture(ref: TextureRef): Texture;
}
```

### Textures and assets

Rigidity does not preload entity art for you. Preload assets in the host before mounting gameplay:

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

- The runtime and animator move the **host** in screen pixels.
- The default animator fades the **host** for spawn/despawn.
- The visual owns everything beneath `root`, including its own alpha, scale, sprites, and drawings.
- The runtime never overwrites a visual property just to reset animation state.
- A visual opts into animator-controlled properties only through explicit `tween` bindings.

There is no `managed` or `preserveAlpha` switch. If a custom visual wants to control its own placement, it can position its children inside `root`; the host itself remains the entity's logical screen position.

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
  update(entity) {
    root.alpha = 0.4 + 0.6 * entity.glow;
    sprite.rotation = entity.rotation;
    sprite.scale.x = 0.8 + 0.2 * entity.scaleX;
    sprite.tint = entity.tint;
  },
};
```

Rules for bindings:

- Both the before and after entity values must be numbers for automatic tweening to apply. Booleans, strings, and points are skipped.
- The target property must be numeric and writable. `target` may be a nested object such as `sprite.scale` with property `"x"`.
- `map` applies to both endpoints. For explicit `transition` delta keys, the start comes from the before entity property (or `0` when absent) and the end is the delta target.
- The binding key matches the entity property name, not the target property name.
- `update` must derive the visual property from the same mapping so mount, reconcile, and finalize show canonical state.
- Automatic changed-binding tweening runs for any delta naming the entity’s `id`. Explicit `transition` delta targets tween through bindings as well. See [chapter 5](./05-deltas.md) and [chapter 9](./09-animation.md).

A common pattern keeps the mapping in one place:

```ts
const alphaFor = (value: number) => 0.4 + 0.6 * value;

const visual = {
  root,
  tween: { glow: { target: root, property: "alpha", map: alphaFor } },
  update(entity) {
    root.alpha = alphaFor(entity.glow);
  },
};
```

## Visual lifecycle across transitions

The runtime reconciles entity visuals against the after state for every transition (step, undo, or reset):

- **New entity** — the visual is created from its type definition, mounted in an entity host at the after-state projected cell, and updated with `(entity, after, transition)`. It is added to whichever entity layer matches its `include` predicate.
- **Surviving entity** — the existing visual and host are kept. If its entity `type` changed, the old visual is destroyed and a new one is created. Otherwise the visual is updated with the after state while the host keeps its before pixel position so animation motions can move it; ordering is updated from the after state.
- **Removed entity** — the visual stays alive in its host and is marked pending removal. It is not updated before animation. After the animator finishes, finalize destroys it.

At finalize, removed visuals are destroyed, every surviving host is placed at its after-state projected cell, host alpha is reset to `1`, and `visual.update(entity, after, undefined)` restores canonical visuals. Custom layers then receive `(after, undefined)`.

A visual removed because its entity was removed is not updated with after-state props; its last appearance remains during despawn animation. If an entity’s `id` persists but its `type` changes, the old visual's `destroy` runs and a new visual is built from the new type's definition.

## Hiding entities versus deleting them

For games with a fixed cast (reusable boxes, plates, doors), keep entities in state and hide or restyle them in the visual:

- sprite spec `visible: false` or `texture: undefined`;
- custom `update` setting `root.visible = false` or drawing nothing;
- alpha/scale derived from state.

Stable `id` values preserve hosts and tween bindings. Add or remove entities in rules only when an entity truly exists conditionally (projectiles, collectibles), where creating/destroying a visual is desired.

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

- **Not restoring transforms in `update`.** If a custom motion tweens a visual's own child transform and `update` does not reset it, finalize cannot restore it. The runtime host position/alpha are restored by the runtime; visual-owned properties are the visual's responsibility.
- **Using a Point property as a binding target.** A binding writes a single numeric property. Target `sprite.scale` with property `"x"` or `"y"`, not `sprite` with `"scale"`.
- **Assuming `update` runs once.** It runs on mount, every reconcile, and finalize; it must be idempotent.
- **Forgetting projection changes.** If a custom visual draws at fixed pixel sizes, implement `layout` and read `ctx.projection.cellRect`.
- **Accessing destroyed visuals.** `runtime.entity(id)` returns the live handle including pending removals until finalize. Do not keep stale references without checking existence.
- **Letting visuals own game logic.** A visual renders `(entity, state)` and may call host callbacks; rules and session own state.

## Summary

- `entityVisuals` maps entity types to sprite specs or custom `EntityVisual` factories.
- Custom visuals own a Pixi subtree under a runtime-managed host in screen pixels.
- `update` derives canonical visuals from state; `layout` rebuilds pixel geometry when the projection changes.
- `tween` bindings connect numeric entity properties to numeric visual properties.
- Missing visual definitions draw nothing; there is no placeholder fallback.

Next, [chapter 8](./08-overlays-and-layers.md) covers layers, entity layers, and shared context.
