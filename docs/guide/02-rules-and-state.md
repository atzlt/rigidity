# 2. Rules, state, and entities

Rules live on the headless side of Rigidity. They decide what an action means, whether it is legal, and how the state changes, without touching Pixi or the DOM. Keeping rules free of drawing code makes them easy to reason about and fast to test.

## State is plain, cloneable data

Every game state extends `GameState` from `@atzlt/rigidity/core`:

```ts
import type { Direction, Entity, GameState, Grid } from "@atzlt/rigidity/core";

type DungeonEntity =
  | Entity<"wall">
  | Entity<"floor">
  | (Entity<"box"> & { fragile: boolean })
  | (Entity<"player"> & { facing: Direction });

interface DungeonState extends GameState {
  map: Grid<boolean>;
  entities: DungeonEntity[];
  playerId: number;
  turn: number;
}
```

`GameState` requires a `map` and an `entities` array. `Entity` requires `id`, `type`, and `pos`; each game can add fields such as `fragile` or `facing`. A union of entities with literal `type` values lets TypeScript narrow an entity to the matching kind.

`Grid<T>` is a read-only two-dimensional array indexed as `grid[y][x]`. For this map, `true` means walkable. Rows may have different lengths; `isWalkable`, `cellAt`, and `inBounds` handle each row's actual width.

Each entity has:

- a numeric `id`, unique within the state and stable across steps;
- a string `type`, used to select the entity's visual definition;
- a `pos` cell position, stored as a Pixi `Point` with integer `x` and `y`;
- any extra fields our rules need, such as a box's counter, a gate's open flag, or a switch's group.

The example's `Direction` type is a union of the four supported move names. It can serve as the game's action type, or be combined with other string actions. The core also provides `DIRECTIONS`, `DIRECTION_VECTOR`, `toVec`, `add`, and `stepPos` for working with these moves.

State has two important constraints:

1. **Plain data only.** No Pixi display objects, DOM nodes, class instances with behavior, functions, or closures. State must survive snapshotting and cloning. A custom `clone` can handle special cases, but plain data is the simplest contract.
2. **Do not rely on object identity across snapshots.** A session clones state before each step. If a rule keeps a reference to an entity in a module variable, that reference will point at an old snapshot or a discarded draft. Keep references in the state (for example `playerId`) and look entities up by `id` during `step`.

`pos` is a Pixi `Point`, used here to store integer cell coordinates. Treat it as a value: assign a fresh point when moving an entity instead of mutating a point that may belong to an earlier snapshot. For example, use `entity.pos = stepPos(entity.pos, direction)`.

## Creating entities and stable `id` values

The core provides helpers for finding, adding, and removing entities. They accept a state with an `entities` array:

| Function                                                                                                                                                                                                                                                                                                                                                                             | What it does                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| `entityById(state, id)`                                                                                                                                                                                                                                                                                                                                                              | Finds an entity by `id`.                                    |
| `entitiesAt(state, pos)`                                                                                                                                                                                                                                                                                                                                                             | Returns all entities occupying a cell.                      |
| `findEntity(state, predicate)`                                                                                                                                                                                                                                                                                                                                                       | First matching entity.                                      |
| `findEntities(state, predicate)`                                                                                                                                                                                                                                                                                                                                                     | All matching entities.                                      |
| `entitiesOfType(state, type)`                                                                                                                                                                                                                                                                                                                                                        | Entities of that type, narrowed to its union member.        |
| `addEntity(state, entityWithoutId)`                                                                                                                                                                                                                                                                                                                                                  | Appends a copy with a unique, non-zero `id` and returns it. |
| `removeEntity(state, id)`                                                                                                                                                                                                                                                                                                                                                            | Removes and returns an entity, or `undefined`.              |
| Each entity needs a non-zero `id` that is unique in the state and stays unchanged while that entity exists. The runtime uses `id` to match entities to their visuals after each turn. `addEntity` returns the created entity; use its returned `id` when another part of the state needs to refer to it, as in this example. Do not rely on the numeric sequence used to assign ids. |

```ts
import { addEntity } from "@atzlt/rigidity/core";

const state: DungeonState = { map, entities: [], playerId: 0, turn: 0 };

for (const point of levelData.walls) addEntity(state, { type: "wall", pos: point.clone() });
for (const point of levelData.boxes) {
  addEntity(state, { type: "box", pos: point.clone(), fragile: false });
}
const player = addEntity(state, {
  type: "player",
  pos: levelData.player.clone(),
  facing: "right",
});
state.playerId = player.id;
```

A rule can add or remove entities during `step`. The runtime creates or destroys their visuals from the before and after states. A `spawn` or `despawn` delta asks the default animator to fade the visual's host container. For reusable pieces, keep the entity in state and hide it through its visual instead of removing it.

## Geometry helpers

The core helpers also provide:

- `samePos(a, b)` for coordinate equality;
- `gridWidth`, `gridHeight`, `cellAt`, `inBounds`, and `isWalkable` for reading maps whose rows may differ in length;
- `maskToPoints(mask)` to return the coordinates of cells whose value is `true`;
- `bfs(options)` to find reachable nodes and shortest paths in an unweighted graph.

Breadth-first search checks nodes by distance from the start. Use `bfs` to find reachable cells or a route with the fewest steps. This example uses coordinate strings as keys so separately created `Point` objects for the same cell count as one position:

```ts
import { Point } from "pixi.js";
import { bfs, isWalkable } from "@atzlt/rigidity/core";

function reachableFrom(state: DungeonState, start: Point) {
  return bfs<Point, string>({
    starts: [start],
    neighbours: (p) => [
      new Point(p.x + 1, p.y),
      new Point(p.x - 1, p.y),
      new Point(p.x, p.y + 1),
      new Point(p.x, p.y - 1),
    ],
    keyOf: (p) => `${p.x},${p.y}`,
    filter: (p) => isWalkable(state.map, p),
  });
}

declare const state: DungeonState;
declare const player: Extract<DungeonEntity, { type: "player" }>;
const result = reachableFrom(state, player.pos);
result.visited.has("3,1"); // whether the cell was reached
result.path("4,1"); // Point[] | null
```

`path(key)` returns a shortest route including its start and target, or `null` if the key was not reached. See [`BFSOptions`](/reference/core/helpers/BFSOptions) for the search inputs and [`BFSResult`](/reference/core/helpers/BFSResult) for the returned values. `bfs` also works on unweighted graphs that are not grids.

## The `Rules` object

A game's `Rules<S, A>` object has a `step` method for actions and an `isSolved` method for completion:

```ts
interface Rules<S extends GameState, A> {
  step(draft: S, action: A): Delta[] | null;
  isSolved(state: S): boolean;
  clone?(state: S): S;
}
```

Pass the object to `defineRules<S, A>(rules)` to have TypeScript check its state and action types. Here, `A` can be `Direction` or a game-defined union such as `Direction | "interact"`. `defineRules` returns the same object; it does not wrap or register the rules.

### Initial state

The rules do not create their own initial state. A host function or text parser constructs an `S` value and passes it to `createSession(rules, initialState)`. We build the initial state from fresh arrays and points, add entities in a deterministic order, record any `id` values the rules need later, and initialize counters and flags. `createSession` clones that state into the first entry of session history, so later host mutations do not affect the session. If constructing the initial state fails because of invalid semantics — a missing player, an unreachable goal — throw before creating the session; callers and the workbench catch those errors and present them to the author.

### `step(draft, action)`

`step` is the heart of a game. It receives a mutable draft of the current state and an action already typed as `A`. Its two possible returns are contractually distinct:

- `null` rejects the action. The draft is discarded by the session; no history, no transition, no animation.
- `Delta[]` accepts the action, possibly with an empty array.

A reliable way to structure `step` is **validate → mutate → describe**:

1. **Validate** everything that can reject the action before trusting any state mutation: bounds, blocked cells, resources, preconditions. Because actions are typed, action-shape validation belongs at external or untyped boundaries, not in `step`.
2. **Mutate** the draft to the accepted end state.
3. **Describe** what changed by returning ordered deltas that match the accepted changes.

```ts
step(draft, action) {
  const player = entityById(draft, draft.playerId);
  if (!player) return null;

  const target = stepPos(player.pos, action);
  if (!isWalkable(draft.map, target)) return null; // validate destination

  const box = entitiesOfType(draft, "box").find((b) => samePos(b.pos, target));
  const deltas: Delta[] = [{ type: "transition", id: player.id, to: { pos: target } }];

  if (box) {
    const beyond = stepPos(target, action);
    if (!isWalkable(draft.map, beyond)) return null; // validate push
    if (entitiesOfType(draft, "box").some((b) => samePos(b.pos, beyond))) return null;

    box.pos = beyond;
    deltas.push({ type: "transition", id: box.id, to: { pos: beyond } });
  }

  player.pos = target;
  return deltas;
}
```

Even though the session discards the draft on `null`, keeping all validation before mutation makes the rule easier to reason about and avoids accidental shared-reference mutations (for example, modifying a nested array that another object still points to). If validation depends on state mutated earlier in the same step, that is fine as long as it is local to the draft.

`step` should be deterministic: the same state and action must produce the same state and deltas. Avoid randomness, time, DOM reads, or mutating module-level caches in `step`. Randomness can be a host input, but for replayable puzzle games determinism is valuable for tests and undo.

Returning an empty delta array is legal: the action is accepted and history records it, but the animator has no delta to work from. Use it for actions whose changed state is read by a custom layer, or handle the transition with a custom animator. If an entity changes position or a bound property, emit the matching delta or add a motion that handles it; the animator determines the final visual and host state for the next turn.

### `isSolved(state)`

`isSolved` is a pure predicate over a state snapshot. It is called when a session is created or restored, after every accepted dispatch, and after undo and reset. Keep it cheap and deterministic. The runtime reads completion through `session.status`; it does not know the game's win condition. A level is complete when this function says so. Remember that undo from a solved state or reset can make the session unsolved again, and that `dispatch` is refused while status is solved.

### `clone(state)` (optional)

The default snapshot function is lodash `cloneDeep`. It handles plain objects, arrays, maps if configured, and Pixi `Point` instances used in state. Provide `clone` if our state contains custom data that needs explicit copying or if we want a faster specialized snapshot:

```ts
const rules = defineRules<MyState, MyAction>({
  step(draft, action) {
    /* ... */
  },
  isSolved(state) {
    /* ... */
  },
  clone(state) {
    return {
      ...state,
      map: state.map.map((row) => [...row]),
      entities: state.entities.map((e) => ({ ...e, pos: e.pos.clone() })),
    };
  },
});
```

The session treats `before`, `after`, and stored history snapshots as immutable after they are recorded; `clone` is what lets it store them while rules mutate a separate draft.

## Actions are game-defined and typed

The action type `A` is a generic parameter threaded through `Rules<S, A>`, `Session<S, A>`, `Transition<S, A>`, `Presentation<S, A>`, `Game<S, A>`, runtime `dispatch(action: A)`, and `InputBindings<A>`. The core has no fixed action vocabulary and no `action: string`: grid games can use the provided `Direction` helpers or define their own union (for example `Direction | "interact" | "undo-last"`).

We treat the action union as our own API. `step` narrows `action` with normal TypeScript switching or checks. Hosts map keyboard keys explicitly to typed actions in `Presentation.input`; there are no implicit defaults. If an untrusted external source supplies action values, validate them at that boundary before calling `session.dispatch` or `runtime.dispatch`.

## Testing rules without rendering

Rule tests should not need Pixi, a DOM, or an animation loop:

```ts
const session = createSession(rules, initialState);

expect(session.status).toBe("unsolved");

const transition = session.dispatch("right");
expect(transition).not.toBeNull();
expect(transition?.deltas).toHaveLength(2);

expect(session.state).toEqual(transition?.after);
expect(session.canUndo).toBe(true);

expect(session.dispatch("left")).not.toBeNull();
expect(session.historyLength).toBe(2);
```

Useful things to test for any rule set:

- **Initial state:** expected entity count, types, positions, unique `id` values, map copy.
- **Accepted actions:** after-state assertions and the ordered delta list.
- **Rejected actions:** return `null`, state unchanged, history length unchanged.
- **Solved detection:** still unsolved after partial progress, solved after the final action, and `dispatch` refused once solved.
- **Undo/reset:** restored positions and properties, status recomputation, reset-inclusive history, diff-derived deltas.
- **Restoration:** `restoreSession(rules, savedHistory)` restores the current state, undo stack, and recomputed status.
- **Edge cases:** blocked pushes, missing entities, out-of-bounds directions, multi-entity interactions.

For a larger test suite, build small helper initial states instead of using one large starter level; state is plain objects, so tests can construct it directly or parse short ASCII strings.

## Things to watch for

- **Sharing mutable data between initial states.** Build fresh map arrays and points for each initial state; `createSession` clones what it receives, but two sessions must not share nested objects that the host later mutates.
- **Creating `id` values by hand and colliding.** Use `addEntity` and its returned entity.
- **Storing entity object references in module scope.** They point at old snapshots after the first dispatch. Store `id` values and look up entities in the draft.
- **Doing rendering work in `step`.** Rules must stay headless and deterministic. Presentation belongs in entity visuals, layers, and animators.
- **Returning deltas that do not reflect the state change.** For a `step`, the after-state is authoritative, while the animator uses deltas to present the change. Emit a `transition` for each moved entity or provide equivalent movement in a registered motion; the animator's final host position is the position used for the next turn.
- **Assuming `isSolved` only gets called after movement.** It runs after session creation or restoration, every accepted action, undo, and reset; it should not depend on a particular previous state or side effects.
