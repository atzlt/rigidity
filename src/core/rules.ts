import type { Point } from "pixi.js";

export interface Entity<T extends string = string> {
  id: number;
  type: T;
  pos: Point;
}

/**
 * Base state understood by the framework. Games extend it with arbitrary
 * cloneable data; only `map` and `entities` are read by the framework.
 */
export interface GameState {
  /** Walkable cells (`map[y][x] === true`); ragged rows are allowed. */
  map: boolean[][];
  entities: Entity[];
}

/**
 * An ordered, rule-emitted delta. Deltas describe what an action did rather
 * than what can be inferred by comparing the before and after states.
 */
export interface Delta {
  type: string;
  [key: string]: unknown;
}

/** Conventional delta for moving an entity to a cell; used by the default animator. */
export interface MoveDelta extends Delta {
  type: "move";
  id: number;
  to: Point;
}

export function isMoveDelta(delta: Delta): delta is MoveDelta {
  const to = delta.to as { x?: unknown; y?: unknown } | undefined;
  return (
    delta.type === "move" &&
    typeof delta.id === "number" &&
    typeof to?.x === "number" &&
    typeof to?.y === "number"
  );
}

export interface PropertyChange {
  before: unknown;
  after: unknown;
}

/** Conventional delta for changed non-position entity properties. */
export interface UpdateDelta extends Delta {
  type: "update";
  id: number;
  changes: Record<string, PropertyChange>;
}

export function isUpdateDelta(delta: Delta): delta is UpdateDelta {
  return (
    delta.type === "update" &&
    typeof delta.id === "number" &&
    typeof delta.changes === "object" &&
    delta.changes !== null
  );
}

export interface Rules<L, S extends GameState = GameState> {
  /** Builds the initial state from parsed level data. */
  setup(level: L): S;
  /**
   * Applies one action to a mutable draft of the state.
   * Returns `null` when the action is rejected, otherwise the ordered deltas
   * produced by the action (possibly empty).
   */
  step(draft: S, action: string): Delta[] | null;
  isSolved(state: S): boolean;
  /** Snapshot function; defaults to lodash `cloneDeep`. */
  clone?(state: S): S;
}

export function defineRules<L, S extends GameState>(rules: Rules<L, S>): Rules<L, S> {
  return rules;
}

/** Text representation of a level, used only by editors and hosts. */
export interface LevelFormat<L> {
  parse(text: string): L;
  stringify?(level: L): string;
}
