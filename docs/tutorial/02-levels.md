# 2. Turn level text into game state

The core only needs a game state. In this chapter you will define the push puzzle's state and parse the ASCII level directly into that state, then verify the conversion with tests. There is no separate framework-level intermediate object between the text and the state.

## Define the state

Create `src/state.ts`:

```ts
import type { Entity, GameState } from "rigidity/core";

export interface PushState extends GameState {
  entities: Entity[];
  playerId: number;
}
```

A `PushState` has everything the rules need: the walkable `map`, the live `entities`, and the id of the player entity. It is plain, cloneable data.

## Parse text into state

Create `src/level.ts`. The parser reads the ASCII board, validates it, and constructs the initial `PushState`. Goals, boxes, and the player are added with `addEntity` so each gets a stable id.

```ts
import { Point } from "pixi.js";
import { addEntity, entitiesOfType, entityById } from "rigidity/core";
import type { LevelFormat } from "rigidity/editor";
import type { PushState } from "./state";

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
```

The parser's output is the same state type the session will clone and pass to rules. The game rules never need to know that this state came from text.

## Convert state back to text

The workbench only needs `parse`; `stringify` is useful for round-trip tests and editor tools. It reads the state's map and entities and chooses the same tile characters:

```ts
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
```

`LevelFormat<S>` is exported by `rigidity/editor` because text parsing primarily serves the level workbench. It has `parse(text): S` and optional `stringify(state): string`. The type-only import is erased at build time, so this file does not pull CodeMirror into the game bundle.

The text is the editable presentation; `PushState` is what core consumes. Any intermediate arrays inside the parser are private implementation details of the parser.

## Test the parser

Create `src/level.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { entitiesOfType, entityById } from "rigidity/core";
import { parsePushLevel, starterLevelText, stringifyPushLevel } from "./level";

describe("push level format", () => {
  it("parses the starter level into an initial state", () => {
    const state = parsePushLevel(starterLevelText);
    expect(entityById(state, state.playerId)?.pos).toMatchObject({ x: 2, y: 1 });
    expect(entitiesOfType(state, "box")).toHaveLength(2);
    expect(entitiesOfType(state, "goal")).toHaveLength(2);
  });

  it("round-trips a level through stringify", () => {
    const state = parsePushLevel(starterLevelText);
    expect(stringifyPushLevel(state)).toBe(starterLevelText);
  });

  it("reports an unknown tile with coordinates", () => {
    expect(() => parsePushLevel("###\n#X#\n###")).toThrow(/Line 2, column 2/);
  });
});
```

Run `npm test`.

## Try it yourself

Change the starter level to use `+` and `*` so the player or a box starts on a goal, parse it, and check that `entityById`/`entitiesOfType` still find all entities and `stringifyPushLevel` prints the same symbols back. Then add a fourth test for a level containing two players; it should throw `"Level must contain exactly one player"`.

## Checkpoint

- [ ] `npm test` passes three parser tests.
- [ ] The parser returns a `PushState` directly.
- [ ] Parse errors include line and column information where possible.

Next, write the rules that operate on this state and start a session.
