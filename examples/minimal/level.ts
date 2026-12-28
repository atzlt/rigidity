import { Point } from "pixi.js";
import { addEntity, entitiesOfType, entityById } from "../../src/core";
import type { LevelFormat } from "../../src/editor";
import type { PushState } from "./rules";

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
 * Parses an ASCII push-puzzle level into its initial game state.
 *
 * - `#` wall, `.` or space floor
 * - `@` player, `+` player on a goal
 * - `$` box, `*` box on a goal
 * - `G` goal
 */
export function parsePushLevel(text: string): PushState {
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

  const state: PushState = { map, entities: [], playerId: 0 };
  for (const goal of goals) addEntity(state, { type: "goal", pos: goal.clone() });
  for (const box of boxes) addEntity(state, { type: "box", pos: box.clone() });
  const created = addEntity(state, { type: "player", pos: player.clone() });
  state.playerId = created.id;
  return state;
}

export function stringifyPushLevel(state: PushState): string {
  const player = entityById(state, state.playerId);
  const boxes = entitiesOfType(state, "box");
  const goals = entitiesOfType(state, "goal");
  const isGoal = (x: number, y: number) =>
    goals.some((goal) => goal.pos.x === x && goal.pos.y === y);
  const isBox = (x: number, y: number) => boxes.some((box) => box.pos.x === x && box.pos.y === y);

  const rows = state.map.map((row, y) =>
    row
      .map((walkable, x) => {
        const playerHere = player?.pos.x === x && player.pos.y === y;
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

export const pushFormat: LevelFormat<PushState> = {
  parse: parsePushLevel,
  stringify: stringifyPushLevel,
};
