/** An axis-aligned rectangle in stage-local pixels. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A 2D pixel offset or point. */
export interface Offset {
  x: number;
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
 * Logical-to-screen projection data. Cell boundaries are mapped as
 * `origin + (x, y) * (scaleX, scaleY)`. Negative scales mirror an axis.
 */
export interface Projection {
  /** Stage-pixel coordinate of cell boundary `(0, 0)`. */
  readonly origin: Offset;
  /** Pixel width of one cell; negative values mirror horizontally. */
  readonly scaleX: number;
  /** Pixel height of one cell; negative values mirror vertically. */
  readonly scaleY: number;
  /** Derived cell width in pixels: `Math.abs(scaleX)`. */
  readonly cellWidth: number;
  /** Derived cell height in pixels: `Math.abs(scaleY)`. */
  readonly cellHeight: number;
}

/**
 * Creates projection data with its derived `cellWidth` and `cellHeight` getters.
 * `origin` is copied so later mutation of the argument cannot affect the projection.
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

/** Builds a projection for the current viewport and grid extent. */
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
  /** Pixel size of one cell. */
  cellSize: number;
  /** Absolute stage-pixel x of cell boundary `(0, 0)`. Omit to center horizontally. */
  x?: number;
  /** Absolute stage-pixel y of cell boundary `(0, 0)`. Omit to center vertically. */
  y?: number;
}

/** Returns the pixel rectangle occupied by logical cell `(x, y)`. */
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

/** Returns the pixel center of logical cell `(x, y)`. */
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
 * Default projection: uniformly fits the logical grid inside the viewport and
 * centers it. Padding and an optional maximum cell size can be configured.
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
 * viewport unless an explicit origin is provided.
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

/** Translates the projection origin by a pixel offset. */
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
 * Scales the projection about a pixel pivot. The pivot defaults to the center
 * of the layout viewport.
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
 * Reflects the projection across a vertical (`"x"`) or horizontal (`"y"`) pixel
 * axis. The axis defaults to the center of the layout viewport.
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
