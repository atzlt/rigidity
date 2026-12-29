/** Axis-aligned rectangle in stage-local pixels. */
export interface Rect {
  /** Horizontal coordinate of the left edge. */
  x: number;
  /** Vertical coordinate of the top edge. */
  y: number;
  /** Width in pixels. */
  width: number;
  /** Height in pixels. */
  height: number;
}

/** Two-dimensional pixel offset or point. */
export interface Offset {
  /** Horizontal pixel coordinate. */
  x: number;
  /** Vertical pixel coordinate. */
  y: number;
}

/** Layout information supplied when a projection is evaluated. */
export interface ProjectionLayout {
  /** Board area in stage-local pixels. */
  viewport: Rect;
  /** Number of grid columns. */
  columns: number;
  /** Number of grid rows. */
  rows: number;
}

/**
 * Logical-to-screen projection data. Cell boundary `(x, y)` maps to
 * `origin + (x, y) * (scaleX, scaleY)`; cell rectangles span between adjacent
 * boundaries with absolute width and height. Negative scales mirror an axis.
 *
 * A projection maps logical cell boundaries to stage pixels; it does not
 * transform a board container and does not mirror artwork automatically.
 * Visuals and layers read pixel geometry through `cellRect(projection, x, y)`
 * and sizes through `cellWidth`/`cellHeight`, so negative scales are handled
 * consistently: cell rectangles still report their minimum corner with
 * absolute width and height.
 *
 * Create projections with `createProjection` for direct data or a
 * `ProjectionFactory` such as `fitProjection` or `fixedProjection` for layouts
 * that respond to viewport and grid size. `translateProjection`,
 * `scaleProjection`, and `reflectProjection` wrap another factory to adjust
 * origin and scales. The runtime evaluates the factory using the current
 * viewport and map dimensions at mount, on `setViewport`, and when a
 * transition changes map dimensions.
 *
 * @see createProjection
 * @see fitProjection
 * @see fixedProjection
 * @example
 * import { cellCenter, cellRect, createProjection } from "rigidity/pixi";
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
 * } from "rigidity/pixi";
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
  readonly origin: Offset;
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
 * Creates projection data from `origin`, `scaleX`, and `scaleY`. `origin` is
 * copied so mutating the argument cannot affect the projection;
 * `cellWidth`/`cellHeight` are derived getters returning the absolute scales.
 */
export function createProjection(origin: Offset, scaleX: number, scaleY: number): Projection {
  const originCopy = { x: origin.x, y: origin.y };
  const projection = { origin: originCopy, scaleX, scaleY } as Projection;
  Object.defineProperties(projection, {
    cellWidth: { get: () => Math.abs(scaleX) },
    cellHeight: { get: () => Math.abs(scaleY) },
  });
  return projection;
}

/**
 * Builds a projection for a viewport and grid extent. Called at mount, on
 * `setViewport`, and when map dimensions change, so it should be a pure
 * calculation from `layout` and should not retain the projection or mutate
 * runtime state.
 */
export type ProjectionFactory = (layout: ProjectionLayout) => Projection;

/** Options for {@link fitProjection}. */
export interface FitProjectionOptions {
  /** Empty pixel margin around the fitted board. Defaults to 0. */
  padding?: number;
  /** Optional upper bound on the fitted cell size in pixels. */
  maxCellSize?: number;
}

/** Options for {@link fixedProjection}. */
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
export function cellRect(projection: Projection, x: number, y: number): Rect {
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

/** Returns the pixel center of cell `(x, y)`: `origin + (x + 0.5, y + 0.5) * scale`. */
export function cellCenter(projection: Projection, x: number, y: number): Offset {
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
 * Default projection. Uses one uniform cell size—the smaller of the available
 * width per column and height per row after applying `padding`—capped by
 * `maxCellSize` when supplied, and centers the grid inside the viewport. A
 * zero-column or zero-row grid yields a zero cell size.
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
 * Projection with a fixed pixel cell size. The grid is centered in the
 * viewport unless `x` or `y` supplies the absolute stage-pixel coordinate of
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
 * Returns a factory that adds `offset` to the base projection's origin.
 *
 * @example
 * const projection = translateProjection(fixedProjection({ cellSize: 48 }), {
 *   x: 16,
 *   y: 8,
 * });
 */
export function translateProjection(factory: ProjectionFactory, offset: Offset): ProjectionFactory {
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
 * Returns a factory that multiplies the base projection's `scaleX` and
 * `scaleY` by `factor` and scales its origin about a pixel pivot (default: the
 * center of the layout viewport). Throws `RangeError` unless `factor` is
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
  pivot?: Offset,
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
 * Returns a factory that mirrors the base projection along `axis`. `"x"`
 * negates `scaleX` and reflects the origin across the vertical pixel line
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
