# 2. Turn a map into state

The first step would be to parse a textual presentation of a level into a structural state that programs can operate on. Create `src/level.ts`:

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

State is the board in a form code can inspect and change. `map` records which cells are walkable, `entities` lists what is sitting on the board, and `playerId` points at the player entity. Positions are cell coordinates such as `new Point(2, 1)`, not pixels: the same state can later be drawn at any size.

The map text uses simple symbols:

- `#` wall, `.` floor
- `@` player, `+` player on a goal
- `$` box, `*` box on a goal
- `G` goal

A tile can represent two things at once. `*` is a box standing on a goal, so that one character adds both a box entity and a goal entity. `addEntity` gives each entity a unique id. Those ids are how the rest of the game talks about the same thing: a rule emits “entity 3 moved to (3, 1)”, and the presentation knows which drawing to move.

Add a helper for one tile:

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

`addTile` creates the entities a character implies. A `+` still creates a goal and a player, and a `*` creates both a box and a goal.

The parser scans the text row by row:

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

Walls become `false` in `map`, walkable cells become `true`, and walkable tiles also create their entities. Invalid text fails immediately with a useful message.

Try this: change one `G` in `starterLevelText` to `*`, then trace `addTile`. That single character now creates a goal and a box on the same cell.
