# 7. Entity visuals and bindings

Entity visuals connect logical entities to Pixi display objects. Put a visual definition under an entity `type` in `Presentation.entityVisuals`. A definition is either a `SpriteVisualSpec` for one sprite or an `EntityVisualFactory` function for a custom display tree. The runtime creates an `EntityVisual` from the definition and mounts its `root` inside a host container it owns.

## Choose a visual definition

Use a sprite spec when its options describe the whole visual. Use a factory function when you need to create multiple Pixi objects, draw custom geometry, or attach pointer listeners. The factory returns an `EntityVisual` describing the objects it created and optional layout, animation, and cleanup behavior.

```ts
import type { Entity, GameState } from "@atzlt/rigidity/core";
import type { EntityVisuals } from "@atzlt/rigidity/pixi";

interface BoxEntity extends Entity {
  type: "box";
  opacity: number;
  locked: boolean;
}
interface PlayerEntity extends Entity {
  type: "player";
}
interface DoorEntity extends Entity {
  type: "door";
  open: boolean;
}
interface SwitchEntity extends Entity {
  type: "switch";
  glow: number;
}
interface MyState extends GameState {
  map: boolean[][];
  entities: (PlayerEntity | BoxEntity | DoorEntity | SwitchEntity)[];
  showsDoors: boolean;
}
type MyAction = "left" | "right";
```

`EntityVisuals<S, A>` has one optional entry for each entity `type`. Declare `entities` as a union of entity interfaces with literal `type` fields. For example, the `box` entry receives a `BoxEntity`, and the `player` entry receives a `PlayerEntity`.

For custom Pixi drawings, put a factory function under the matching entity type. The function receives `ctx`, the runtime's visual context, and `entity`, the entity being drawn. It returns an `EntityVisual` whose `root` contains the drawing. Put geometry that depends on cell size in `layout(projection)`. The runtime calls the factory when it mounts an entity or replaces its visual after a type change.

## Implement an entity visual

The [`EntityVisualFactory<S, A, E>`](/reference/pixi/visual/EntityVisualFactory) type describes a function that receives the visual context and an entity, then returns an [`EntityVisual<S, A, E>`](/reference/pixi/visual/EntityVisual). Use a factory when a sprite spec cannot describe the objects you need. The runtime calls it when the entity is mounted or changes type.

For example, annotate a factory when you want to name its entity subtype explicitly:

```ts
import { Container, Graphics } from "pixi.js";
import type { Entity, GameState } from "@atzlt/rigidity/core";
import type { EntityVisualFactory, EntityVisuals } from "@atzlt/rigidity/pixi";

interface BoxEntity extends Entity {
  type: "box";
}
interface MyState extends GameState {
  map: boolean[][];
  entities: BoxEntity[];
}
type MyAction = "left" | "right";

const makeBox: EntityVisualFactory<MyState, MyAction, BoxEntity> = (ctx, box) => {
  const root = new Container();
  const shape = new Graphics();
  root.addChild(shape);
  return {
    root,
    layout() {
      const { cellWidth, cellHeight } = ctx.projection;
      shape
        .clear()
        .roundRect(4, 4, cellWidth - 8, cellHeight - 8, 6)
        .fill(0xc58a4a);
    },
  };
};

const entityVisuals: EntityVisuals<MyState, MyAction> = { box: makeBox };
```

The returned `EntityVisual` requires a `root` container. Add optional members when the visual needs them:

- **`root`** is the container holding the visual's Pixi objects. The runtime places it in an entity host and destroys it when the entity is removed or the runtime closes.
- **`content`** optionally names the object that custom motions should scale or rotate. `visualContent(visual)` returns `content`, or `root` if it is absent. Runtime movement and fades affect the separate host container.
- **`layout(projection)`** draws pixel geometry using the current projection. The runtime calls it when the visual is created and when the viewport or map dimensions change.
- **`update(entity, state, transition?)`** lets custom code refresh appearance that depends on the entity or game state, such as texture or visibility. A registered motion can call it after a state change. For animated numeric changes, use `tween` instead.
- **`order(entity, state)`** returns a number used to order visuals in the same projected row. Lower values draw first; the default is `0`. The runtime sorts by screen row first, then this value, then state order, then `id`.
- **`tween`** maps a numeric entity property to a numeric display-object property for the default animator to animate.
- **`destroy()`** releases listeners or shared resources before the runtime destroys the host and `root`. Do not destroy `root` here; the runtime owns it.

The runtime owns the host container. It positions and sorts the host and fades it on spawn or despawn. The visual owns the Pixi objects inside `root`. A `tween` binding lets the default animator change one numeric property on those objects when the matching entity property changes.

## Configure a single sprite

A sprite spec describes one `Sprite` visual; the runtime creates a `Container` root with one `Sprite` child and exposes the sprite as `content`.

The public `SpriteVisualSpec<S, E>` type describes this configuration. Write the object directly under an `entityVisuals` key; the runtime reads it to create the sprite. Its required `texture` is a Pixi `Texture`, an asset alias, a URL, or a callback that returns one. The remaining options configure the sprite's size and appearance.

The [`SpriteVisualSpec<S, E>` reference](/reference/pixi/visual/SpriteVisualSpec) lists every option. In that type, `S` is the game state and `E` is the entity kind for the selected visual key.

Each sprite option accepts a literal or a callback `(entity, state) => value`. The callback receives the entity and current state. Use it when appearance depends on either; otherwise provide a literal.

```ts
import type { EntityVisuals } from "@atzlt/rigidity/pixi";

const entityVisuals: EntityVisuals<MyState, MyAction> = {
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
    visible: (_entity, state) => state.showsDoors,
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

Rigidity evaluates callbacks when it creates the sprite and when `visual.update(entity, state)` is called. State changes alone do not reevaluate them. If a rule returns an `update` delta for a discrete appearance change, this motion reapplies the sprite options using the after-state:

```ts
import { createDefaultAnimator } from "@atzlt/rigidity/pixi";

const animator = createDefaultAnimator<MyState, MyAction>();

animator.register("update", (delta, ctx) => {
  if (typeof delta.id !== "number") return;
  const entity = ctx.afterEntity(delta.id);
  const handle = ctx.entity(delta.id);
  if (!entity || !handle) return;
  handle.visual.update?.(entity, ctx.transition.after, ctx.transition);
});
```

Use a `tween` binding for numeric properties that should animate. The `door` and `box` entries receive their matching entity types, so their callbacks can read `open` and `locked` directly.

Rigidity sizes the sprite from the active projection. `size` scales its width relative to the cell width, and its texture's aspect ratio determines its height. `anchor` selects the point on the sprite placed within the cell; `offset` moves that point by fractions of the cell size.

- `size` is a fraction of the projected cell width, not a fixed pixel size; sprite height follows the texture's aspect ratio.
- `anchor` decides which point of the texture sits at the sprite position: `[0.5, 0.5]` centers it; `[0, 0]` places the texture top-left; `[0.5, 1]` places its bottom-center against the cell's bottom edge.
- `offset` is added in cell fractions. Positive `x` moves right and positive `y` moves down.
- `texture` strings are resolved by `VisualContext.texture`: first by checking Pixi's `Assets` cache for aliases, then falling back to `Texture.from(ref)`. A `Texture` instance can be passed directly. Returning `undefined` hides the sprite.

## Use visual context

The factory's first argument is `VisualContext<S>`, a set of values and services for the mounted runtime. `projection` gives the current cell size. `texture(ref)` resolves a Pixi texture from a texture object or string reference. `shared` is a per-runtime `Map` that lets visuals, layers, and the animator share an object. Use a unique `Symbol` as its key and delete entries your visual owns in `destroy`. Keep game state in the session, not in this map. See the [`VisualContext` reference](/reference/pixi/visual/VisualContext) for all its members.

```ts
import { Container, Graphics } from "pixi.js";
import type { EntityVisuals } from "@atzlt/rigidity/pixi";

const entityVisuals: EntityVisuals<MyState, MyAction> = {
  switch: (ctx, entity) => {
    const root = new Container();
    const base = new Graphics();
    const lamp = new Graphics();
    root.addChild(base, lamp);

    const glow = entity.glow;
    lamp.alpha = 0.2 + 0.8 * glow;

    return {
      root,
      content: root,
      order: () => 1,
      tween: {
        glow: { target: lamp, property: "alpha", map: (v) => 0.2 + 0.8 * v },
      },
      layout() {
        const { cellWidth: w, cellHeight: h } = ctx.projection;
        base.clear();
        base.roundRect(w * 0.18, h * 0.3, w * 0.64, h * 0.4, 8).fill(0x334155);
        lamp.clear();
        lamp.circle(w / 2, h * 0.42, w * 0.1).fill(0xffd76d);
      },
      destroy() {
        // Remove listeners or external resources here if any.
      },
    };
  },
};
```

The factory sets the lamp's starting alpha from `glow`. The binding uses the same conversion for later animations. `layout` draws using the current cell size. The runtime positions the host; put visual objects inside `root` rather than moving `root` itself.

### Textures and assets

Rigidity does not load image files before use. The host can preload a texture before mounting gameplay:

```ts
import { Assets } from "pixi.js";

await Assets.load({
  alias: "player",
  src: "/assets/player.png",
});
```

Pass the cached alias `"player"` or the returned `Texture` into a sprite spec. `VisualContext.texture` first checks Pixi's asset cache, then treats an unknown string as a texture source. Preloading ensures the image is ready when the visual mounts.

## The runtime host and entity handles

Each entity visual lives inside a runtime-owned host container. The host supplies the entity's screen position and draw order; `root` contains the visual's Pixi objects:

```text
EntityLayer.root
└── entity host       ← runtime-owned: screen position, row order, spawn/despawn alpha
    └── EntityVisual.root
```

[`EntityHandle<S, A>`](/reference/pixi/visual/EntityHandle) contains an entity's runtime-owned host and its visual.

`runtime.entity(id)` and animator contexts return the handle for an entity. A removed entity's handle remains available during its despawn animation, then is destroyed during cleanup. The runtime positions hosts when entities mount or the projection changes, and orders them by screen row and `order`.

Animator motions can move or fade a host during a transition. The visual owns the objects beneath `root`. Declare numeric properties in `tween` for the default animator; custom motions must leave their animated properties at the values expected by the next transition.

To change the visual's position inside its cell, position its children inside `root`; the runtime host remains at the entity's projected cell position.

## `tween` bindings

[`VisualPropertyBinding`](/reference/pixi/visual/VisualPropertyBinding) tells the default animator which numeric property on a Pixi object follows an entity property. Its optional `map` function converts each entity value before it is written to the object.

Declare bindings on the visual. Set the display property to the initial entity value in the factory, using the same mapping. The animator then controls that property during bound animations.

```ts
import type { Entity, GameState } from "@atzlt/rigidity/core";
import type { EntityVisualFactory } from "@atzlt/rigidity/pixi";
import { Container } from "pixi.js";

interface GlowEntity extends Entity {
  type: "glow";
  glow: number;
}
interface GlowState extends GameState {
  map: boolean[][];
  entities: GlowEntity[];
}
type GlowAction = "left" | "right";

const makeGlow: EntityVisualFactory<GlowState, GlowAction, GlowEntity> = (_ctx, initialEntity) => {
  const root = new Container();

  const alphaFor = (value: number) => 0.4 + 0.6 * value;

  // Initialize the bound display property from the starting entity.
  root.alpha = alphaFor(initialEntity.glow);

  return {
    root,
    tween: {
      glow: { target: root, property: "alpha", map: alphaFor },
    },
  };
};
```

The rules for bindings are:

- The binding key matches the entity property name, not the target property name.
- Both before and after entity values must be numbers for automatic tweening to apply. Booleans, strings, and points are skipped.
- The target property must be numeric and writable. `target` may be a nested object such as `sprite.scale` with property `"x"`; target `"x"` or `"y"` there, not a `Point` property.
- `map` converts both endpoint values. For an explicit numeric target in a `transition` delta, the starting value comes from the entity before the transition, or `0` if that property was absent.
- The default animator checks bindings when it processes any delta with the entity's `id`. It animates changed numeric properties from the before state to the after state. Numeric targets listed in `transition.to` use the same bindings.
- Within one transition each `(id, property)` pair is tweened at most once, with explicit delta targets claiming the pair before the automatic changed-binding pass.

## Visual lifecycle across transitions

For each accepted step, undo, or reset, the runtime compares the state before and after and updates entity hosts:

- **New entity** — the runtime creates its visual from the state's type definition with the after-state entity, mounts it inside a host at the after-state cell, assigns it to the entity layer whose `include` predicate matches, and calls `layout(projection)`. If no entity layer matches the entity, no host or visual is mounted. If the type has no definition, the runtime creates an empty visual that draws nothing.
- **Surviving entity** — the runtime keeps the existing visual and host. If its entity `type` changed or its matching entity layer changed, the runtime destroys the old host and visual and creates new ones from the new definition. Otherwise it updates the host's ordering data from the after state without touching its placement.
- **Removed entity** — the visual stays alive in its host and is marked pending removal. Cleanup after the animation destroys it.

The animator owns changes to surviving visuals and hosts during a transition. It must apply the after-state position and appearance through deltas, bindings, or registered motions. A custom layer receives the after-state and transition before animation, then the after-state again when animation finishes. The runtime destroys removed hosts during cleanup.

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
import { Sprite } from "pixi.js";

const sprite = new Sprite();
sprite.eventMode = "static";
sprite.cursor = "pointer";
sprite.on("pointertap", () => {
  // Call a host-supplied action callback here.
});
```

Inside a visual factory, register the handler on a display object the visual owns, and remove it in `destroy` if it captures external resources. Do not mutate session state from the handler; call a callback supplied by the host, which can dispatch an action through the runtime. Coordinate shared tooltip or selection UI through `VisualContext.shared` with a layer.

## Things to watch for

- **Using a Point property as a binding target.** A binding writes a single numeric property. Target `sprite.scale` with property `"x"` or `"y"`, not `sprite` with `"scale"`.
- **Using `update` for an animated value.** `update` applies an appearance refresh immediately. Use a tween binding for a numeric property or a registered motion for custom timing and interpolation.
- **Forgetting projection changes.** If a custom visual draws at fixed pixel sizes, implement `layout` and read `ctx.projection` helpers instead.
- **Accessing destroyed visuals.** `runtime.entity(id)` returns the live handle including pending removals until cleanup. Do not keep stale references without checking existence.
- **Letting visuals own game logic.** A visual renders `(entity, state)` and may call host callbacks; rules and session own state.
