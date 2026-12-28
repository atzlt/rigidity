/** An axis-aligned rectangle in stage-local pixels. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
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

/** Maps logical grid cells to pixel rectangles in stage coordinates. */
export interface Projection {
  /** Returns the stage-pixel rectangle occupied by logical cell `(x, y)`. */
  cellRect(x: number, y: number): Rect;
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
  /** Absolute stage-pixel x for cell `(0, 0)`. Omit to center horizontally. */
  x?: number;
  /** Absolute stage-pixel y for cell `(0, 0)`. Omit to center vertically. */
  y?: number;
}

/** A 2D pixel offset. */
export interface Offset {
  x: number;
  y: number;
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
    const x = layout.viewport.x + (layout.viewport.width - layout.columns * cell) / 2;
    const y = layout.viewport.y + (layout.viewport.height - layout.rows * cell) / 2;
    return {
      cellRect(cx, cy) {
        return { x: x + cx * cell, y: y + cy * cell, width: cell, height: cell };
      },
    };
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
  return (layout) => {
    const x = options.x ?? layout.viewport.x + (layout.viewport.width - layout.columns * cell) / 2;
    const y = options.y ?? layout.viewport.y + (layout.viewport.height - layout.rows * cell) / 2;
    return {
      cellRect(cx, cy) {
        return { x: x + cx * cell, y: y + cy * cell, width: cell, height: cell };
      },
    };
  };
}

/** Translates every projected cell rectangle by a pixel offset. */
export function translateProjection(factory: ProjectionFactory, offset: Offset): ProjectionFactory {
  return (layout) => {
    const inner = factory(layout);
    return {
      cellRect(x, y) {
        const rect = inner.cellRect(x, y);
        return { ...rect, x: rect.x + offset.x, y: rect.y + offset.y };
      },
    };
  };
}

/**
 * Scales every projected cell rectangle about a pivot pixel. The pivot defaults
 * to the center of the layout viewport.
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
    const inner = factory(layout);
    const px = pivot?.x ?? layout.viewport.x + layout.viewport.width / 2;
    const py = pivot?.y ?? layout.viewport.y + layout.viewport.height / 2;
    return {
      cellRect(x, y) {
        const rect = inner.cellRect(x, y);
        return {
          x: px + (rect.x - px) * factor,
          y: py + (rect.y - py) * factor,
          width: rect.width * factor,
          height: rect.height * factor,
        };
      },
    };
  };
}

/**
 * Reflects every projected cell rectangle across a vertical (`"x"`) or
 * horizontal (`"y"`) pixel axis. The axis defaults to the center of the layout
 * viewport.
 */
export function reflectProjection(
  factory: ProjectionFactory,
  axis: "x" | "y",
  pivot?: number,
): ProjectionFactory {
  return (layout) => {
    const inner = factory(layout);
    const px = pivot ?? layout.viewport.x + layout.viewport.width / 2;
    const py = pivot ?? layout.viewport.y + layout.viewport.height / 2;
    return {
      cellRect(x, y) {
        const rect = inner.cellRect(x, y);
        if (axis === "x") {
          return { ...rect, x: px * 2 - (rect.x + rect.width) };
        }
        return { ...rect, y: py * 2 - (rect.y + rect.height) };
      },
    };
  };
}
