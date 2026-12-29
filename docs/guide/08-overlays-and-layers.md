# 8. Layers and shared context

Some visuals do not belong to one entity: floor and grid drawing, darkness masks, reachable-cell hints, traces, tooltips, or background patterns. Rigidity models all of these as **layers**. Array order is the paint order, and custom layers follow the same lifecycle as built-in ones, so there is no separate overlay concept and no global z-index band table.

## Layer definitions and the `Layer` contract

`Presentation.layers` is a bottom-to-top array of layer definitions. A layer is one Pixi container and its drawing behavior. The runtime draws each container in array order: earlier layers appear behind later layers.

```ts
type LayerDefinition<S extends GameState, A> =
  CustomLayerDefinition<S, A> | EntityLayerDefinition<S>;
```

A custom layer definition creates the live layer when the runtime mounts. An entity layer definition instead tells the runtime which entities to draw there. The custom definition has this shape:

```ts
interface CustomLayerDefinition<S extends GameState, A> {
  create(ctx: VisualContext<S>): Layer<S, A>;
}
```

`create` runs once each time a runtime mounts. It creates the layer's Pixi objects and returns the live layer. Draw projection-sized geometry in `layout`, which the runtime calls after creating all layers and whenever the viewport or map dimensions change. `boardLayer` returns a custom definition; `entityLayer` returns an entity-layer definition.

The object returned by `create` implements `Layer<S, A>`:

```ts
interface Layer<S extends GameState, A> {
  readonly root: Container;
  layout?(projection: Projection): void;
  update?(state: S, transition?: Transition<S, A>): void;
  destroy?(): void;
}
```

Each member has a distinct responsibility:

- **`root`** is the Pixi `Container` holding the layer's drawings. The runtime adds it to the scene in the layer's array position. Draw in stage pixels; use `cellRect(ctx.projection, x, y)` for a cell's pixel bounds.
- **`layout(projection)`** draws geometry based on cell size or screen position. The runtime calls it on mount and when the viewport or map dimensions change. It does not run for ordinary state changes.
- **`update(state, transition?)`** redraws when game state changes. The runtime calls it on mount, during transition reconciliation, and after animation cleanup. The optional transition tells the layer which change is being presented; omit it when the drawing only depends on the latest state.
- **`destroy()`** runs before the runtime destroys `root`. It releases non-container resources and shared-context entries it owns. Do not destroy `root` yourself.

`create` allocates, `layout` owns geometry for the current projection, `update` owns state-change repainting, and the runtime owns when each runs and when the root is destroyed.

## The layer stack

A presentation can place any mix of custom and entity layers in one array:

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

Array order is paint order. The first root is drawn at the back and the last is drawn on top. Omitting `layers` from a presentation uses `[boardLayer(), entityLayer()]`; passing `layers: []` paints no layers at all.

There is no theme object shared by layers. Each layer owns its colors, fonts, and drawing code.

## Built-in board layer

`boardLayer(options?)` returns a `CustomLayerDefinition` whose live layer fills walkable cells and draws grid lines from `state.map` using the current projection. Its style options live on the definition; passing no options uses readable defaults. Options include `fill`, `gridColor`, `gridAlpha`, and `gridWidth`.

The board layer reads `state.map` and `ctx.projection` in both `layout` and `update`, so it follows board extent, state changes, and viewport changes. To use a different floor style or no board at all, replace or omit it:

```ts
layers: [
  customFloorLayer(), // or omit the board entry entirely
  entityLayer(),
];
```

## Entity layers and multiple entity layers

`entityLayer(options?)` returns an `EntityLayerDefinition<S>` rather than a custom definition:

```ts
interface EntityLayerDefinition<S extends GameState> {
  readonly kind: "entity-layer";
  readonly include: (entity: Entity, state: S) => boolean;
}

interface EntityLayerOptions<S extends GameState> {
  include?: (entity: Entity, state: S) => boolean;
}
```

The runtime recognizes entity layers and owns their contents. Each occurrence of `entityLayer()` is an independent layer with its own container whose children are runtime-managed entity hosts. For each host inside that layer, the runtime:

- creates, updates ordering for, and destroys visuals for entities matching `include` (default: all entities);
- positions hosts from the projection and sorts them by projected row, then `visual.order`, then state order, then `id`;
- runs `visual.layout(projection)` when the projection changes;
- keeps a removed host alive until cleanup, then destroys it.

The `include` predicate selects membership; each entity may match **at most one** entity layer. If two predicates match the same entity, mounting fails with an explicit error rather than drawing duplicate visuals. Entities matching no entity layer have no visual at all. The animator's entity lookup is global across all entity layers, so movement and custom motions work for every displayed entity regardless of which layer owns its host.

Multiple entity layers are allowed, and an ordinary custom layer can sit between them:

```ts
layers: [
  boardLayer(),
  entityLayer({ include: (entity) => entity.type === "marker" }),
  shadeLayer(),
  entityLayer({ include: (entity) => entity.type !== "marker" }),
  tooltipLayer(),
];
```

Filters should generally depend on stable entity properties. If an entity moves between entity layers between states, the runtime destroys its old host and visual and creates a new one in the target layer.

## Custom layer example

A full-cell shading layer uses `create` to make its Pixi objects. Its `layout` and `update` methods draw the cells that should be shaded:

```ts
import { Container, Graphics } from "pixi.js";
import { cellRect, type CustomLayerDefinition, type Layer } from "@atzlt/rigidity/pixi";

const shadeLayer: CustomLayerDefinition<MyState, MyAction> = {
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
      update(state) {
        draw(state);
      },
    };
  },
};
```

`create` allocates the root container and its graphics. `layout` draws using the current projection. `update` redraws after state changes. Place the layer after `entityLayer()` to cover entities, or before it to draw behind them. The same structure works for backgrounds, traces, reachability hints, and tooltips.

## Shared context

Visuals, layers, and animators can use `shared`, a per-runtime `Map<unknown, unknown>`, to pass objects between components:

- tooltip and trace handles shared between an entity visual and custom layers;
- cached textures or graphics keyed by a symbol;
- small helper objects scoped to one mounted runtime.

The map is created fresh for each runtime mount, so separate levels and applications do not leak shared handles. A component that stores an entry owns it and should delete it in `destroy` when necessary. Do not store game state in `shared`; state belongs in the session.

## Things to watch for

- **Drawing in `create` instead of `layout`.** `create` only allocates persistent objects and returns the layer. `layout` paints pixel geometry from the projection and live state; geometry drawn in `create` will not be redrawn when the projection changes.
- **Treating `Layer` and `CustomLayerDefinition` as the same type.** `CustomLayerDefinition` has `create`; `Layer` has `root`, `layout`, `update`, and `destroy`. The runtime calls `create`, owns `root`, and destroys it.
- **Using fixed board pixel coordinates.** Always derive cell positions from `cellRect(ctx.projection, x, y)`; layers paint in stage pixels and must respond to `layout`.
- **Assuming one entity layer.** Multiple entity layers are ordinary stack entries; use `include` predicates as a partition.
- **Drawing a shadow or overlay through a special API.** Use a custom layer and place it in the stack where it belongs.
- **Mutating state from a layer.** Layers read state and transitions; they do not change game state.
- **Forgetting `layout`.** A layer that draws from cached projection geometry will look stale after resize or cell-size changes unless it redraws in `layout`.
