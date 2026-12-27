import { isEqual } from "lodash";
import type { Entity } from "./rules";

export interface EntityDiff {
  added: Entity[];
  removed: Entity[];
  moved: { before: Entity; after: Entity }[];
  updated: Entity[];
}

function sameExceptPosition(a: Entity, b: Entity): boolean {
  const aRecord = a as unknown as Record<string, unknown>;
  const bRecord = b as unknown as Record<string, unknown>;
  const aKeys = Object.keys(aRecord).filter((key) => key !== "pos");
  const bKeys = Object.keys(bRecord).filter((key) => key !== "pos");
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (!Object.hasOwn(bRecord, key)) return false;
    if (!isEqual(aRecord[key], bRecord[key])) return false;
  }
  return true;
}

/** Computes entity-level changes between two states. */
export function diffEntities(before: readonly Entity[], after: readonly Entity[]): EntityDiff {
  const beforeById = new Map(before.map((entity) => [entity.id, entity]));
  const afterById = new Map(after.map((entity) => [entity.id, entity]));
  const diff: EntityDiff = { added: [], removed: [], moved: [], updated: [] };

  for (const entity of after) {
    const previous = beforeById.get(entity.id);
    if (!previous) {
      diff.added.push(entity);
      continue;
    }
    if (previous.pos.x !== entity.pos.x || previous.pos.y !== entity.pos.y) {
      diff.moved.push({ before: previous, after: entity });
    }
    if (!sameExceptPosition(previous, entity)) {
      diff.updated.push(entity);
    }
  }

  for (const entity of before) {
    if (!afterById.has(entity.id)) diff.removed.push(entity);
  }

  return diff;
}
