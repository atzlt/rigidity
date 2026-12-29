import { cloneDeep, isEqual } from "lodash";
import type { Delta, GameState, PropertyChange, Rules } from "./rules";

/** Completion status of a session. */
export type SessionStatus = "unsolved" | "solved";
/** The three kinds of state transitions a session can produce. */
export type TransitionKind = "step" | "undo" | "reset";
/**
 * Ordered state snapshots of one level from its initial state to its current
 * state. The last entry is the current state; earlier entries form the undo
 * stack. Reset entries are ordinary entries, so a reset adds one more snapshot
 * and can itself be undone. Treat every snapshot as read-only.
 *
 * `Session.history` exposes the session's live array, so clone it before
 * storing an independent checkpoint. Pass a saved history to `restoreSession`
 * or the runtime's `history` option to rebuild a session with its current
 * state and undo stack intact. A history passed for restoration must contain
 * at least one snapshot; an empty array throws.
 */
export type SessionHistory<S extends GameState> = readonly S[];

/**
 * One accepted state change. `before` and `after` are the state snapshots on
 * either side of the change. For `step`, `deltas` are the rule's ordered
 * effect list and `action` is the dispatched action; for `undo` and `reset`,
 * `deltas` are derived by diffing the two states and `action` is absent.
 *
 * Transitions are produced by `Session.dispatch`, `Session.undo`, and
 * `Session.reset`; callers inspect them rather than constructing their own.
 */
export interface Transition<S extends GameState, A> {
  /** What caused the change: a dispatched action, an undo, or a reset. */
  kind: TransitionKind;
  /** The dispatched action for `step` transitions; absent for `undo` and `reset`. */
  action?: A;
  /** State snapshot before the change. Treat it as immutable. */
  before: S;
  /** State snapshot after the change. Treat it as immutable. */
  after: S;
  /** Ordered effects for presentation: rule-emitted for `step`, diff-derived for `undo` and `reset`. */
  deltas: Delta[];
}

function defaultClone<S>(state: S): S {
  return cloneDeep(state);
}

function changedProperties(before: object, after: object): Record<string, PropertyChange> | null {
  const previous = before as Record<string, unknown>;
  const next = after as Record<string, unknown>;
  const keys = new Set([...Object.keys(previous), ...Object.keys(next)]);
  const changes: Record<string, PropertyChange> = {};
  let hasChanges = false;
  for (const key of keys) {
    if (key === "id" || key === "pos") continue;
    if (
      Object.hasOwn(previous, key) !== Object.hasOwn(next, key) ||
      !isEqual(previous[key], next[key])
    ) {
      changes[key] = { before: previous[key], after: next[key] };
      hasChanges = true;
    }
  }
  return hasChanges ? changes : null;
}

/**
 * Derives deltas for undo and reset from the before/after states. Iterates
 * `after.entities` for spawns, moves, and changed non-position properties,
 * then `before.entities` for despawns.
 */
function stateDeltas<S extends GameState>(before: S, after: S): Delta[] {
  const beforeById = new Map(before.entities.map((entity) => [entity.id, entity]));
  const afterById = new Map(after.entities.map((entity) => [entity.id, entity]));
  const deltas: Delta[] = [];

  for (const entity of after.entities) {
    const previous = beforeById.get(entity.id);
    if (!previous) {
      deltas.push({ type: "spawn", id: entity.id });
      continue;
    }
    if (previous.pos.x !== entity.pos.x || previous.pos.y !== entity.pos.y) {
      deltas.push({ type: "transition", id: entity.id, to: { pos: entity.pos } });
    }
    const changes = changedProperties(previous, entity);
    if (changes) deltas.push({ type: "update", id: entity.id, changes });
  }

  for (const entity of before.entities) {
    if (!afterById.has(entity.id)) deltas.push({ type: "despawn", id: entity.id });
  }

  return deltas;
}

/**
 * Headless state machine for one level. Keeps one non-empty array of state
 * snapshots from initial to current, exposed as `history`, while `rules` stays
 * separate. `dispatch`, `undo`, and `reset` update that history synchronously
 * and return a `Transition` describing the change; the solved flag is
 * recomputed from the current state after each change. Sessions never run
 * animation, hooks, or visuals—`GameRuntime` consumes transitions for that.
 *
 * The history starts with a single cloned snapshot, so a fresh session has
 * `history.length === 1`, `historyLength === 0`, and `canUndo === false`.
 * An accepted step appends its draft; undo pops the current state; reset
 * appends a fresh clone of `initial` without clearing earlier entries. Each
 * appended reset entry is undoable like any other state change.
 *
 * `dispatch` returns `null` when the session is solved or `rules.step` rejects
 * the action; rejected actions leave history and status untouched. `undo`
 * returns `null` only when the initial state is the sole entry. `reset` always
 * produces a transition and appends a history entry.
 *
 * Create a fresh session with `createSession`, or rebuild a saved one with
 * `restoreSession`; avoid calling the constructor directly. A host that needs
 * checkpoints should clone `session.history` and store only that state array,
 * keeping the rules object separate.
 *
 * @see createSession
 * @see restoreSession
 * @example
 * import { createSession } from "rigidity/core";
 *
 * const session = createSession(pushRules, initialState);
 * expect(session.history).toHaveLength(1);
 * expect(session.canUndo).toBe(false);
 *
 * const transition = session.dispatch("right");
 * if (!transition) return; // rules rejected the action
 * expect(session.state).toBe(transition.after);
 * expect(session.history).toHaveLength(2);
 *
 * session.reset(); // appends initial to history
 * expect(session.historyLength).toBe(2);
 * session.undo(); // reverses the reset
 * session.undo(); // returns to the initial state
 * expect(session.canUndo).toBe(false);
 */
export class Session<S extends GameState, A> {
  private readonly rules: Rules<S, A>;
  private readonly cloneState: (state: S) => S;
  private readonly states: S[];
  private solved: boolean;

  /**
   * Creates a session from `rules` and either a fresh `initialState` or a
   * saved `history` from initial to current. When `history` is supplied,
   * `initialState` is ignored and each history snapshot is cloned. Prefer
   * `createSession` or `restoreSession` over calling this directly. Throws
   * when a supplied history is empty.
   */
  constructor(rules: Rules<S, A>, initialState: S, history?: SessionHistory<S>) {
    this.rules = rules;
    this.cloneState = rules.clone ?? defaultClone;
    const source = history ?? [initialState];
    if (source.length === 0) {
      throw new Error("Session history must contain at least one state");
    }
    this.states = source.map((state) => this.cloneState(state));
    this.solved = rules.isSolved(this.state);
  }

  /** Initial state snapshot at `history[0]`. Treat it as read-only. */
  get initial(): S {
    return this.states[0];
  }

  /** Current state snapshot at the end of `history`. Treat it as read-only. */
  get state(): S {
    return this.states[this.states.length - 1];
  }

  /** Full state history from initial to current. This is the live array; treat it as read-only and clone it to keep a checkpoint. */
  get history(): SessionHistory<S> {
    return this.states;
  }

  /** Completion status derived from the current state; recomputed after every accepted change. */
  get status(): SessionStatus {
    return this.solved ? "solved" : "unsolved";
  }

  /** True when `undo()` would return a transition, i.e. `history` has more than one entry. */
  get canUndo(): boolean {
    return this.states.length > 1;
  }

  /** Number of previous snapshots available to undo (`history.length - 1`), including reset entries. */
  get historyLength(): number {
    return this.states.length - 1;
  }

  /**
   * Clones the current state, calls `rules.step` on the clone, and appends the
   * accepted clone to history. Returns `null` when the session is solved or
   * `step` rejects the action; otherwise returns a `step` transition carrying
   * the rule's deltas verbatim and recomputes solved status. State updates
   * synchronously.
   */
  dispatch(action: A): Transition<S, A> | null {
    if (this.solved) return null;

    const before = this.state;
    const draft = this.cloneState(before);
    const deltas = this.rules.step(draft, action);
    if (deltas === null) return null;

    this.states.push(draft);
    this.solved = this.rules.isSolved(draft);

    return {
      kind: "step",
      action,
      before,
      after: draft,
      deltas,
    };
  }

  /**
   * Pops the current state from history and returns an `undo` transition from
   * the popped state to the restored one, with entity deltas derived by
   * diffing before and after. Returns `null` when only the initial state
   * remains. Reset entries are ordinary history entries, so undo can reverse a
   * reset.
   */
  undo(): Transition<S, A> | null {
    if (this.states.length <= 1) return null;

    const before = this.state;
    this.states.pop();
    const after = this.state;
    this.solved = this.rules.isSolved(after);

    return {
      kind: "undo",
      before,
      after,
      deltas: stateDeltas(before, after),
    };
  }

  /**
   * Appends a fresh clone of `initial` to history without clearing earlier
   * entries and returns a `reset` transition with diff-derived deltas. The
   * next undo reverses the reset itself. Even when the current state already
   * equals `initial`, this appends an entry and returns a transition (possibly
   * with empty deltas).
   */
  reset(): Transition<S, A> | null {
    const before = this.state;
    const after = this.cloneState(this.initial);

    this.states.push(after);
    this.solved = this.rules.isSolved(after);

    return {
      kind: "reset",
      before,
      after,
      deltas: stateDeltas(before, after),
    };
  }
}

/**
 * Creates a fresh session whose history is a single cloned snapshot of
 * `initialState`, with both state and action types inferred from `rules`.
 * `initialState` is cloned immediately, so later mutations of the host object
 * do not affect the session. If `rules.clone` or `rules.isSolved` throws, no
 * session is returned and the exception propagates to the caller.
 *
 * @see restoreSession
 * @see Session
 * @example
 * import { createSession } from "rigidity/core";
 *
 * const session = createSession(pushRules, parseLevel(levelText));
 * session.dispatch("right");
 */
export function createSession<S extends GameState, A>(
  rules: Rules<S, A>,
  initialState: S,
): Session<S, A> {
  return new Session<S, A>(rules, initialState);
}

/**
 * Creates a session from `rules` and a saved history from initial to current.
 * Clones every snapshot, uses the last as the current state, keeps earlier
 * entries for undo, and recomputes solved status from the current state.
 * Throws when `history` is empty. The rules object is stored by reference and
 * is not part of the history.
 *
 * `history` is typically a cloned `session.history` checkpoint saved by the
 * host. Cloning with `cloneDeep(session.history)` gives an independent array;
 * the session treats snapshot objects as immutable, so later live-session
 * changes do not alter the saved checkpoint. Use `createSession` instead when
 * starting a fresh level.
 *
 * @see createSession
 * @see SessionHistory
 * @example
 * import { cloneDeep } from "lodash";
 * import { restoreSession } from "rigidity/core";
 *
 * const savedHistory = cloneDeep(session.history);
 * const restored = restoreSession(rules, savedHistory);
 * restored.dispatch(nextAction);
 * restored.undo();
 */
export function restoreSession<S extends GameState, A>(
  rules: Rules<S, A>,
  history: SessionHistory<S>,
): Session<S, A> {
  const initial = history[0];
  if (!initial) {
    throw new Error("Session history must contain at least one state");
  }
  return new Session<S, A>(rules, initial, history);
}
