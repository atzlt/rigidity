# 2. Turn a map into state

Rules operate on plain game state, not strings. A level state stores the walkable grid, the entities living on it, and a reference to the player. Text parsing happens once at the boundary and produces this state.

Create `src/level.ts`:

```ts
import { Point } from "pixi.js";
import { addEntity, type Entity, type GameState } from "rigidity/core";

export interface PushState extends GameState {
  entities: Entity[];
  playerId: number;
}

export const starterLevelText = `######
#.@$G#
#..$G#
######
`;
```

`map` is a `boolean[][]` where `true` means walkable. `entities` holds plain objects `{ id, type, pos }`. `pos` is a `Point` with integer cell coordinates—not screen pixels. `playerId` lets rules find the player without assuming a fixed entity index.

Map symbols:

- `#` wall, `.` floor
- `@` player, `+` player on a goal
- `$` box, `*` box on a goal
- `G` goal

Each character becomes map data and, for non-wall tiles, one or more entities. `addEntity` assigns stable ids; combined tiles such as `*` produce both a goal and a box at the same cell.

Add the tile helper:

```ts
function addTile(state: PushState, ch: string, x: number, y: number): void {
  if ("G+*".includes(ch)) {
    addEntity(state, { type: "goal", pos: new Point(x, y) });
  }
  if ("$*".includes(ch)) {
    addEntity(state, { type: "box", pos: new Point(x, y) });
  }
  if ("@+".includes(ch)) {
    if (state.playerId !== 0) throw new Error("Level has two players");
    const player = addEntity(state, { type: "player", pos: new Point(x, y) });
    state.playerId = player.id;
  }
}
```

Then the parser reads rows, builds the boolean map, and delegates entity creation:

```ts
export function parseLevel(text: string): PushState {
  const state: PushState = { map: [], entities: [], playerId: 0 };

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
      state.map.push(row);
    });

  if (state.playerId === 0) throw new Error("Level needs a player (@ or +)");
  return state;
}
```

`parseLevel(starterLevelText)` produces one player, two boxes, and two goals. Rules never see the text or parser.

Change one `G` to `*`: that cell now produces a goal and a box.
