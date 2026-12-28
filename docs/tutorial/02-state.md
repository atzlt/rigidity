# 2. Turn a map into state

Our first step is to parse a textual level into a structural state that our program can operate on. Let's create `src/level.ts`:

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

We use `PushState` to describe the whole puzzle at one moment:

- `map` tells us which cells can be walked on.
- `entities` lists every piece on the board: the player, boxes, and goals.
- `playerId` points to the player in that list, so our rules can find the player even after other pieces are added or removed.

A `Point` such as `new Point(2, 1)` is a board position: column 2, row 1, not a pixel position. Because we keep positions in board cells, we can later draw the same puzzle small, large, or anywhere on screen.

Each entity has a `type` (like `"box"`), a `pos`, and an `id`. Rigidity assigns the id when we add the entity. That id lets a rule say “the box with id 4 moved”, and it lets the drawing of that same box move with it, even when Rigidity copies entity objects during a turn.

Our map uses simple symbols:

- `#` wall, `.` floor
- `@` player, `+` player on a goal
- `$` box, `*` box on a goal
- `G` goal

Some characters describe two things on one cell. `*` means a box is already standing on a goal, so that cell needs both a box and a goal. `+` similarly means the player is standing on a goal. Let's keep the job of creating entities for one character in one helper:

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

We use `addEntity` to append one piece and return it with a new id, and `addTile` calls it for each thing the character represents.

We turn the text rows into the `map` and call `addTile` for every non-wall tile:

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

We turn each row into a `map` row (`false` for walls, `true` for anywhere we can stand). We keep the coordinates so an unknown character reports exactly where the typo is, and we reject a level with no player.

Let's try changing one `G` in `starterLevelText` to `*`. In our finished game, that single cell will contain both a goal and a box.
