# 8. Layers and shared context

Some visuals do not belong to one entity: floor and grid drawing, darkness masks, reachable-cell hints, traces, tooltips, or background patterns. Rigidity models all of these as **layers**. Array order is the paint order, and custom layers are ordinary objects with the same lifecycle, so there is no separate overlay concept and no global z-index band table.

## The layer stack

`Presentation.layers` is an ordered, bottom-to-top list of layer definitions:

```ts
layers: [
  backgroundLayer(),
  boardLayer({ fill: 0x1c2940, gridColor: 0x8a9bb0, gridAlpha: 0.2 }),
  traceLayer(),
  entityLayer(),
  shadeLayer(),
  tooltipLayer(),
];
```

- Array order is paint order. The first root is drawn at the back; the last is drawn on top.
- A custom layer is `{ create(ctx): Layer }`; the runtime calls `create` once on mount, adds `layer.root` in stack order, then calls `layout` once after all layers are created to paint it, and destroys it on teardown.
- `boardLayer(options?)` is a built-in custom layer that fills walkable cells and draws grid lines from `state.map` using the current projection. Its style options live on the layer; passing no options uses readable defaults.
- `entityLayer(options?)` is the runtime-backed built-in layer that displays a selected subset of entity visuals. See below.
- Omitting `layers` from a presentation uses `[boardLayer(), entityLayer()]`. Passing `layers: []` paints no layers at all.

## The `Layer` contract

```ts
interface Layer<S extends GameState, A> {
  readonly root: Container;
  update?(state: S, transition?: Transition<S, A>): void;
  layout?(projection: Projection): void;
  destroy?(): void;
}
```

The runtime calls:

- `create(ctx)` once on mount. Allocate persistent containers and graphics here, and publish any shared handles; do not draw pixel geometry yet.
- `layout(projection)` once on mount after all layers have been created, and again whenever the viewport or grid extent changes. Draw pixel geometry at logical cell positions here using `ctx.projection` and the live `ctx.state`.
- `update(state, transition)` only for layers that must repaint when state changes within the same mounted runtime. It is called on mount after `layout` with `(state, undefined)`, during reconcile with `(afterState, transition)`, and during finalize with `(afterState, undefined)`. Transition-aware drawing can differ while an animation is running versus after it settles. A layer whose appearance only changes with the projection, or whose state changes are handled by the animator and a fresh runtime mount, can omit it.
- `destroy()` before the runtime destroys `layer.root`. Release non-container resources and shared-context entries here; do not destroy `root` yourself.

`root` is added directly to the runtime's stage root in screen coordinates. Layers must not assume a board-local coordinate system; use `cellRect(ctx.projection, x, y)` for all cell placement.

## Built-in board layer

`boardLayer(options?)` is an ordinary `Layer` implementation. Options include `fill`, `gridColor`, `gridAlpha`, and `gridWidth`. It reads `state.map` and `ctx.projection` in both `update` and `layout`, so it follows board extent, state changes, and viewport changes.

If a game wants a different board style or no board, replace or omit it:

```ts
layers: [
  customFloorLayer(), // or []
  entityLayer(),
];
```

There is no theme object shared by layers. Each layer owns its own colors, fonts, and drawing code.

## Entity layers and multiple entity layers

`entityLayer(options?)` creates a built-in layer that mounts entity visuals:

```ts
interface EntityLayerOptions<S> {
  include?: (entity: Entity, state: S) => boolean;
}
```

Each entity layer instance:

- owns a `Container` whose children are runtime-managed entity hosts;
- creates, updates, and destroys visuals for entities matching `include` (default: all entities);
- positions hosts from the projection and sorts them by projected row, then `visual.order`, then state order, then id;
- runs `visual.layout(projection)` when the projection changes;
- keeps a removed host until animation finalizes, then destroys it.

Multiple entity layers are allowed. They are separate entries in the layer stack, so an ordinary custom layer can sit between them:

```ts
layers: [
  boardLayer(),
  entityLayer({ include: (entity) => entity.type === "marker" }),
  shadeLayer(),
  entityLayer({ include: (entity) => entity.type !== "marker" }),
  tooltipLayer(),
];
```

Rules for membership:

- Each entity may match **at most one** entity layer. If two predicates match the same entity, mounting fails with an explicit error rather than drawing duplicate visuals.
- Entities matching no entity layer have no visual.
- The animator's entity lookup is global across all entity layers, so movement and custom motions work for every entity regardless of which entity layer displays it.
- Filters should generally depend on stable entity properties. If an entity moves between entity layers between states, its old visual is destroyed and a new one is created in the target layer.

## Custom layer example

A full-cell shading layer driven by state is just a custom layer:

```ts
function shadeLayer(): LayerDefinition<MyState, MyAction> {
  return {
    create(ctx): Layer<MyState, MyAction> {
      const root = new Container();
      const graphics = new Graphics();
      root.addChild(graphics);

      const draw = (state: MyState) => {
        graphics.clear();
        let drew = false;
        for (let y = 0; y < state.dark.length; y++) {
          for (let x = 0; x < state.dark[y].length; x++) {
            if (!state.dark[y][x]) continue;
            const rect = cellRect(ctx.projection, x, y);
            graphics.rect(rect.x, rect.y, rect.width, rect.height);
            drew = true;
          }
        }
        if (drew) graphics.fill({ color: 0x000000, alpha: 0.5 });
      };

      return {
        root,
        layout() {
          draw(ctx.state);
        },
      };
    },
  };
}
```

`create` allocates the root and graphics, and `layout` owns every drawing pass: the runtime calls it once on mount and again when the projection changes, using the live `ctx.state` and `ctx.projection`. This layer omits `update` because the darkness pattern is fixed for the lifetime of one runtime. A layer whose shading changes after accepted moves or reset could add `update(state)` to redraw from each after-state. Place the layer after `entityLayer()` if it should cover entities, or before if it should sit behind them. The same pattern implements backgrounds, traces, reachability hints, and tooltips.

## Shared context

All visuals, layers, and animators receive the runtime's `VisualContext.shared` (or `AnimatorContext.shared`), a per-runtime `Map<unknown, unknown>`. Use it to coordinate resources without module-level globals:

- tooltip and trace handles shared between a shadow visual and custom layers;
- cached textures or graphics keyed by a symbol;
- small helper objects scoped to one mounted runtime.

The map is reset when a new runtime mounts, so separate levels and applications do not leak shared handles. Cleanup in `destroy` should remove entries it owns when necessary. Do not store game state in `shared`; state belongs in the session.

## Common mistakes

- **Drawing in `create` instead of `layout`.** `create` should allocate persistent objects; `layout` paints pixel geometry from the projection and live state. A layer that draws in `create` will not be redrawn when the projection changes.
- **Using fixed board pixel coordinates.** Always derive cell positions from `cellRect(ctx.projection, x, y)`; a layer is in screen pixels and must respond to `layout`.
- **Assuming one entity layer.** Multiple entity layers are ordinary stack entries; use `include` predicates as a partition.
- **Drawing a shadow or overlay through a special API.** Use a custom layer and place it in the stack where it belongs.
- **Mutating state from a layer.** Layers read state and transitions; they do not change game state.
- **Forgetting `layout`.** A layer that draws from cached projection geometry will look stale after resize or cell-size changes unless it redraws in `layout`.
