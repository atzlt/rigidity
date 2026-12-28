import { Container, Graphics } from "pixi.js";
import type { ColorSource } from "pixi.js";
import type { Entity, GameState, Transition } from "../core";
import { gridHeight, gridWidth } from "../core";
import { cellRect, type Projection } from "./projection";
import type { VisualContext } from "./visual";

/** Live layer instance. The runtime owns its root placement in the scene stack. */
export interface Layer<S extends GameState, A> {
  /** Pixi subtree painted in stage pixels. */
  readonly root: Container;
  /** Called on mount and with the after-state during reconcile and finalize. */
  update?(state: S, transition?: Transition<S, A>): void;
  /** Called when the projection changes and pixel geometry must be rebuilt. */
  layout?(projection: Projection): void;
  /** Releases layer-local resources when the layer is destroyed. */
  destroy?(): void;
}

/** Custom layer factory and lifecycle. */
export interface CustomLayerDefinition<S extends GameState, A> {
  create(ctx: VisualContext<S>): Layer<S, A>;
}

/** Options for the built-in entity layer. */
export interface EntityLayerOptions<S extends GameState> {
  /** Selects the entities displayed by this entity layer. Defaults to all entities. */
  include?: (entity: Entity, state: S) => boolean;
}

/** Built-in layer definition that displays a selected set of entity visuals. */
export interface EntityLayerDefinition<S extends GameState> {
  readonly kind: "entity-layer";
  readonly include: (entity: Entity, state: S) => boolean;
}

/** Definition of one entry in the presentation's ordered layer stack. */
export type LayerDefinition<S extends GameState, A> =
  CustomLayerDefinition<S, A> | EntityLayerDefinition<S>;

/** Options for the built-in board layer. */
export interface BoardLayerOptions {
  /** Fill color for walkable cells. */
  fill?: ColorSource;
  /** Grid stroke color. */
  gridColor?: ColorSource;
  /** Grid stroke opacity; 0 disables grid lines. */
  gridAlpha?: number;
  /** Grid stroke width in pixels. */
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
 * Built-in board layer: fills walkable cells and draws the grid using the
 * active projection. Its style is owned by the layer, not a global theme.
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

      draw(ctx.state);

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
 * Built-in entity layer definition. Each occurrence creates an independent
 * layer instance; `include` selects which entities belong to it.
 */
export function entityLayer<S extends GameState>(
  options: EntityLayerOptions<S> = {},
): EntityLayerDefinition<S> {
  return {
    kind: "entity-layer",
    include: options.include ?? (() => true),
  };
}
