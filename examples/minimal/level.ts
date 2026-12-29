import { Point } from "pixi.js";
import { addEntity, type Entity, type GameState, type Grid } from "../../src/core";

export interface BoxEntity extends Entity {
  type: "box";
  glow: number;
}

export interface PlayerEntity extends Entity {
  type: "player";
}

export interface GoalEntity extends Entity {
  type: "goal";
}

export interface PushState extends GameState {
  map: Grid<boolean>;
  entities: (PlayerEntity | BoxEntity | GoalEntity)[];
  playerId: number;
}

export const starterLevelText = `######
#.@$G#
#..$G#
######
`;

function addTile(state: PushState, ch: string, x: number, y: number): void {
  if ("G+*".includes(ch)) {
    addEntity(state, { type: "goal", pos: new Point(x, y) });
  }
  if ("$*".includes(ch)) {
    addEntity(state, { type: "box", pos: new Point(x, y), glow: ch === "*" ? 1 : 0 });
  }
  if ("@+".includes(ch)) {
    if (state.playerId !== 0) throw new Error("Level has two players");
    const player = addEntity(state, { type: "player", pos: new Point(x, y) });
    state.playerId = player.id;
  }
}

export function parseLevel(text: string): PushState {
  if (text.trim() === "") throw new Error("Level is empty");
  const map: boolean[][] = [];
  const state: PushState = { map, entities: [], playerId: 0 };

  text
    .trim()
    .split("\n")
    .forEach((line, y) => {
      const row: boolean[] = [];
      [...line].forEach((ch, x) => {
        if (!"#. @$G*+".includes(ch)) {
          throw new Error(`Unknown tile "${ch}" at ${x},${y}`);
        }
        row.push(ch !== "#");
        if (ch !== "#") addTile(state, ch, x, y);
      });
      map.push(row);
    });

  if (state.playerId === 0) throw new Error("Level needs a player (@ or +)");
  return state;
}

export const pushFormat = {
  parse: parseLevel,
};
