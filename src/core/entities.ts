import type { Point } from "pixi.js";
import type { Entity, GameState } from "./rules";

/** Finds the entity whose `id` equals `id`, or returns `undefined`. */
export function entityById<E extends Entity>(
  state: { entities: readonly E[] },
  id: number,
): E | undefined {
  return state.entities.find((entity) => entity.id === id);
}

/** Returns entities whose `pos` equals `pos`, in state order. */
export function entitiesAt<E extends Entity>(state: { entities: readonly E[] }, pos: Point): E[] {
  return state.entities.filter((entity) => entity.pos.x === pos.x && entity.pos.y === pos.y);
}

/** Returns the first entity matching `predicate`, or `undefined`. */
export function findEntity<E extends Entity>(
  state: { entities: readonly E[] },
  predicate: (entity: E) => boolean,
): E | undefined {
  return state.entities.find(predicate);
}

/** Returns all entities matching `predicate`, in state order. */
export function findEntities<E extends Entity>(
  state: { entities: readonly E[] },
  predicate: (entity: E) => boolean,
): E[] {
  return state.entities.filter(predicate);
}

/** Returns entities whose `type` equals `type`, with their `type` field narrowed to `T`. */
export function entitiesOfType<E extends Entity, T extends string>(
  state: { entities: readonly E[] },
  type: T,
): (E & { type: T })[] {
  return state.entities.filter((entity) => entity.type === type) as (E & {
    type: T;
  })[];
}

/** Returns an id greater than every id in `entities`, starting from 1 for an empty list. */
export function nextEntityId(entities: readonly Entity[]): number {
  let max = 0;
  for (const entity of entities) {
    if (entity.id > max) max = entity.id;
  }
  return max + 1;
}

/**
 * Copies `entity`, assigns the next fresh id, appends the copy to
 * `state.entities`, and returns it. `state` is mutated in place.
 */
export function addEntity<S extends GameState, E extends Omit<Entity, "id">>(
  state: S,
  entity: E,
): E & { id: number } {
  const created = { ...entity, id: nextEntityId(state.entities) };
  state.entities.push(created);
  return created;
}

/** Removes the first entity with `id` from `state.entities` in place and returns it, or `undefined` when absent. */
export function removeEntity<E extends Entity>(
  state: { entities: E[] },
  id: number,
): E | undefined {
  const index = state.entities.findIndex((entity) => entity.id === id);
  if (index === -1) return undefined;
  return state.entities.splice(index, 1)[0];
}
