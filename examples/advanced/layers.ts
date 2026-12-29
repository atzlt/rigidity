import { Container, Graphics } from "pixi.js";
import { entityById, type Direction } from "../../src/core";
import {
  cellRect,
  type CustomLayerDefinition,
  type Layer,
  type VisualContext,
} from "../../src/pixi";
import { DEFAULT_FLOOR_COLOR, type LevelState } from "./level";

export const BACKGROUND_KEY = Symbol("advanced-background");

function darken(color: number, amount: number): number {
  const r = Math.round(((color >> 16) & 0xff) * amount);
  const g = Math.round(((color >> 8) & 0xff) * amount);
  const b = Math.round((color & 0xff) * amount);
  return (r << 16) | (g << 8) | b;
}

/** Darkens a floor cell color to the backdrop tint behind the board. */
export function backdropTint(cellColor: number): number {
  return darken(cellColor, 0.32);
}

function currentCellColor(state: LevelState): number {
  const player = entityById(state, state.playerId);
  if (!player) return DEFAULT_FLOOR_COLOR;
  return state.colors[player.pos.y]?.[player.pos.x] ?? DEFAULT_FLOOR_COLOR;
}

export function backgroundLayer(): CustomLayerDefinition<LevelState, Direction> {
  return {
    create(ctx: VisualContext<LevelState>): Layer<LevelState, Direction> {
      const root = new Container();
      const backdrop = new Graphics();
      root.addChild(backdrop);
      ctx.shared.set(BACKGROUND_KEY, backdrop);

      return {
        root,
        layout() {
          backdrop.clear();
          backdrop.rect(-4000, -4000, 8000, 8000).fill(0xffffff);
          backdrop.tint = backdropTint(currentCellColor(ctx.state));
        },
        destroy() {
          ctx.shared.delete(BACKGROUND_KEY);
        },
      };
    },
  };
}

export function coloredBoardLayer(): CustomLayerDefinition<LevelState, Direction> {
  return {
    create(ctx: VisualContext<LevelState>): Layer<LevelState, Direction> {
      const root = new Container();
      const board = new Graphics();
      root.addChild(board);

      const draw = (state: LevelState) => {
        board.clear();
        for (let y = 0; y < state.map.length; y++) {
          const row = state.map[y];
          for (let x = 0; x < row.length; x++) {
            if (!row[x]) continue;
            const rect = cellRect(ctx.projection, x, y);
            const inset = Math.min(rect.width, rect.height) * 0.04;
            const radius = Math.min(rect.width, rect.height) * 0.08;
            board
              .roundRect(
                rect.x + inset,
                rect.y + inset,
                rect.width - inset * 2,
                rect.height - inset * 2,
                radius,
              )
              .fill(state.colors[y]?.[x] ?? DEFAULT_FLOOR_COLOR);
          }
        }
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
