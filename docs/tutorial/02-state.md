# 2. Turn a map into state

A map written as text is easy for us to read, but our rules cannot move boxes around inside a string. Before we can write rules, we need a snapshot of the puzzle that code can inspect and change. So our first step is to turn the level text into a state. Let’s create `src/level.ts`:

```ts
import { Point } from "pixi.js";
import { addEntity, type Entity, type GameState, type Grid } from "@atzlt/rigidity/core";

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

export type PushEntity = BoxEntity | PlayerEntity | GoalEntity;

export interface PushState extends GameState {
  map: Grid<boolean>;
  entities: PushEntity[];
  playerId: number;
}

export const starterLevelText = `######
#.@$G#
#..$G#
######
`;
```

We use `PushState` to describe the puzzle at one moment:

- `map` is a `Grid<boolean>` that tells us which cells are walkable floor.
- `entities` lists every piece on the board: the player, the boxes, and the goals.
- `playerId` points to the player in that list, so rules can find the player even after other pieces are added or removed.

A position such as `new Point(2, 1)` means column 2, row 1 on the board. Keeping coordinates in board cells lets us draw the same level at any size or position later.

Every entity has a `type` such as `"box"`, a `pos`, and an `id`. Each `id` must be unique and non-zero in the state. `addEntity` returns the created entity; use its returned `id` when another part of the state needs to refer to that entity. Do not rely on a particular numbering sequence. Even when Rigidity makes copies of entities during a turn, the `id` stays the same, so rules and visuals always refer to the same piece.

The entity list is a discriminated union: each subtype has a literal `type`, so TypeScript can narrow an entity selected by its type. Our map uses simple symbols:

- `#` wall, `.` floor
- `@` player, `+` player on a goal
- `$` box, `*` box on a goal
- `G` goal

Each non-wall character creates one or more entities. We keep that mapping in one helper:

```ts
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
```

`addEntity` appends one piece and gives it a fresh, non-zero `id`. `addTile` decides which pieces a single character represents; boxes also get a numeric `glow` (`1` on a goal, `0` otherwise) that we will animate their tint from later. This keeps the helper focused: it does not care about rows or text—it only knows what one tile means.

Now we need something to read the rows. The parser below walks each line, records whether each cell is walkable, and hands non-wall characters to `addTile`:

```ts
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
```

We store `true` for any non-wall cell and `false` for walls, which gives `map` the row-and-column shape our rules expect. We keep the coordinates while scanning so a typo can be reported with its exact position, and at the end we make sure the level really has a player. Because no real entity has `id = 0`, we can initialize `playerId: 0` to mean “no player seen yet” and check `state.playerId === 0` after parsing to catch a level without a player.
