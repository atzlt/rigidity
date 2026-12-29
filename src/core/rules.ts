import type { Point } from "pixi.js";
import type { Grid } from "./helpers";

/** A live object in a level state. */
export interface Entity<T extends string = string> {
  /** Unique within a state and stable across steps; assigned by `addEntity` or `nextEntityId`. */
  id: number;
  /** Game-defined entity kind used to select a visual definition. */
  type: T;
  /** Cell coordinate. Treat it as a value and assign a fresh `Point` when moving. */
  pos: Point;
}

/**
 * Base state consumed by the framework. Games extend it with arbitrary
 * cloneable data; the framework only reads `map` and `entities`.
 *
 * State must be plain data that survives snapshotting and cloning: no Pixi
 * display objects, DOM nodes, functions, or closures. `Session` clones the
 * initial state before each step, so rules should look entities up by `id`
 * rather than retaining object references across steps.
 */
export interface GameState {
  /** Walkable cells indexed as `map[y][x]`; `true` means walkable. Rows may be ragged. */
  map: Grid<boolean>;
  /** Entities in the state. Each `id` must be unique. */
  entities: Entity[];
}

/**
 * One ordered effect returned by `Rules.step`. Deltas are plain tagged objects
 * with game-defined tags and payload fields; they describe what happened
 * rather than diffing state.
 *
 * A delta is not a state patch and is never required to change state: rules
 * mutate the draft directly and return deltas separately. List order is
 * presentation order. The default animator handles `transition`, `spawn`, and
 * `despawn`; other tags are ignored unless a registered motion handles them,
 * although any delta with a numeric `id` still triggers automatic tween
 * bindings for changed numeric properties. Treat returned deltas as immutable.
 *
 * @example
 * const delta: Delta = { type: "transition", id: player.id, to: { pos: target } };
 * if (isTransitionDelta(delta)) {
 *   delta.id; // number
 *   delta.to; // Record<string, unknown>
 * }
 */
export interface Delta {
  type: string;
  [key: string]: unknown;
}

/**
 * Conventional delta for moving an entity or tweening its properties. `to`
 * maps entity property names to target values: `pos` is a cell coordinate, and
 * any other numeric key can be tweened through a matching `EntityVisual.tween`
 * binding.
 */
export interface TransitionDelta extends Delta {
  type: "transition";
  /** Target entity id. */
  id: number;
  /** Target property values. `pos` is a cell coordinate; other numeric keys are matched to visual `tween` bindings. */
  to: Record<string, unknown>;
}

/** Checks for `type: "transition"`, a numeric `id`, and a non-null object `to`; it does not validate individual targets. */
export function isTransitionDelta(delta: Delta): delta is TransitionDelta {
  return (
    delta.type === "transition" &&
    typeof delta.id === "number" &&
    typeof delta.to === "object" &&
    delta.to !== null
  );
}

/** Value of one entity property before and after a state change. */
export interface PropertyChange {
  before: unknown;
  after: unknown;
}

/**
 * Conventional delta reporting changed non-position entity properties. Undo
 * and reset derive it from state diffs; rules may also emit it for changes not
 * covered by `transition`.
 */
export interface UpdateDelta extends Delta {
  type: "update";
  /** Target entity id. */
  id: number;
  /** Changed property names mapped to their before and after values. */
  changes: Record<string, PropertyChange>;
}

/** Checks for `type: "update"`, a numeric `id`, and a non-null object `changes`. */
export function isUpdateDelta(delta: Delta): delta is UpdateDelta {
  return (
    delta.type === "update" &&
    typeof delta.id === "number" &&
    typeof delta.changes === "object" &&
    delta.changes !== null
  );
}

/**
 * Logical rules for one game. `step` receives a mutable clone of the current
 * state and mutates only that draft; `isSolved` is a pure predicate over a
 * state snapshot.
 *
 * A rules object is a plain, stateless implementation. `step` validates the
 * action against the draft, mutates the draft only when accepting, and returns
 * the ordered deltas describing the accepted change. Returning `null` rejects
 * the action: the draft is discarded and no history, transition, or animation
 * is produced. Returning an empty array accepts the action with no animated
 * effects. Keep `step` deterministic so undo, replay, and tests are reliable;
 * random values, time, DOM reads, and mutable module-level caches do not belong
 * in it.
 *
 * `isSolved` is called on session creation and restoration, after each
 * accepted dispatch, and after undo and reset. While it returns true the
 * session refuses further dispatch, but undo and reset remain available.
 * `clone` is used for the initial snapshot, each step draft, and restored
 * snapshots; it defaults to lodash `cloneDeep`.
 *
 * Create instances with `defineRules`, which infers both generic parameters
 * from the implementation object; the result is consumed by `createSession`,
 * `restoreSession`, and `Game`.
 *
 * @see defineRules
 */
export interface Rules<S extends GameState, A> {
  /**
   * Applies one typed action to a mutable draft of the state. Returns `null` to
   * reject the action with no history entry or transition; otherwise mutates
   * `draft` to the accepted end state and returns the ordered deltas describing
   * the change (possibly empty). Validate before mutating so a late failure
   * cannot leave a half-applied draft; the session discards drafts on `null`,
   * but keeping validation first makes rules easier to read and test.
   */
  step(draft: S, action: A): Delta[] | null;
  /**
   * Returns whether the state is complete. Called on session creation and
   * restoration, after every accepted step, and after undo and reset. A solved
   * session rejects further dispatch, while undo and reset remain available
   * and may make the session unsolved again.
   */
  isSolved(state: S): boolean;
  /**
   * Produces an independent snapshot for storage and drafts. Defaults to lodash
   * `cloneDeep`, which handles plain objects, arrays, and Pixi `Point`
   * instances. Provide a custom clone for non-plain cloneable data or when a
   * faster specialized copy is useful; returned snapshots must not share
   * mutable containers with the source.
   */
  clone?(state: S): S;
}

/**
 * Creates a `Rules<S, A>` from an implementation object, returning `rules`
 * unchanged while inferring `S` and `A` from the object's methods. The result
 * is the rules object accepted by `createSession`, `restoreSession`, and
 * `Game`. This is the preferred way to define rules; there is no base class or
 * rule registry.
 *
 * @see Rules
 * @example
 * import {
 *   defineRules,
 *   entitiesOfType,
 *   entityById,
 *   isWalkable,
 *   samePos,
 *   stepPos,
 *   type Direction,
 * } from "rigidity/core";
 *
 * const pushRules = defineRules<PushState, Direction>({
 *   step(draft, direction) {
 *     const player = entityById(draft, draft.playerId);
 *     if (!player) return null;
 *     const target = stepPos(player.pos, direction);
 *     if (!isWalkable(draft.map, target)) return null;
 *     player.pos = target;
 *     return [{ type: "transition", id: player.id, to: { pos: target } }];
 *   },
 *   isSolved(state) {
 *     const goals = entitiesOfType(state, "goal");
 *     return entitiesOfType(state, "box").every((box) =>
 *       goals.some((goal) => samePos(box.pos, goal.pos)),
 *     );
 *   },
 * });
 */
export function defineRules<S extends GameState, A>(rules: Rules<S, A>): Rules<S, A> {
  return rules;
}
