import { cloneDeep } from "lodash";
import { Point } from "pixi.js";
import type { Direction, Entity, GameState } from "../../src/core";

export type AdvancedAction = Direction;

export interface PlayerEntity extends Entity {
  type: "player";
}

export interface PortalEntity extends Entity {
  type: "portal";
  toLevel: number;
}

export type AdvancedEntity = PlayerEntity | PortalEntity;

export interface LevelState extends GameState {
  map: boolean[][];
  /** Per-cell floor color, indexed by [y][x]. Walls use 0. */
  colors: number[][];
  entities: AdvancedEntity[];
  playerId: number;
}

export const DEFAULT_FLOOR_COLOR = 0x32466b;

export const TILE_COLORS: Record<string, number> = {
  "#": 0,
  ".": DEFAULT_FLOOR_COLOR,
  "@": DEFAULT_FLOOR_COLOR,
  r: 0xc65d5d,
  g: 0x49a36f,
  b: 0x4f7fd0,
  y: 0xc9a94f,
  p: 0x9168d4,
  P: 0xe08a3a,
};

const LEVEL_TEXTS = [
  `#######
#rgb..#
#.....#
#..@P.#
#yb..p#
#######`,
  `########
#@...y.#
#.##.#.#
#.rg.P.#
#..b...#
########`,
];

interface LevelTemplate {
  map: boolean[][];
  colors: number[][];
  entities: AdvancedEntity[];
  playerId: number;
}

function parseLevelText(text: string, levelIndex: number): LevelTemplate {
  const map: boolean[][] = [];
  const colors: number[][] = [];
  const entities: AdvancedEntity[] = [];
  let playerId = 0;
  let nextId = 1;

  text.split("\n").forEach((line, y) => {
    const mapRow: boolean[] = [];
    const colorRow: number[] = [];
    [...line].forEach((ch, x) => {
      if (!(ch in TILE_COLORS)) {
        throw new Error(`Unknown tile "${ch}" at ${x},${y}`);
      }
      const walkable = ch !== "#";
      const color = TILE_COLORS[ch];
      mapRow.push(walkable);
      colorRow.push(color);

      if (ch === "@") {
        if (playerId !== 0) throw new Error("Level has two players");
        const player: PlayerEntity = { id: nextId++, type: "player", pos: new Point(x, y) };
        entities.push(player);
        playerId = player.id;
      }
      if (ch === "P") {
        const portal: PortalEntity = {
          id: nextId++,
          type: "portal",
          pos: new Point(x, y),
          toLevel: (levelIndex + 1) % LEVEL_TEXTS.length,
        };
        entities.push(portal);
      }
    });
    map.push(mapRow);
    colors.push(colorRow);
  });

  if (playerId === 0) throw new Error("Level needs a player (@)");
  return { map, colors, entities, playerId };
}

export const LEVELS: LevelTemplate[] = LEVEL_TEXTS.map((text, levelIndex) =>
  parseLevelText(text, levelIndex),
);

/** Builds a fresh initial state for one independent level. */
export function createLevelState(levelId: number): LevelState {
  const template = LEVELS[levelId];
  if (!template) throw new Error(`Unknown level ${levelId}`);
  return cloneDeep(template);
}
