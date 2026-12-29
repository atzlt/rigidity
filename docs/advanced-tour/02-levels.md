# 2. Give every level its own state

Each room in the advanced example is a level of its own. A level has one `LevelState` and, while it is on screen, its own session and runtime. The host game decides which level is active. Keeping levels separate means room rules never need to know about another room, and each room starts from its own initial state.

Let’s look at `examples/advanced/level.ts`:

```ts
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
```

The imports for this file are `Direction`, `Entity`, and `GameState` from `@atzlt/rigidity/core`.

Compared with the push puzzle, the state has one extra field: `colors`. Each walkable cell stores a color number as well as its walkable flag in `map`. The state describes only the active room, while the host controller tracks which level is mounted. A portal entity carries `toLevel`, so stepping on it tells the host which room to mount next.

## Two room templates

The two room patterns are parsed once when the module loads. Parsing uses the same character-by-character approach as the first tutorial, with one addition: each tile records a color from `TILE_COLORS`. Each room assigns its entities unique, non-zero ids. Since each room runs in its own runtime, ids only need to be unique within that room.

When the parser sees `P`, it creates a portal whose target follows the pattern order:

```ts
const portal: PortalEntity = {
  id: nextId++,
  type: "portal",
  pos: new Point(x, y),
  toLevel: (levelIndex + 1) % LEVEL_TEXTS.length,
};
```

The parsed `LEVELS` entries are read-only templates. `createLevelState` builds a fresh state for one level whenever the host mounts or resets it:

```ts
export const LEVELS: LevelTemplate[] = LEVEL_TEXTS.map((text, levelIndex) =>
  parseLevelText(text, levelIndex),
);

export function createLevelState(levelId: number): LevelState {
  const template = LEVELS[levelId];
  if (!template) throw new Error(`Unknown level ${levelId}`);
  return cloneDeep(template);
}
```

`cloneDeep` copies the rows, colors, entities, and `Point` positions as independent objects. That matters because each initial state becomes the first entry of a session history, and rules mutate cloned drafts as the history grows: if a state shared the template’s rows or entities directly, moving the player could change the template or an older history entry. Deep cloning keeps every level state independent, whether it is a pristine starting room or a state restored from a saved history, and it stays correct if `LevelState` gains another nested field.
