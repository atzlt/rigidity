import type { PointData, RectangleLike } from "pixi.js";

/**
 * Current viewport and logical grid extent passed to a `ProjectionFactory`.
 *
 * `columns` is the widest map row and `rows` is the map's row count. They can
 * be zero for an empty map; a factory should decide how that layout maps to
 * pixels.
 *
 * @see ProjectionFactory
 * @see Projection
 */
export interface ProjectionLayout {
  /** Board area in stage-local pixels; uses Pixi's `RectangleLike` type. */
  viewport: RectangleLike;
  /** Number of grid columns. */
  columns: number;
  /** Number of grid rows. */
  rows: number;
}

/**
 * Converts grid coordinates to stage-pixel coordinates. `origin` is the pixel
 * position of grid boundary `(0, 0)`, and each cell advances by `scaleX` and
 * `scaleY` pixels along its axes. A negative scale reverses that axis, so
 * increasing grid coordinates move in the opposite pixel direction.
 *
 * The projection changes coordinates, not Pixi objects: it does not transform
 * a board container or mirror artwork. For the same reason, `cellRect`
 * normalizes mirrored cell bounds and always returns a top-left corner with
 * positive width and height.
 *
 * Create one directly with `createProjection`, or use a `ProjectionFactory`
 * such as `fitProjection` or `fixedProjection` to calculate it from the board
 * viewport and map size. The runtime recalculates factory projections when the
 * viewport or map dimensions change.
 *
 * @see ProjectionFactory
 * @see Projection
 *
 * @see ProjectionFactory
 * @see ProjectionLayout
 * @see cellRect
 * @see cellCenter
 *
 * @see createProjection
 * @see fitProjection
 * @see fixedProjection
 * @example
 * import { cellCenter, cellRect, createProjection } from "@atzlt/rigidity/pixi";
 *
 * const projection = createProjection({ x: 40, y: 24 }, 48, 48);
 * cellRect(projection, 1, 2); // { x: 88, y: 120, width: 48, height: 48 }
 * cellCenter(projection, 1, 2); // { x: 112, y: 144 }
 *
 * @example
 * import {
 *   fixedProjection,
 *   reflectProjection,
 *   scaleProjection,
 *   translateProjection,
 * } from "@atzlt/rigidity/pixi";
 *
 * projection: reflectProjection(
 *   translateProjection(scaleProjection(fixedProjection({ cellSize: 48 }), 1.25), {
 *     x: 16,
 *     y: 8,
 *   }),
 *   "x",
 * );
 */
export interface Projection {
  /** Stage-pixel coordinate of cell boundary `(0, 0)`. */
  readonly origin: PointData;
  /** Cell advance in pixels along x; negative values mirror horizontally. */
  readonly scaleX: number;
  /** Cell advance in pixels along y; negative values mirror vertically. */
  readonly scaleY: number;
  /** Derived cell width in pixels: `Math.abs(scaleX)`. */
  readonly cellWidth: number;
  /** Derived cell height in pixels: `Math.abs(scaleY)`. */
  readonly cellHeight: number;
}

/**
 * Creates a projection from an origin and per-axis cell scale.
 *
 * The origin is copied, so later changes to the input object do not alter the
 * projection. `cellWidth` and `cellHeight` are getters derived from the
 * absolute scale values; negative scales therefore mirror coordinates while
 * preserving positive cell dimensions.
 */
export function createProjection(origin: PointData, scaleX: number, scaleY: number): Projection {
  const originCopy = { x: origin.x, y: origin.y };
  const projection = { origin: originCopy, scaleX, scaleY } as Projection;
  Object.defineProperties(projection, {
    cellWidth: { get: () => Math.abs(scaleX) },
    cellHeight: { get: () => Math.abs(scaleY) },
  });
  return projection;
}

/**
 * Calculates how grid cells map into stage pixels for a particular layout.
 * Assign a factory to `Presentation.projection`; the runtime calls it for you
 * when the scene mounts, the viewport changes, or the map dimensions change.
 * You normally do not need to implement one: use `fitProjection()` to fit and
 * center the board, or `fixedProjection()` to choose a fixed cell size. Write a
 * custom factory only when those sizing and placement rules do not fit your
 * layout.
 *
 * A factory receives the current viewport and grid dimensions, then returns a
 * `Projection`. Keep the calculation based on that input so resizing and map
 * changes produce an up-to-date result.
 *
 * @see Presentation.projection
 * @see ProjectionLayout
 * @see Projection
 *
 * @example
 * import type { Direction, GameState } from "@atzlt/rigidity/core";
 * import { createProjection, type Presentation, type ProjectionFactory } from "@atzlt/rigidity/pixi";
 *
 * interface MyState extends GameState { map: boolean[][]; entities: []; }
 * type MyAction = Direction;
 *
 * // Use fixed 32px cells with 24px padding from the viewport's top-left.
 * const paddedBoard: ProjectionFactory = ({ viewport }) => {
 *   return createProjection({ x: viewport.x + 24, y: viewport.y + 24 }, 32, 32);
 * };
 *
 * const presentation: Presentation<MyState, MyAction> = {
 *   projection: paddedBoard, // GameRuntime evaluates this during layout.
 * };
 *
 */
export type ProjectionFactory = (layout: ProjectionLayout) => Projection;

/**
 * Optional bounds for the projection returned by {@link fitProjection}.
 *
 * Padding reduces the usable viewport before cell size is calculated. A
 * maximum cell size can keep small maps from growing beyond a chosen pixel
 * size.
 *
 * @see fitProjection
 * @see ProjectionFactory
 */
export interface FitProjectionOptions {
  /** Empty pixel margin around the fitted board. Defaults to 0. */
  padding?: number;
  /** Optional upper bound on the fitted cell size in pixels. */
  maxCellSize?: number;
}

/**
 * Position and scale settings for {@link fixedProjection}.
 *
 * `cellSize` is required and must be positive and finite. Omitted `x` and `y`
 * coordinates are centered independently within each supplied viewport.
 *
 * @see fixedProjection
 * @see ProjectionFactory
 */
export interface FixedProjectionOptions {
  /** Pixel size of one cell. Must be a positive finite number. */
  cellSize: number;
  /** Absolute stage-pixel x of cell boundary `(0, 0)`. Omit to center horizontally. */
  x?: number;
  /** Absolute stage-pixel y of cell boundary `(0, 0)`. Omit to center vertically. */
  y?: number;
}

/**
 * Returns the pixel rectangle for cell `(x, y)`, using the minimum of the two
 * x boundaries and y boundaries as its top-left and absolute scale values as
 * its width and height. Works with negative scales.
 */
export function cellRect(projection: Projection, x: number, y: number): RectangleLike {
  const x0 = projection.origin.x + x * projection.scaleX;
  const y0 = projection.origin.y + y * projection.scaleY;
  const x1 = x0 + projection.scaleX;
  const y1 = y0 + projection.scaleY;
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: projection.cellWidth,
    height: projection.cellHeight,
  };
}

/**
 * Returns the pixel center of cell `(x, y)` as a fresh offset.
 *
 * The center is `origin + (x + 0.5, y + 0.5) * scale`; unlike `cellRect`, the
 * returned coordinate preserves the sign of mirrored axes.
 */
export function cellCenter(projection: Projection, x: number, y: number): PointData {
  return {
    x: projection.origin.x + (x + 0.5) * projection.scaleX,
    y: projection.origin.y + (y + 0.5) * projection.scaleY,
  };
}

function fittedCell(layout: ProjectionLayout, padding: number, maxCellSize?: number): number {
  const availableWidth = Math.max(0, layout.viewport.width - padding * 2);
  const availableHeight = Math.max(0, layout.viewport.height - padding * 2);
  const raw =
    layout.columns > 0 && layout.rows > 0
      ? Math.min(availableWidth / layout.columns, availableHeight / layout.rows)
      : 0;
  const capped =
    maxCellSize !== undefined && Number.isFinite(maxCellSize)
      ? Math.min(raw, Math.max(0, maxCellSize))
      : raw;
  return Number.isFinite(capped) ? capped : 0;
}

/**
 * Fits a uniform grid projection inside each supplied viewport.
 *
 * Subtracts `padding` from each side of the viewport, then chooses the smaller
 * of the available width per column and height per row. This single cell size
 * keeps the whole grid inside the viewport; `maxCellSize`, when supplied,
 * limits how large cells can grow. The grid is centered after its size is
 * calculated. A zero-column or zero-row grid produces zero-sized cells.
 *
 * @example
 * const projection = fitProjection({ padding: 12, maxCellSize: 64 })({
 *   viewport: { x: 0, y: 0, width: 640, height: 480 },
 *   columns: 10,
 *   rows: 8,
 * });
 */
export function fitProjection(options: FitProjectionOptions = {}): ProjectionFactory {
  const padding = Math.max(0, options.padding ?? 0);
  return (layout) => {
    const cell = fittedCell(layout, padding, options.maxCellSize);
    return createProjection(
      {
        x: layout.viewport.x + (layout.viewport.width - layout.columns * cell) / 2,
        y: layout.viewport.y + (layout.viewport.height - layout.rows * cell) / 2,
      },
      cell,
      cell,
    );
  };
}

/**
 * Creates a projection with a fixed cell size in pixels.
 *
 * The grid is centered in the viewport unless `x` or `y` supplies the
 * absolute stage-pixel coordinate of
 * cell boundary `(0, 0)`. Throws `RangeError` when `cellSize` is not a positive
 * finite number.
 *
 * @example
 * const projection = fixedProjection({ cellSize: 48 });
 * const layout = { viewport: { x: 0, y: 0, width: 640, height: 480 }, columns: 10, rows: 8 };
 * const centered = projection(layout);
 * const pinned = fixedProjection({ cellSize: 48, x: 32, y: 24 })(layout);
 */
export function fixedProjection(options: FixedProjectionOptions): ProjectionFactory {
  if (!Number.isFinite(options.cellSize) || options.cellSize <= 0) {
    throw new RangeError("fixedProjection requires a positive finite cellSize");
  }
  const cell = options.cellSize;
  return (layout) =>
    createProjection(
      {
        x: options.x ?? layout.viewport.x + (layout.viewport.width - layout.columns * cell) / 2,
        y: options.y ?? layout.viewport.y + (layout.viewport.height - layout.rows * cell) / 2,
      },
      cell,
      cell,
    );
}

/**
 * Wraps a projection factory with a stage-pixel translation.
 *
 * The offset is added to the origin produced by `factory`; cell scales are
 * unchanged. Because the returned value is still a factory, it responds to
 * later viewport and map-size changes just like the wrapped factory.
 *
 * @example
 * const projection = translateProjection(fixedProjection({ cellSize: 48 }), {
 *   x: 16,
 *   y: 8,
 * });
 */
export function translateProjection(
  factory: ProjectionFactory,
  offset: PointData,
): ProjectionFactory {
  return (layout) => {
    const base = factory(layout);
    return createProjection(
      { x: base.origin.x + offset.x, y: base.origin.y + offset.y },
      base.scaleX,
      base.scaleY,
    );
  };
}

/**
 * Wraps a projection factory with uniform zoom about a pixel pivot.
 *
 * The wrapper multiplies the base projection's `scaleX` and `scaleY` by
 * `factor`. It also moves the origin away from or toward a pixel pivot by the
 * same factor, so that point stays fixed during zoom. By default, the pivot is
 * the center of the layout viewport. Throws `RangeError` unless `factor` is
 * positive and finite.
 *
 * @example
 * const projection = scaleProjection(fixedProjection({ cellSize: 32 }), 1.5, {
 *   x: 320,
 *   y: 240,
 * });
 */
export function scaleProjection(
  factory: ProjectionFactory,
  factor: number,
  pivot?: PointData,
): ProjectionFactory {
  if (!Number.isFinite(factor) || factor <= 0) {
    throw new RangeError("scaleProjection requires a positive finite factor");
  }
  return (layout) => {
    const base = factory(layout);
    const px = pivot?.x ?? layout.viewport.x + layout.viewport.width / 2;
    const py = pivot?.y ?? layout.viewport.y + layout.viewport.height / 2;
    return createProjection(
      {
        x: px + (base.origin.x - px) * factor,
        y: py + (base.origin.y - py) * factor,
      },
      base.scaleX * factor,
      base.scaleY * factor,
    );
  };
}

/**
 * Wraps a projection factory with a reflection across one pixel axis.
 *
 * `"x"` negates `scaleX` and reflects the origin across the vertical pixel line
 * `x = pivot`; `"y"` negates `scaleY` and reflects across the horizontal line
 * `y = pivot`. The default pivot is the center of the layout viewport along
 * that axis.
 *
 * @example
 * const mirrored = reflectProjection(fixedProjection({ cellSize: 48 }), "x");
 * const scaled = scaleProjection(mirrored, 1.25, { x: 320, y: 240 });
 * const moved = translateProjection(scaled, { x: 16, y: 8 });
 */
export function reflectProjection(
  factory: ProjectionFactory,
  axis: "x" | "y",
  pivot?: number,
): ProjectionFactory {
  return (layout) => {
    const base = factory(layout);
    if (axis === "x") {
      const px = pivot ?? layout.viewport.x + layout.viewport.width / 2;
      return createProjection(
        { x: px * 2 - base.origin.x, y: base.origin.y },
        -base.scaleX,
        base.scaleY,
      );
    }
    const py = pivot ?? layout.viewport.y + layout.viewport.height / 2;
    return createProjection(
      { x: base.origin.x, y: py * 2 - base.origin.y },
      base.scaleX,
      -base.scaleY,
    );
  };
}
