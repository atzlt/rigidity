import type { Point } from "pixi.js";
import type { Grid } from "./helpers";

/**
 * An object on the game board. Keep its `id` stable while it exists: the
 * runtime uses that identity to preserve its visual across state snapshots.
 * `type` selects the visual definition, and `pos` is its integer cell
 * coordinate. Treat `pos` as a value and assign a new `Point` when moving an
 * entity; an older snapshot may share the existing point.
 *
 * In general an entity should not be created by hand, because the Rigidity
 * requires a globally unique, non-zero id for each entity. Use {@link addEntity}
 * instead.
 *
 * @see addEntity
 */
export interface Entity<T extends string = string> {
  /** Non-zero, unique within the state, and stable across steps; use the id returned by `addEntity`. */
  id: number;
  /** Game-defined entity kind used to select a visual definition. */
  type: T;
  /** Cell coordinate. Treat it as a value and assign a fresh `Point` when moving. */
  pos: Point;
}

/**
 * The minimum shape of a level's state. `map` marks walkable cells and
 * `entities` contains the objects on the board; extend `GameState` with
 * game-specific data such as goals or a move counter.
 *
 * Sessions clone states before rules process an action. Keep state to cloneable
 * data rather than Pixi objects, DOM nodes, functions, or closures. Look
 * entities up by `id` instead of retaining references between turns, and
 * replace values such as `pos` rather than mutating objects shared with an
 * earlier snapshot.
 */
export interface GameState {
  /** Walkable cells indexed as `map[y][x]`; `true` means walkable. Rows may be ragged. */
  map: Grid<boolean>;
  /** Entities in the state. Each `id` must be non-zero and unique. */
  entities: Entity[];
}

/**
 * Finds one entity by its stable id.
 *
 * Use this when a game state stores an entity id separately—for example, a
 * `playerId` field—rather than retaining an entity object across turns. Rules
 * receive cloned state snapshots, so an object reference from an earlier turn
 * is not a reliable way to find the current entity.
 *
 * Returns `undefined` when the id is not present. The search follows
 * `state.entities` order and stops at the first match.
 */
export function entityById<E extends Entity>(
  state: { entities: readonly E[] },
  id: number,
): E | undefined {
  return state.entities.find((entity) => entity.id === id);
}

/**
 * Finds every entity occupying the given cell.
 *
 * Positions are compared by their `x` and `y` coordinates, not by `Point`
 * object identity. The returned array preserves `state.entities` order and is
 * a new array; changing it does not change the state's entity list.
 */
export function entitiesAt<E extends Entity>(state: { entities: readonly E[] }, pos: Point): E[] {
  return state.entities.filter((entity) => entity.pos.x === pos.x && entity.pos.y === pos.y);
}

/**
 * Returns the first entity accepted by `predicate`.
 *
 * The predicate is called in entity-list order and the search stops as soon
 * as it returns `true`. Use this for a single match; use `findEntities` when
 * every matching entity is needed. The state is only read by this helper.
 */
export function findEntity<E extends Entity>(
  state: { entities: readonly E[] },
  predicate: (entity: E) => boolean,
): E | undefined {
  return state.entities.find(predicate);
}

/**
 * Returns all entities accepted by `predicate`.
 *
 * The predicate is called once for each entity in list order. The result is a
 * new array containing the original entity objects from this state snapshot;
 * it does not copy entities or mutate the list.
 */
export function findEntities<E extends Entity>(
  state: { entities: readonly E[] },
  predicate: (entity: E) => boolean,
): E[] {
  return state.entities.filter(predicate);
}

type EntityWithType<E extends Entity, T extends E["type"]> = string extends E["type"]
  ? E & { type: T }
  : Extract<E, { type: T }>;

/**
 * Returns the entities whose `type` matches the requested type.
 *
 * Results preserve state order and contain the same entity objects, not copies.
 * When the state's entities form a union with literal `type` fields, the result
 * is narrowed to the matching member. With a broad `Entity[]`, TypeScript can
 * narrow only the `type` field.
 */
export function entitiesOfType<E extends Entity, T extends E["type"]>(
  state: { entities: readonly E[] },
  type: T,
): EntityWithType<E, T>[] {
  return state.entities.filter((entity) => entity.type === type) as EntityWithType<E, T>[];
}

/**
 * Returns a non-zero id that is unique among the supplied entities.
 *
 * This only calculates an id; it does not reserve it. Add the entity before
 * requesting another id, and use the returned value rather than relying on a
 * particular numbering sequence. Prefer `addEntity` when possible because it
 * assigns and appends in one operation.
 */
function nextEntityId(entities: readonly Entity[]): number {
  let max = 0;
  for (const entity of entities) {
    if (entity.id > max) max = entity.id;
  }
  return max + 1;
}

/**
 * Adds a new entity to a mutable game state.
 *
 * The helper shallow-copies `entity`, assigns a non-zero id that is unique in
 * `state.entities`, appends the copy, and returns that same copy. Use the
 * returned entity or its `id`; do not rely on a particular numbering sequence.
 * The input object is not modified, but the state's entity array is. Nested
 * values such as `pos` are shared with the input, so pass values that are safe
 * to share or copy them yourself.
 *
 * Use this inside `Rules.step` when an accepted action creates an entity. The
 * session already gave the rule a draft, so mutating that draft is safe.
 *
 * @see Entity
 */
export function addEntity<S extends GameState, E extends Omit<Entity, "id">>(
  state: S,
  entity: E,
): E & { id: number } {
  const created = { ...entity, id: nextEntityId(state.entities) };
  state.entities.push(created);
  return created;
}

/**
 * Removes and returns the entity with the requested id.
 *
 * The first matching entry is spliced from `state.entities` in place. The
 * returned value is the same entity object that was in the array; no copy is
 * made. If the id is absent, the list is left unchanged and the result is
 * `undefined`.
 */
export function removeEntity<E extends Entity>(
  state: { entities: E[] },
  id: number,
): E | undefined {
  const index = state.entities.findIndex((entity) => entity.id === id);
  if (index === -1) return undefined;
  return state.entities.splice(index, 1)[0];
}
