import { Graphics } from "pixi.js";
import type { ColorSource, Point } from "pixi.js";
import type { GameState, Transition } from "../core";
import type { ResolvedTheme } from "./theme";

/** A reusable full-cell overlay painted above entities and layers. */
export interface CellOverlay<S extends GameState = GameState> {
  /** Boolean mask of cells to cover (rows of columns). */
  mask?: (state: S) => boolean[][];
  /** Alternatively, an explicit iterable of cells to cover. */
  cells?: (state: S) => Iterable<Point>;
  /** Fill color for every covered cell. */
  color: ColorSource;
  /** Fill opacity; defaults to 1. */
  alpha?: number;
  /** Overlay stacking band; defaults to `OVERLAY_Z_DEFAULT`. */
  zIndex?: number;
}

/** Live overlay returned by `createCellOverlay`. */
export interface CellOverlayHandle<S extends GameState = GameState> {
  container: Graphics;
  update(state: S, transition?: Transition<S>): void;
  destroy(): void;
}

/**
 * Builds the Pixi graphics and update callback for a `CellOverlay`.
 * @param spec Overlay mask or cell source, color, alpha, and z-index.
 * @param theme Resolved theme providing the cell width.
 */
export function createCellOverlay<S extends GameState>(
  spec: CellOverlay<S>,
  theme: ResolvedTheme,
): CellOverlayHandle<S> {
  const container = new Graphics();
  const cell = theme.cellWidth;

  const draw = (state: S) => {
    container.clear();
    let drew = false;
    const add = (x: number, y: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      container.rect(x * cell, y * cell, cell, cell);
      drew = true;
    };

    if (spec.mask) {
      const mask = spec.mask(state);
      for (let y = 0; y < mask.length; y++) {
        const row = mask[y];
        for (let x = 0; x < row.length; x++) {
          if (row[x]) add(x, y);
        }
      }
    }
    if (spec.cells) {
      for (const point of spec.cells(state)) add(point.x, point.y);
    }
    if (drew) container.fill({ color: spec.color, alpha: spec.alpha ?? 1 });
  };

  return {
    container,
    update(state) {
      draw(state);
    },
    destroy() {
      if (!container.destroyed) {
        container.removeFromParent();
        container.destroy({ children: true });
      }
    },
  };
}
