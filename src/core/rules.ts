import type { GameState } from "./entities";

/**
 * Describes one effect of an accepted action for the presentation. A delta
 * does not change state: `step` mutates its draft, then returns deltas in the
 * order the animator should process them. Return an empty array to accept a
 * state change without requesting a delta-driven effect.
 *
 * The default animator handles `transition`, `spawn`, and `despawn` deltas.
 * Register a motion for other `type` values. A numeric `id` can also enable
 * automatic animation of changed properties with a visual tween binding.
 *
 * @see Rules.step
 * @see Transition
 * @see Motion
 *
 * @example
 * const delta: Delta = { type: "transition", id: player.id, to: { pos: target } };
 * if (isTransitionDelta(delta)) {
 *   delta.id; // number
 *   delta.to; // Record<string, unknown>
 * }
 */
export interface Delta {
  /** Identifies the effect; conventional tags include `transition`, `spawn`, `despawn`, and `update`. */
  type: string;
  [key: string]: unknown;
}

/**
 * Conventional `transition` effect for moving or tweening one entity. Use a
 * {@link TransitionDelta} when typing this shape directly.
 *
 * `id` identifies the entity. `to` maps target property names to their new
 * values: `pos` is a cell coordinate, while numeric properties can animate
 * through matching `EntityVisual.tween` bindings. The default animator moves
 * the entity host when `to.pos` is a point; it does not mutate game state from
 * the delta—the rule must already have updated the draft.
 */
export interface TransitionDelta extends Delta {
  /** Conventional tag that identifies a movement or property transition. */
  type: "transition";
  /** Target entity id. */
  id: number;
  /** Target property values. `pos` is a cell coordinate; other numeric keys are matched to visual `tween` bindings. */
  to: Record<string, unknown>;
}

/**
 * Narrows a generic delta to the conventional transition shape.
 *
 * The guard checks the tag, numeric entity id, and that `to` is a non-null
 * object. It deliberately does not validate individual target properties;
 * callers must check values such as `to.pos.x` before using them.
 */
export function isTransitionDelta(delta: Delta): delta is TransitionDelta {
  return (
    delta.type === "transition" &&
    typeof delta.id === "number" &&
    typeof delta.to === "object" &&
    delta.to !== null
  );
}

/**
 * The two values recorded for one property in an `UpdateDelta`.
 *
 * These values are descriptive snapshots used by custom motions. Rigidity
 * does not apply them to the entity; the game rule owns the actual state
 * mutation.
 */
export interface PropertyChange {
  /** Entity property value before the state change. */
  before: unknown;
  /** Entity property value after the state change. */
  after: unknown;
}

/**
 * Conventional `update` effect for changed non-position properties. Use an
 * {@link UpdateDelta} when typing this shape directly.
 *
 * `changes` maps each property name to its `before` and `after` values. The
 * session derives update deltas from state diffs during undo and reset; rules
 * can also emit this shape for an accepted step. Use `transition` for position
 * changes that should move the entity host.
 */
export interface UpdateDelta extends Delta {
  /** Conventional tag that identifies changed non-position entity properties. */
  type: "update";
  /** Target entity id. */
  id: number;
  /** Changed property names mapped to their before and after values. */
  changes: Record<string, PropertyChange>;
}

/**
 * Narrows a generic delta to the conventional update shape.
 *
 * The guard checks the tag, numeric entity id, and a non-null object in
 * `changes`. It does not validate the entries or require each value to contain
 * both `before` and `after`.
 */
export function isUpdateDelta(delta: Delta): delta is UpdateDelta {
  return (
    delta.type === "update" &&
    typeof delta.id === "number" &&
    typeof delta.changes === "object" &&
    delta.changes !== null
  );
}

/**
 * The rules that update a game's state and decide when it is solved. `step`
 * receives a mutable draft and an action. Return `null` to reject the action;
 * otherwise mutate the draft and return ordered presentation deltas. The
 * session discards rejected drafts and records accepted ones as history.
 * Returning `[]` accepts a state change with no visual effect.
 *
 * Keep rules deterministic and free of presentation state so a saved history
 * can be replayed and tested. `isSolved` runs when a session is created or
 * restored and after each step, undo, and reset. A solved session rejects new
 * steps, but still allows undo and reset. `clone` defaults to `cloneDeep` and
 * can be supplied when the state needs a custom cloning strategy.
 *
 * Use {@link defineRules} to infer the state and action types from the rules object.
 *
 * @see defineRules
 * @see GameState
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
 * } from "@atzlt/rigidity/core";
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
