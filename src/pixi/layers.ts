import { Container, Graphics } from "pixi.js";
import type { ColorSource } from "pixi.js";
import type { Entity, GameState, Transition } from "../core";
import { gridHeight, gridWidth } from "../core";
import { cellRect, type Projection } from "./projection";
import type { VisualContext } from "./visual";

/**
 * Live custom layer instance created by a `LayerDefinition`. Its `root` is
 * added directly to the runtime's stage in layer-stack order; the runtime owns
 * placement of the root and destroys it on teardown.
 *
 * Layering is paint order, not a coordinate system: layers draw directly in
 * stage pixels and must derive every cell rectangle from `ctx.projection`
 * (usually through `cellRect`). On mount the runtime calls `create(ctx)` once
 * for each definition, adds the returned roots in stack order, then calls
 * `layout(projection)` on custom layers after all layers exist. `layout` also
 * runs whenever the viewport or map dimensions change, and is the place to
 * draw projection-dependent geometry. `update(state, transition)` is optional
 * and is called on mount after `layout`, during reconcile with the after-state
 * and transition, and during finalize with `(afterState, undefined)` for
 * layers that repaint when state changes within the same mounted runtime.
 * Omit `update` when the layer only depends on the projection or when a fresh
 * runtime mount handles the new state. `destroy` runs before the runtime
 * destroys `root`; release shared-context entries and other non-container
 * resources there, but do not destroy `root` yourself.
 *
 * @example
 * import { Container, Graphics } from "pixi.js";
 * import { cellRect, type CustomLayerDefinition } from "rigidity/pixi";
 *
 * const shadeLayer: CustomLayerDefinition<MyState, MyAction> = {
 *   create(ctx) {
 *     const root = new Container();
 *     const graphics = new Graphics();
 *     root.addChild(graphics);
 *
 *     const draw = (state: MyState) => {
 *       graphics.clear();
 *       let drew = false;
 *       for (let y = 0; y < state.dark.length; y++) {
 *         for (let x = 0; x < state.dark[y].length; x++) {
 *           if (!state.dark[y][x]) continue;
 *           const rect = cellRect(ctx.projection, x, y);
 *           graphics.rect(rect.x, rect.y, rect.width, rect.height);
 *           drew = true;
 *         }
 *       }
 *       if (drew) graphics.fill({ color: 0x000000, alpha: 0.5 });
 *     };
 *
 *     return {
 *       root,
 *       layout() { draw(ctx.state); },
 *       update(state) { draw(state); },
 *     };
 *   },
 * };
 */
export interface Layer<S extends GameState, A> {
  /** Pixi subtree painted directly in stage pixels, in layer-stack order. */
  readonly root: Container;
  /**
   * Optional state-change hook. Called on mount after `layout` with
   * `(state, undefined)`, during reconcile with `(afterState, transition)`, and
   * after animation finalizes with `(afterState, undefined)`. Omit it when the
   * layer depends only on the projection or its state changes are handled by a
   * fresh runtime mount.
   */
  update?(state: S, transition?: Transition<S, A>): void;
  /**
   * Called once on mount after all layers are created, and again whenever the
   * viewport or grid extent changes. Draw pixel geometry here using
   * `ctx.projection` and the live `ctx.state`; allocate persistent objects in
   * the layer's `create`.
   */
  layout?(projection: Projection): void;
  /** Called before the runtime destroys `root`. Release non-container resources and shared-context entries here; do not destroy `root`. */
  destroy?(): void;
}

/**
 * Factory for one custom entry in the ordered layer stack. `create` runs once
 * per runtime mount with the live `VisualContext`; allocate persistent objects
 * there and return a `Layer` whose `layout` draws pixel geometry. The runtime
 * adds `layer.root` in stack order and calls `destroy` on teardown.
 */
export interface CustomLayerDefinition<S extends GameState, A> {
  /** Creates the layer for one mounted runtime. Runs once per mount; do not draw projection geometry yet. */
  create(ctx: VisualContext<S>): Layer<S, A>;
}

/** Options for the built-in entity layer. */
export interface EntityLayerOptions<S extends GameState> {
  /** Selects the entities displayed by this layer. Defaults to all entities. Each entity may match at most one entity layer. */
  include?: (entity: Entity, state: S) => boolean;
}

/**
 * Built-in definition that mounts entity visuals matching `include`. Each
 * occurrence is an independent stack layer with its own container; entities
 * are matched by `id` and each entity may belong to at most one entity layer.
 * Entities matching no entity layer have no visual, and an entity matching
 * more than one entity layer throws during mount. Entity hosts inside a layer
 * are ordered by projected row, then `visual.order`, then state order, then id.
 * The animator's entity lookup is global across all entity layers, so motions
 * still work for entities displayed by any entity layer.
 */
export interface EntityLayerDefinition<S extends GameState> {
  /** Discriminator used by the runtime to recognize entity layers. */
  readonly kind: "entity-layer";
  /** Predicate selecting which entities this layer displays. Defaults to all entities when created with `entityLayer()`. */
  readonly include: (entity: Entity, state: S) => boolean;
}

/** One entry in `Presentation.layers`: either a custom layer factory or a built-in entity layer definition. */
export type LayerDefinition<S extends GameState, A> =
  CustomLayerDefinition<S, A> | EntityLayerDefinition<S>;

/** Options for the built-in board layer. */
export interface BoardLayerOptions {
  /** Fill color for walkable cells. Defaults to `0x1c2940`. */
  fill?: ColorSource;
  /** Grid stroke color. Defaults to `0x8a9bb0`. */
  gridColor?: ColorSource;
  /** Grid stroke opacity; `0` disables grid lines. Defaults to `0.2`. */
  gridAlpha?: number;
  /** Grid stroke width in pixels. Defaults to `1`. */
  gridWidth?: number;
}

const DEFAULT_BOARD_FILL = 0x1c2940;
const DEFAULT_GRID_COLOR = 0x8a9bb0;
const DEFAULT_GRID_ALPHA = 0.2;
const DEFAULT_GRID_WIDTH = 1;

function cellBoundaries(
  projection: Projection,
  columns: number,
  rows: number,
): {
  xs: number[];
  ys: number[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  const xs = new Set<number>();
  const ys = new Set<number>();
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const rect = cellRect(projection, x, y);
      xs.add(rect.x);
      xs.add(rect.x + rect.width);
      ys.add(rect.y);
      ys.add(rect.y + rect.height);
      minX = Math.min(minX, rect.x);
      maxX = Math.max(maxX, rect.x + rect.width);
      minY = Math.min(minY, rect.y);
      maxY = Math.max(maxY, rect.y + rect.height);
    }
  }

  return { xs: [...xs], ys: [...ys], minX, maxX, minY, maxY };
}

/**
 * Built-in board layer. Fills walkable cells from `state.map` and strokes
 * grid lines along unique cell boundaries using the active projection. Style
 * options belong to the layer; it redraws from live state in both `update` and
 * `layout`, so map and projection changes are reflected.
 *
 * @example
 * layers: [
 *   boardLayer({ fill: 0x1c2940, gridColor: 0x8a9bb0, gridAlpha: 0.2 }),
 *   entityLayer(),
 * ]
 */
export function boardLayer<S extends GameState, A>(
  options: BoardLayerOptions = {},
): CustomLayerDefinition<S, A> {
  const fill = options.fill ?? DEFAULT_BOARD_FILL;
  const gridColor = options.gridColor ?? DEFAULT_GRID_COLOR;
  const gridAlpha = options.gridAlpha ?? DEFAULT_GRID_ALPHA;
  const strokeWidth = options.gridWidth ?? DEFAULT_GRID_WIDTH;

  return {
    create(ctx): Layer<S, A> {
      const root = new Container();
      const floor = new Graphics();
      const grid = new Graphics();
      root.addChild(floor, grid);

      const draw = (state: S) => {
        floor.clear();
        grid.clear();

        const map = state.map;
        let hasFloor = false;
        for (let y = 0; y < map.length; y++) {
          const row = map[y];
          for (let x = 0; x < row.length; x++) {
            if (!row[x]) continue;
            const rect = cellRect(ctx.projection, x, y);
            floor.rect(rect.x, rect.y, rect.width, rect.height);
            hasFloor = true;
          }
        }
        if (hasFloor) floor.fill({ color: fill });

        const columns = gridWidth(map);
        const rows = gridHeight(map);
        if (columns <= 0 || rows <= 0 || gridAlpha <= 0) return;

        const bounds = cellBoundaries(ctx.projection, columns, rows);
        for (const x of bounds.xs) {
          grid.moveTo(x, bounds.minY).lineTo(x, bounds.maxY);
        }
        for (const y of bounds.ys) {
          grid.moveTo(bounds.minX, y).lineTo(bounds.maxX, y);
        }
        grid.stroke({ width: strokeWidth, color: gridColor, alpha: gridAlpha });
      };

      return {
        root,
        update(state) {
          draw(state);
        },
        layout() {
          draw(ctx.state);
        },
      };
    },
  };
}

/**
 * Creates a built-in entity layer definition from an optional `include`
 * filter. Each occurrence creates an independent layer with its own container.
 * Entities matching no entity layer have no visual; an entity matching more
 * than one entity layer throws during mount. If an entity changes layers
 * between states, its old visual is destroyed and a new one is created in the
 * target layer, so filters should generally depend on stable entity
 * properties.
 *
 * @example
 * layers: [
 *   boardLayer(),
 *   entityLayer({ include: (entity) => entity.type === "marker" }),
 *   shadeLayer(),
 *   entityLayer({ include: (entity) => entity.type !== "marker" }),
 * ]
 */
export function entityLayer<S extends GameState>(
  options: EntityLayerOptions<S> = {},
): EntityLayerDefinition<S> {
  return {
    kind: "entity-layer",
    include: options.include ?? (() => true),
  };
}
