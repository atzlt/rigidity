import type { Point } from "pixi.js";
import type { Entity, GameState } from "./rules";

export function entityById<E extends Entity>(
  state: { entities: readonly E[] },
  id: number,
): E | undefined {
  return state.entities.find((entity) => entity.id === id);
}

export function entitiesAt<E extends Entity>(
  state: { entities: readonly E[] },
  pos: Point,
): E[] {
  return state.entities.filter((entity) => entity.pos.x === pos.x && entity.pos.y === pos.y);
}

export function findEntity<E extends Entity>(
  state: { entities: readonly E[] },
  predicate: (entity: E) => boolean,
): E | undefined {
  return state.entities.find(predicate);
}

export function findEntities<E extends Entity>(
  state: { entities: readonly E[] },
  predicate: (entity: E) => boolean,
): E[] {
  return state.entities.filter(predicate);
}

export function entitiesOfType<E extends Entity, T extends string>(
  state: { entities: readonly E[] },
  type: T,
): (E & { type: T })[] {
  return state.entities.filter((entity) => entity.type === type) as (E & { type: T })[];
}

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
  state.entities.push(created as unknown as Entity);
  return created;
}

export function removeEntity<E extends Entity>(
  state: { entities: E[] },
  id: number,
): E | undefined {
  const index = state.entities.findIndex((entity) => entity.id === id);
  if (index === -1) return undefined;
  return state.entities.splice(index, 1)[0];
}
