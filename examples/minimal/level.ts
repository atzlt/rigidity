import { Point } from "pixi.js";
import type { LevelFormat } from "../../src/core";

/** Parsed level data for the minimal push puzzle. */
export interface PushLevel {
  /** `map[y][x] === true` for walkable cells. */
  map: boolean[][];
  player: Point;
  boxes: Point[];
  goals: Point[];
}

export const starterLevelText = `######
#.@$G#
#..$G#
######
`;

const WALL = "#";
const FLOOR_TILES = new Set([".", " "]);
const PLAYER_TILES = new Set(["@", "+"]);
const BOX_TILES = new Set(["$", "*"]);
const GOAL_TILES = new Set(["G", "+", "*"]);

/**
 * Parses an ASCII push-puzzle level.
 *
 * - `#` wall, `.` or space floor
 * - `@` player, `+` player on a goal
 * - `$` box, `*` box on a goal
 * - `G` goal
 */
export function parsePushLevel(text: string): PushLevel {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  while (lines.length > 0 && lines[0].trim() === "") lines.shift();
  while (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop();
  if (lines.length === 0) throw new Error("Level is empty");

  const map: boolean[][] = [];
  const boxes: Point[] = [];
  const goals: Point[] = [];
  let player: Point | null = null;

  for (let y = 0; y < lines.length; y++) {
    const line = lines[y];
    const row: boolean[] = [];
    for (let x = 0; x < line.length; x++) {
      const ch = line[x];
      const onGoal = GOAL_TILES.has(ch);
      if (ch === WALL) {
        row.push(false);
        continue;
      }
      if (
        !FLOOR_TILES.has(ch) &&
        !PLAYER_TILES.has(ch) &&
        !BOX_TILES.has(ch) &&
        !GOAL_TILES.has(ch)
      ) {
        throw new Error(`Line ${y + 1}, column ${x + 1}: unknown tile "${ch}"`);
      }
      row.push(true);
      if (onGoal) goals.push(new Point(x, y));
      if (PLAYER_TILES.has(ch)) {
        if (player) throw new Error("Level must contain exactly one player");
        player = new Point(x, y);
      }
      if (BOX_TILES.has(ch)) boxes.push(new Point(x, y));
    }
    map.push(row);
  }

  if (!player) throw new Error("Level must contain exactly one player (@ or +)");
  if (boxes.length === 0) throw new Error("Level must contain at least one box ($ or *)");
  if (goals.length === 0) throw new Error("Level must contain at least one goal (G, + or *)");
  return { map, player, boxes, goals };
}

export function stringifyPushLevel(level: PushLevel): string {
  const isGoal = (x: number, y: number) => level.goals.some((goal) => goal.x === x && goal.y === y);
  const isBox = (x: number, y: number) => level.boxes.some((box) => box.x === x && box.y === y);

  const rows = level.map.map((row, y) =>
    row
      .map((walkable, x) => {
        const playerHere = level.player.x === x && level.player.y === y;
        const boxHere = isBox(x, y);
        const goalHere = isGoal(x, y);
        if (!walkable) return WALL;
        if (playerHere) return goalHere ? "+" : "@";
        if (boxHere) return goalHere ? "*" : "$";
        if (goalHere) return "G";
        return ".";
      })
      .join(""),
  );
  return `${rows.join("\n")}\n`;
}

export const pushFormat: LevelFormat<PushLevel> = {
  parse: parsePushLevel,
  stringify: stringifyPushLevel,
};
