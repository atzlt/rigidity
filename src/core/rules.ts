import type { Point } from "pixi.js";
import type { Grid } from "./helpers";

/** A live object in a level state, with a stable numeric id and cell position. */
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
  map: Grid<boolean>;
  entities: Entity[];
}

/**
 * An ordered delta describing an action's effect. Deltas are plain tagged
 * objects; tags and payload fields are game-defined.
 */
export interface Delta {
  type: string;
  [key: string]: unknown;
}

/**
 * Conventional generic transition delta. `to` maps entity properties to their
 * target values; `pos` is in cell coordinates and any other key can be tweened
 * by a view binding declared with `EntityView.tween`.
 */
export interface TransitionDelta extends Delta {
  type: "transition";
  id: number;
  to: Record<string, unknown>;
}

/** Type guard for conventional `transition` deltas. */
export function isTransitionDelta(delta: Delta): delta is TransitionDelta {
  return (
    delta.type === "transition" &&
    typeof delta.id === "number" &&
    typeof delta.to === "object" &&
    delta.to !== null
  );
}

/** The previous and next value of one entity property. */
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

/** Type guard for conventional `update` deltas. */
export function isUpdateDelta(delta: Delta): delta is UpdateDelta {
  return (
    delta.type === "update" &&
    typeof delta.id === "number" &&
    typeof delta.changes === "object" &&
    delta.changes !== null
  );
}

/**
 * The logical rules of one game over its state type `S`. Rules mutate only
 * the draft passed to `step`.
 */
export interface Rules<S extends GameState, A> {
  /**
   * Applies one action to a mutable draft of the state.
   * Returns `null` when the action is rejected, otherwise the ordered deltas
   * produced by the action (possibly empty).
   */
  step(draft: S, action: A): Delta[] | null;
  /** Returns true when the level is complete and no further actions are accepted. */
  isSolved(state: S): boolean;
  /** Snapshot function; defaults to lodash `cloneDeep`. */
  clone?(state: S): S;
}

/**
 * Identity helper that gives a typed `Rules` object without changing its runtime value.
 * @param rules The rules implementation.
 */
export function defineRules<S extends GameState, A>(rules: Rules<S, A>): Rules<S, A> {
  return rules;
}
