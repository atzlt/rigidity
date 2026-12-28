import type { Point } from "pixi.js";
import type { Entity, GameState } from "./rules";

/** Finds an entity by its stable id. */
export function entityById<E extends Entity>(
  state: { entities: readonly E[] },
  id: number,
): E | undefined {
  return state.entities.find((entity) => entity.id === id);
}

/** Returns every entity currently occupying a cell. */
export function entitiesAt<E extends Entity>(state: { entities: readonly E[] }, pos: Point): E[] {
  return state.entities.filter((entity) => entity.pos.x === pos.x && entity.pos.y === pos.y);
}

/** Returns the first entity matching a predicate. */
export function findEntity<E extends Entity>(
  state: { entities: readonly E[] },
  predicate: (entity: E) => boolean,
): E | undefined {
  return state.entities.find(predicate);
}

/** Returns all entities matching a predicate. */
export function findEntities<E extends Entity>(
  state: { entities: readonly E[] },
  predicate: (entity: E) => boolean,
): E[] {
  return state.entities.filter(predicate);
}

/** Returns all entities of a given type, narrowing their `type` field. */
export function entitiesOfType<E extends Entity, T extends string>(
  state: { entities: readonly E[] },
  type: T,
): (E & { type: T })[] {
  return state.entities.filter((entity) => entity.type === type) as (E & {
    type: T;
  })[];
}

/** Returns an id greater than every id currently in the list. */
export function nextEntityId(entities: readonly Entity[]): number {
  let max = 0;
  for (const entity of entities) {
    if (entity.id > max) max = entity.id;
  }
  return max + 1;
}

/** Appends an entity with a freshly assigned id and returns the created entity. */
export function addEntity<S extends GameState, E extends Omit<Entity, "id">>(
  state: S,
  entity: E,
): E & { id: number } {
  const created = { ...entity, id: nextEntityId(state.entities) };
  state.entities.push(created);
  return created;
}

/** Removes an entity by id and returns it, or `undefined` when absent. */
export function removeEntity<E extends Entity>(
  state: { entities: E[] },
  id: number,
): E | undefined {
  const index = state.entities.findIndex((entity) => entity.id === id);
  if (index === -1) return undefined;
  return state.entities.splice(index, 1)[0];
}
