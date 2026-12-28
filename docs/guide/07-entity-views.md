# 7. Entity views and bindings

Entity views are where game state meets Pixi display objects. Rigidity never invents entity art: a game maps each entity `type` to a sprite spec or a view factory. This chapter explains both definitions, the `EntityView` contract, the view lifecycle across transitions, and the `tween` bindings the default animator uses.

## The two kinds of view definitions

`Presentation.views` is a map from entity type to `EntityViewDefinition<S>`:

```ts
type EntityViewDefinition<S> = EntitySpriteSpec<S> | EntityViewFactory<S>;
```

A **sprite spec** is data: texture, size, anchor, offset, alpha, tint, z-bias, and visibility, each of which may be a literal or a function of `(entity, state)`. It is the fastest way to show image entities.

A **factory** is an object with `create(ctx, entity)` returning an `EntityView`. Use it when you need custom drawing, multiple child objects, state-dependent geometry, pointer interactions, or anything beyond one Sprite.

When the runtime reconciles an entity and finds no definition for its type, it falls back to a dev placeholder (`fallback: "placeholder"`) or an empty container (`fallback: "none"`). See [chapter 6](./06-presentation-and-theme.md#fallback-tiles).

## Sprite specs

```ts
interface EntitySpriteSpec<S> {
  texture: ValueOr<S, TextureRef | undefined>;
  size?: ValueOr<S, number>; // width as fraction of a cell, default 0.9
  anchor?: ValueOr<S, readonly [number, number]>; // default [0.5, 0.5]
  offset?: ValueOr<S, readonly [number, number]>; // cells, default [0, 0]
  alpha?: ValueOr<S, number>; // default 1
  tint?: ValueOr<S, number>; // default 0xffffff
  zBias?: ValueOr<S, number>; // default 0
  visible?: ValueOr<S, boolean>; // default true
}
```

`ValueOr<S, T>` means either a `T` or a function `(entity, state) => T`. This lets a sprite react to entity and global state without writing a factory:

```ts
const views = {
  player: {
    texture: "player",
    size: 0.9,
    anchor: [0.5, 0.5],
    zBias: 4,
  },
  door: {
    texture: (entity) => (entity.open ? "door-open" : "door-closed"),
    size: 1,
    anchor: [0.5, 1],
    offset: [0, 0.5],
    visible: (entity, state) => state.showsDoors,
    zBias: 1,
  },
  box: {
    texture: "box",
    alpha: (entity) => 0.3 + 0.7 * entity.opacity,
    tint: (entity) => (entity.locked ? 0x888888 : 0xffffff),
    zBias: 2,
  },
};
```

How the sprite view computes geometry: it uses the texture's natural width to scale the sprite so its width equals `size * cellSize` (height follows aspect). Anchor picks the point on the texture placed at the anchored cell position. The container is positioned by the runtime at the entity's cell top-left `(x * cellSize, y * cellSize)`; the sprite's local position is `(anchor.x + offset.x) * cellSize, (anchor.y + offset.y) * cellSize`.

Some consequences:

- `size` is a fraction of a cell, not pixels. `1` fills the cell width; `0.9` leaves a margin.
- `anchor` + `offset` control placement inside the cell. `[0.5, 0.5]` centers; `[0, 0]` puts the texture's top-left at the cell's top-left; `[0.5, 1]` anchors the bottom center at the cell top-left plus offset. Offset is in cells, so `[0, -0.1]` moves the sprite up a tenth of a cell.
- `texture` strings are resolved by `ViewContext.texture`: first by checking Pixi `Assets` cache aliases, then falling back to `Texture.from(ref)`. You can also pass a Pixi `Texture` instance directly. Returning `undefined` hides the sprite.
- `tint` is a numeric Pixi tint color; `alpha` is applied to the inner sprite, not the outer container.
- The view exposes its inner `Sprite` as `view.visual`, so host transform animations can animate/scale around the sprite anchor; `viewVisual(view)` returns `visual ?? container`.

A sprite spec's `update` is fixed: the runtime creates a `Sprite` and on each update resolves all `ValueOr` fields, sets texture/anchor/scale/position/visibility/alpha/tint. If you need to change container-level properties (for example alpha on the container with `preserveAlpha`, or a tween binding targeting a custom object), use a factory.

### Textures and asset loading

Rigidity does not load entity art for you; a host typically preloads assets before mounting gameplay:

```ts
import { Assets } from "pixi.js";

await Assets.init({ manifest: { bundles: [...] } });
await Assets.loadBundle("level");
```

Then pass cached aliases (`"player"`) or `Texture` instances in sprite specs. The workbench and `play()` do not perform asset preloading themselves; load assets in the host before calling `play(rules, initialState, ...)` or entering the level scene. If an alias is missing, `ctx.texture` tries `Texture.from`, which may produce a placeholder/error depending on Pixi configuration; preloading avoids that.

## View factories and `EntityView`

```ts
interface EntityView<S> {
  container: Container;
  visual?: Container;
  preserveAlpha?: boolean;
  tween?: Record<string, ViewTween>;
  update?(entity: Entity, state: S, transition?: Transition<S>): void;
  destroy?(): void;
  managed?: boolean;
  zBias?: (entity: Entity, state: S) => number;
}
```

A factory receives `(ctx, entity)` once when the view is created:

```ts
const views: Record<string, EntityViewDefinition<MyState>> = {
  switch: {
    create(ctx, entity): EntityView<MyState> {
      const container = new Container();
      const base = new Graphics();
      const lamp = new Graphics();
      container.addChild(base, lamp);

      const cell = ctx.cellSize;
      base.roundRect(cell * 0.18, cell * 0.3, cell * 0.64, cell * 0.4, 8).fill(0x334155);
      lamp.circle(cell / 2, cell * 0.42, cell * 0.1).fill(0xffd76d);
      base.eventMode = "static";
      base.cursor = "pointer";

      return {
        container,
        visual: container,
        zBias: () => 1,
        update(next, state) {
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

- **`container`** is required. The runtime adds it to the entity layer, positions it, z-sorts it, and destroys it with `{ children: true }` when the view is removed or the runtime tears down.
- **`visual`** is optional; `viewVisual(view)` returns `visual ?? container`. It exists for host-driven transform animations (entrance/exit/win scaling) so scaling can happen around the visual body rather than around a wrapper whose anchor/origin differs. The runtime itself never transforms `visual` specially.
- **`preserveAlpha`** — by default the runtime writes `container.alpha = 1` on mount and on snap, and the default spawn/despawn animator writes container alpha too. Set `preserveAlpha: true` when the view owns `container.alpha` (for example it derives alpha from state, or a `tween` binding targets `container.alpha`). With `preserveAlpha: true`, mount and snap leave alpha to `update`; spawn/despawn fades and explicit tween bindings still write alpha during animation, and finalize's `update` restores it.
- **`tween`** — optional map from entity state property name to a `ViewTween` (`{ target, property, map? }`). The default animator uses it for automatic changed-property tweening and for explicit `transition.to` keys. Details below.
- **`update(entity, state, transition?)`** — called on mount (new views), during reconcile for every surviving view with the after-state and the active transition, and during finalize/snap with the after-state and `undefined`. It receives the entity from the relevant snapshot (on reconcile/finalize that's the after entity). Views should derive their canonical appearance from `(entity, state)` here. `transition` is available for cases where visual state depends on the transition (for example showing a trail while a step is animating).
- **`destroy`** — called right before the runtime destroys the container. Use it for resources not owned by the container (global listeners, references stored in `ViewContext.shared`, timers). Do not call `container.destroy()` yourself in normal removal; the runtime does it.
- **`managed`** — default `true`. When true, the runtime sets `container.position` from `entity.pos * cellSize` and `container.zIndex` from y-sort + `zBias`. Set `false` to control placement and ordering yourself; the runtime still adds `container` to the entity layer, but skips position and z-index writes. You can move or z-order the container in `update`.
- **`zBias(entity, state)`** — optional function returning the bias added to `pos.y * 1000` when managed. For sprite specs this is the `zBias` field; use the function form in factories if bias depends on state.

### `tween` bindings

A `ViewTween` describes one numeric property that can be tweened:

```ts
interface ViewTween {
  target: object; // object with a numeric property; e.g. Container, Sprite, Sprite.scale
  property: string; // property name on target
  map?: (value: number) => number; // state value -> visual value
}
```

Example bindings:

```ts
const view: EntityView<MyState> = {
  container,
  preserveAlpha: true,
  tween: {
    alpha: { target: container, property: "alpha" }, // state.alpha -> container.alpha
    glow: {
      target: container,
      property: "alpha",
      map: (v) => 0.4 + 0.6 * v,
    },
    rotation: { target: sprite, property: "rotation" },
    scaleX: { target: sprite.scale, property: "x", map: (v) => 0.8 + 0.2 * v },
    tint: { target: sprite, property: "tint" },
  },
  update(entity) {
    container.alpha = 0.4 + 0.6 * entity.glow;
    sprite.rotation = entity.rotation;
    sprite.scale.x = 0.8 + 0.2 * entity.scaleX;
    sprite.tint = entity.tint;
  },
};
```

Rules for bindings:

- Both the before and after entity values for the bound key must be numbers for the automatic pass to tween them. `typeof before[property] !== "number" || typeof after[property] !== "number"` is skipped (no coercion of booleans/strings/points).
- The target property must be numeric and writable. `target` can be any object with such a property, including nested objects such as `sprite.scale` (property `"x"`). This is how you bind scale/position components when the Pixi object itself exposes them as sub-objects.
- `map` applies to both endpoints (before and after) when tweening. For explicit `transition.to` keys, the start value comes from the before entity property (or `0` if absent) and the end is the value in `to`; `map` applies to both.
- The binding key matches the entity property name, not the target property name. The same entity property can have one binding per view.
- A binding does not automatically make `view.update` set the property; you must derive the visual property from the same mapping in `update` so finalize restores it (and so it looks right before/after animation). `preserveAlpha: true` is needed if you bind and manage `container.alpha`.
- Automatic changed-binding tweening happens for any delta naming the entity id; explicit `transition.to` keys also tween via bindings. See [chapter 5](./05-deltas.md) and [chapter 9](./09-animation.md).

A common pattern for a state-driven numeric property is to keep the mapping in one place:

```ts
const alphaFor = (value: number) => 0.4 + 0.6 * value;

const view = {
  container,
  preserveAlpha: true,
  tween: { glow: { target: container, property: "alpha", map: alphaFor } },
  update(entity) {
    container.alpha = alphaFor(entity.glow);
  },
};
```

## View lifecycle across transitions

The runtime reconciles views against the after-state for every transition (step, undo, or reset):

- **New entity** — `createEntityView(typeDefinition, ctx, entity, fallback)` is called; the view is added to the entity layer at the after position; `update(entity, after, transition)` is called. `container.alpha` is reset to `1` unless `preserveAlpha`.
- **Surviving entity** — the existing view is kept. If its `type` changed, the old view is destroyed and a new one is created. Otherwise `update(entity, after, transition)` is called with `keepPosition = true` (the container keeps its before position so deltas can animate movement), and its z-index is recomputed from the after position/state.
- **Removed entity** — its view stays in the layer and is marked for removal; it is not updated before animation. After animation, finalize destroys the view (calling `destroy` then destroying the container with children).

At finalize/snap, for every entity in the after-state, the runtime resets container alpha (unless preserved), places the container at the entity's cell (unless `managed: false`), updates z-index, and calls `view.update(entity, after, undefined)`. Removed views are destroyed first, before snapping survivors. Overlays and layers are then updated with `(after, undefined)`.

Because a new view is created at the after position, spawn animation doesn't move from an old position; the default animator fades its container alpha in. A view removed from the state is not updated with after-state props (it has no after entity); whatever its last visual state was remains during the despawn fade until finalize destroys it.

If a view switches `type` while keeping id, its old view's `destroy` runs and a fresh view is built from the new type definition with the same entity id. This matches the rule "identity is the id; type chooses presentation".

## Hiding entities versus deleting them

Rules may remove entities, but for games with a fixed cast (reusable boxes, pressure plates, doors) it's often simpler to keep every entity in state for the level and hide inactive ones in the view:

- sprite spec `visible: false` or `texture: undefined`;
- factory `update` setting `container.visible = false` or drawing nothing;
- alpha zero (with `preserveAlpha` and update/managed alpha);
- moving an entity off-screen? Avoid; view visibility is clearer.

Keeping entities stable preserves ids, avoids spawn/despawn view churn, and lets tween bindings track state changes on the same view. Use actual add/remove only when the entity truly exists conditionally (spawned projectiles, consumable collectibles) where creating/destroying views is desired.

## Pixi interactivity

A view factory can enable pointer events on its display objects:

```ts
const sprite = new Sprite(texture);
sprite.eventMode = "static";
sprite.cursor = "pointer";
sprite.on("pointertap", () => {
  // Host callback; do not mutate session.state directly from a view.
});
```

Remember to remove listeners or references in `destroy` if they outlive the container. Better still, keep shared tooltip/selection UI in a layer or host code coordinated through `ViewContext.shared` (see [chapter 8](./08-overlays-and-layers.md)), and never let a view mutate game state directly; state changes should go through host dispatch/runtime actions.

## Common view mistakes

- **Not restoring transforms in `update`.** If a custom handler tweens container scale/rotation/position and `update` doesn't reset it, finalize snap won't restore it. This is the most common cause of "animation leaves the sprite in the wrong place".
- **Binding alpha without `preserveAlpha`.** The runtime may reset container alpha to 1 on mount/snap before your update runs in ways that conflict; set `preserveAlpha: true` and assign alpha from state in `update`.
- **Using a Point property as a `ViewTween` target.** `ViewTween` writes a single numeric property. For a Pixi `Point` like `sprite.scale`, target `sprite.scale` with property `"x"` or `"y"`, not `sprite` with `"scale"`.
- **Assuming `update` only runs during animation.** It runs on mount, on every reconcile (with after-state), and on finalize; it must be idempotent and safe to call multiple times with the same state.
- **Forgetting view conversions with `undefined` textures.** A sprite spec returning `undefined` hides the sprite; if you later return a texture, `visible`/alpha/tint are reapplied. A factory must handle its own no-art state.
- **Expensive rebuilds in `update`.** Reconcile runs before every transition; redraw only what changed if your factory has heavy Graphics or many children. Caching shapes/textures in `ctx.shared` is possible but careful with lifetime.
- **Accessing destroyed views.** `runtime.viewOf(id)` returns live views; views pending removal stay in the map until finalize. Don't keep stale references across interactions without checking existence.
- **Letting views own game logic.** A view should render `(entity, state)` and optionally call host callbacks; rules and session own state transitions.

## Summary

- Views are game-supplied sprite specs or factories; the framework provides placeholders only for development.
- Sprite specs cover image entities with state-dependent fields; factories expose the full Pixi object model through `EntityView`.
- `update(entity, state, transition?)` must derive canonical visuals from state; finalize restores them after animation.
- `tween` bindings connect numeric entity properties to numeric visual properties and power default animator tweening.
- Respect `preserveAlpha`, `managed`, and z-bias when views own alpha, placement, or ordering.

Next, [chapter 8](./08-overlays-and-layers.md) covers board-wide decorations, overlays, layers, and the shared view context.
