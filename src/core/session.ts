import { cloneDeep, isEqual } from "lodash";
import type { Delta, GameState, PropertyChange, Rules } from "./rules";

/** Completion status of a session. */
export type SessionStatus = "unsolved" | "solved";
/** The three kinds of state transitions a session can produce. */
export type TransitionKind = "step" | "undo" | "reset";
/**
 * The state snapshots of one level from its initial state to its current
 * state. The last entry is the current state; the earlier entries are the
 * undo history. Treat snapshots as read-only.
 */
export type SessionHistory<S extends GameState> = readonly S[];

/**
 * One accepted state change. `before` and `after` are full state snapshots;
 * `deltas` carry the ordered effects used by a runtime or animator.
 */
export interface Transition<S extends GameState, A> {
  kind: TransitionKind;
  action?: A;
  before: S;
  after: S;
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
 * Derives deltas for undo and reset from the before/after states: additions,
 * removals, moves, and changes to every other entity property.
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
 * Headless state machine for one level. The rules and the state history are
 * separate: the history is a plain sequence of snapshots from initial to
 * current, and the solved flag is recomputed from it. `dispatch`, `undo`, and
 * `reset` return the transitions that describe changes to that history.
 */
export class Session<S extends GameState, A> {
  private readonly rules: Rules<S, A>;
  private readonly cloneState: (state: S) => S;
  private readonly states: S[];
  private solved: boolean;

  /**
   * Prefer `createSession(rules, initialState)` for a fresh level and
   * `restoreSession(rules, history)` for a saved history. When `history` is
   * supplied, it is the complete sequence from initial to current and
   * `initialState` is ignored.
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

  /** The initial state snapshot at the start of the history. */
  get initial(): S {
    return this.states[0];
  }

  /** The current state snapshot, the last entry of the history. */
  get state(): S {
    return this.states[this.states.length - 1];
  }

  /** The full state history from initial to current. Treat it as read-only. */
  get history(): SessionHistory<S> {
    return this.states;
  }

  /** Whether the current state satisfies `rules.isSolved`. */
  get status(): SessionStatus {
    return this.solved ? "solved" : "unsolved";
  }

  /** True when `undo()` would return a transition. */
  get canUndo(): boolean {
    return this.states.length > 1;
  }

  /** Number of previous states currently available to undo. */
  get historyLength(): number {
    return this.states.length - 1;
  }

  /**
   * Applies a game action to a clone of the current state. Returns `null` when
   * the level is solved or the rules reject the action.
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
   * Removes the current state from the history and returns the previous one.
   * Deltas are derived by diffing before and after. Reset entries are part of
   * history, so undo can reverse a reset.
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
   * Appends a fresh clone of `initial` to the history without clearing it.
   * The next undo therefore reverses the reset itself.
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
 * Creates a session from a rules object and an initial game state. Prefer
 * this over calling the `Session` constructor directly.
 */
export function createSession<S extends GameState, A>(
  rules: Rules<S, A>,
  initialState: S,
): Session<S, A> {
  return new Session<S, A>(rules, initialState);
}

/**
 * Creates a session from rules and a previously saved history, preserving its
 * current state and undo stack. The history starts with the initial state and
 * ends with the current state. Throws when the history is empty.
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
