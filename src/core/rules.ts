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

export type GameEvent = { type: string; [key: string]: unknown };

export interface Rules<L, S extends GameState = GameState> {
  /** Builds the initial state from parsed level data. */
  setup(level: L): S;
  /**
   * Applies one action to a mutable draft of the state.
   * Returns `null` when the action is rejected, otherwise the list of
   * semantic events produced (possibly empty).
   */
  step(draft: S, action: string): GameEvent[] | null;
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
