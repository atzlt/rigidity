# 2. Rules, state, and entities

Rules live on the headless side of Rigidity. They decide what an action means, whether it is legal, and how the state changes, without touching Pixi or the DOM. That keeps the logic easy to reason about and fast to test.

## State is plain, cloneable data

Every game state extends `GameState`:

```ts
import type { Grid } from "rigidity/core";

interface Entity<T extends string = string> {
  id: number;
  type: T;
  pos: Point;
}

interface GameState {
  map: Grid<boolean>; // map[y][x] === true for walkable cells
  entities: Entity[];
}
```

`Grid<T>` is a read-only two-dimensional array indexed as `grid[y][x]`. `map` uses `Grid<boolean>`, where `true` means walkable. Rows may be ragged; helpers like `isWalkable`, `cellAt`, and `inBounds` handle row lengths and out-of-range coordinates safely. The built-in board layer draws floor cells and grid lines from this map using the current projection, redrawing from state in its `update` and `layout` hooks.

`entities` holds live objects. Each entity has:

- a numeric `id`, unique within the state and stable across steps;
- a string `type`, used to pick an entity visual definition;
- a `pos` cell position (`Point` with integer `x`/`y`);
- any extra fields our rules need, such as a box's counter, a gate's open flag, or a switch's group.

Games extend the base state normally:

```ts
interface DungeonState extends GameState {
  entities: DungeonEntity[];
  playerId: number;
  turn: number;
}

type DungeonEntity =
  | Entity<"wall">
  | Entity<"floor">
  | (Entity<"box"> & { fragile: boolean })
  | (Entity<"player"> & { facing: Direction });
```

Two constraints matter:

1. **Plain data only.** No Pixi display objects, DOM nodes, class instances with behavior, functions, or closures. State must survive snapshotting and cloning; a custom `clone` can handle special cases, but plain data is the simplest contract.
2. **Do not rely on object identity across snapshots.** `Session` clones state before each step. If a rule keeps a reference to an entity in a module variable, that reference will be stale or point at a discarded draft. Keep references in the state (for example `playerId`) and look entities up by `id` during `step`.

`pos` is technically a Pixi `Point` instance, but we treat it as a value. Never mutate a `Point` that might belong to a shared initial state object or a before-state snapshot; assign a fresh `Point` when moving an entity (`entity.pos = stepPos(entity.pos, direction)` or `target.clone()`).

## Creating entities and stable `id` values

The core package provides helpers for the common entity operations. They accept any object with an `entities` array, so they work with our extended state without casts.

| Function                            | What it does                                            |
| ----------------------------------- | ------------------------------------------------------- |
| `entityById(state, id)`             | Finds an entity by `id`.                                |
| `entitiesAt(state, pos)`            | Returns all entities occupying a cell.                  |
| `findEntity(state, predicate)`      | First matching entity.                                  |
| `findEntities(state, predicate)`    | All matching entities.                                  |
| `entitiesOfType(state, type)`       | Entities of a type, with the `type` field narrowed.     |
| `addEntity(state, entityWithoutId)` | Appends a copy with the next fresh `id` and returns it. |
| `removeEntity(state, id)`           | Removes and returns an entity, or `undefined`.          |
| `nextEntityId(entities)`            | Computes a fresh `id` without adding an entity.         |

Rigidity assigns `id` values when the initial state is built. `addEntity` uses `nextEntityId`, which picks `max(id) + 1` starting from 1, so real ids are never `0` and `0` can serve as a “not assigned yet” sentinel. Each `id` must be stable and unique; the runtime matches entity visuals to entities by `id` on every transition. If we assign `id` values manually, we keep the same guarantee.

```ts
const state: DungeonState = { map, entities: [], playerId: 0, turn: 0 };

for (const point of levelData.walls) addEntity(state, { type: "wall", pos: point.clone() });
for (const point of levelData.boxes)
  addEntity(state, { type: "box", pos: point.clone(), fragile: false });
const player = addEntity(state, {
  type: "player",
  pos: levelData.player.clone(),
  facing: "right",
});
state.playerId = player.id;
```

A rule may add or remove entities during `step`, not just at initialization. When an entity is added in a step, the runtime creates an entity visual for it during reconcile at its after-state position, and the default animator can fade its host in if a `spawn` delta is emitted. When an entity is removed, its visual remains visible until finalize and can fade out if a `despawn` delta is emitted. For a game that keeps a fixed cast of entities for a whole level (goals, reusable boxes), it is often simpler to keep them in state and hide them through a visual's `visible`, alpha, or texture function instead of deleting and re-adding them; see [chapter 7](./07-entity-views.md).

## Geometry helpers

Cell logic should not be trapped in ad-hoc coordinate arithmetic. The helpers module provides:

- `Direction` = `"up" | "down" | "left" | "right"`, `DIRECTIONS`, and `DIRECTION_VECTOR`.
- `toVec(direction)` for a fresh unit `Point`, and `add(a, b)`, `stepPos(pos, direction)` for movement.
- `samePos(a, b)` for coordinate equality.
- `gridWidth`, `gridHeight`, `cellAt`, `inBounds`, `isWalkable` for safely reading ragged maps.
- `maskToPoints(mask)` to turn a boolean grid into the cells that are true — useful for layer drawing, reachability, and initialization.
- `bfs(options)` for generic breadth-first traversal and shortest paths.

A `bfs` call needs a start node list, a neighbour function, a key function to deduplicate nodes, an optional filter, and an optional early-exit predicate. For a grid map, a node can simply be a `Point` and the key a string or numeric encoding:

```ts
import { Point } from "pixi.js";
import { bfs, isWalkable } from "rigidity/core";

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

const result = reachableFrom(state, player.pos);
result.found.get("3,1"); // Point or undefined
result.path("4,1"); // Node[] | null, shortest path from any start
```

`bfs` visits starts even if a filter would reject them, records every accepted node in `found` and `visited`, and reconstructs shortest paths from first discovery. It is generic, not tied to grids; a game can use it for graph-like state too.

## The `Rules` object

A game defines one object implementing `Rules<S, A>`, where `A` is the game's action type:

```ts
interface Rules<S extends GameState, A> {
  step(draft: S, action: A): Delta[] | null;
  isSolved(state: S): boolean;
  clone?(state: S): S;
}
```

`defineRules<S, A>(rules)` is an identity helper for type inference. For example, `defineRules<PushState, Direction>({...})` or `defineRules<MyState, Direction | "interact">({...})`. There is no base class or rule registry: a game with a large rule set can split validation, movement, and effect generation into ordinary helper modules and call them from `step`.

### Initial state

The rules do not create their own initial state. A host function or text parser constructs an `S` value and passes it to `createSession(rules, initialState)`:

```ts
const initialState: DungeonState = { map, entities: [], playerId: 0, turn: 0 };
for (const point of levelData.walls) addEntity(initialState, { type: "wall", pos: point.clone() });
for (const point of levelData.boxes) {
  addEntity(initialState, { type: "box", pos: point.clone(), fragile: false });
}
const player = addEntity(initialState, { type: "player", pos: levelData.player.clone() });
initialState.playerId = player.id;
```

We build the initial state from fresh arrays and points, add entities in a deterministic order, record any `id` values the rules need later, and initialize counters and flags. `createSession` clones that state into the first entry of `session.history`, which is also `session.initial` and, until the first step or reset, `session.state`, so later host mutations do not affect the session. If constructing the initial state fails because of invalid semantics (a missing player, an unreachable goal), throw before creating the session; callers and the workbench catch those errors and present them to the author.

### `step(draft, action)`

`step` is the heart of a game. It receives a mutable draft of the current state and an action already typed as `A`. Its two possible returns are contractually distinct:

- `null` — reject the action. The draft is discarded by the session; no history, no transition, no animation.
- `Delta[]` — accept the action, possibly with an empty array.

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

Even though the session discards the draft on `null`, keeping all validation before mutation makes the rule easier to reason about and avoids accidental shared-reference mutations (for example modifying a nested array that another object still points to). If validation depends on state mutated earlier in the same step, that is fine as long as it is local to the draft.

`step` should be deterministic: the same state and action must produce the same state and deltas. Avoid randomness, time, DOM reads, or mutating module-level caches in `step`. Randomness can be a host input, but for replayable puzzle games determinism is valuable for tests and undo.

Returning an empty delta array is legal: the action is accepted and history records it, but the runtime has nothing to animate from those deltas. Use it for actions that only change state the presentation reads through a layer's `update`, a custom motion, or a fresh runtime mount. If an entity changes position or a bound property, emit the matching delta (or handle it in a motion); the runtime does not move or restyle survivors at finalize on its own.

### `isSolved(state)`

`isSolved` is a pure predicate over a state snapshot. It is called:

- when a session is created or restored;
- after every accepted dispatch;
- after undo and reset.

Keep it cheap and deterministic. The runtime reads completion through `session.status`; it does not know the game's win condition. A level is complete when this function says so. Remember that undo from a solved state or reset can make the session unsolved again, and that `dispatch` is refused while status is solved.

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

The session treats `before`, `after`, and stored history snapshots as immutable after they are recorded; `clone` is what lets it safely store them while rules mutate a separate draft.

## Actions are game-defined and typed

The action type `A` is a generic parameter threaded through `Rules<S, A>`, `Session<S, A>`, `Transition<S, A>`, `Presentation<S, A>`, `Game<S, A>`, runtime `dispatch(action: A)`, and `InputBindings<A>`. The core has no fixed action vocabulary and no `action: string`; grid games can use the provided `Direction` helpers (`Direction`, `DIRECTION_VECTOR`, `stepPos`, `toVec`) or define their own union (for example `Direction | "interact" | "undo-last"`).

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

## Common mistakes

- **Sharing mutable data between initial states.** Build fresh map arrays and points for each initial state; `createSession` clones what it receives, but two sessions must not share nested objects that the host later mutates.
- **Creating `id` values by hand and colliding.** Use `addEntity` or `nextEntityId`.
- **Storing entity object references in module scope.** They point at old snapshots after the first dispatch. Store `id` values and look up entities in the draft.
- **Doing rendering work in `step`.** Rules must stay headless and deterministic. Presentation belongs in entity visuals, layers, and animators.
- **Returning deltas that do not reflect the state change.** For a `step`, the state after `step` is authoritative, but visuals only move or change through deltas, tween bindings, and motions. If a moved entity has no matching delta or motion, its host stays at its previous position; the runtime does not snap survivors. Emit deltas deliberately.
- **Assuming `isSolved` only gets called after movement.** It runs after session creation or restoration, every accepted action, undo, and reset; it should not depend on a particular previous state or side effects.
