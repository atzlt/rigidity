import { cloneDeep, isEqual } from "lodash";
import type { Delta, GameState, PropertyChange, Rules } from "./rules";

/** Completion status of a session. */
export type SessionStatus = "unsolved" | "solved";
/** The three kinds of state transitions a session can produce. */
export type TransitionKind = "step" | "undo" | "reset";

/**
 * One accepted state change. `before` and `after` are full state snapshots;
 * `deltas` carry the ordered effects used by a runtime or animator.
 */
export interface Transition<S extends GameState = GameState, A = string> {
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
 * Headless state machine for one level. It owns the current state, an
 * unbounded undo history, solved status, and the transitions returned by
 * `dispatch`, `undo`, and `reset`.
 */
export class Session<S extends GameState = GameState, A = string> {
  private readonly rules: Rules<S, A>;
  private readonly cloneState: (state: S) => S;
  private readonly past: S[] = [];
  private current: S;
  private solved: boolean;

  /** The initial state snapshot supplied to the session. */
  readonly initial: S;

  /** Prefer `createSession(rules, initialState)` for a typed entry point. */
  constructor(rules: Rules<S, A>, initialState: S) {
    this.rules = rules;
    this.cloneState = rules.clone ?? defaultClone;
    this.initial = this.cloneState(initialState);
    this.current = this.cloneState(this.initial);
    this.solved = rules.isSolved(this.current);
  }

  /** The current state snapshot. Treat it as read-only from outside the session. */
  get state(): S {
    return this.current;
  }

  /** Whether the current state satisfies `rules.isSolved`. */
  get status(): SessionStatus {
    return this.solved ? "solved" : "unsolved";
  }

  /** True when `undo()` would return a transition. */
  get canUndo(): boolean {
    return this.past.length > 0;
  }

  /** Number of states currently stored on the undo stack. */
  get historyLength(): number {
    return this.past.length;
  }

  /**
   * Applies a game action to a clone of the current state. Returns `null` when
   * the level is solved or the rules reject the action.
   */
  dispatch(action: A): Transition<S, A> | null {
    if (this.solved) return null;

    const before = this.current;
    const draft = this.cloneState(before);
    const deltas = this.rules.step(draft, action);
    if (deltas === null) return null;

    this.past.push(before);
    this.current = draft;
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
   * Restores the previous state and derives deltas by diffing before and after.
   * Reset entries are part of history, so undo can reverse a reset.
   */
  undo(): Transition<S, A> | null {
    const previous = this.past.pop();
    if (!previous) return null;

    const before = this.current;
    this.current = previous;
    this.solved = this.rules.isSolved(previous);

    return {
      kind: "undo",
      before,
      after: previous,
      deltas: stateDeltas(before, previous),
    };
  }

  /**
   * Restores a fresh clone of `initial` without clearing history. The pre-reset
   * state is pushed onto the undo stack, so the next undo reverses the reset.
   */
  reset(): Transition<S, A> | null {
    const before = this.current;
    const after = this.cloneState(this.initial);

    // Reset is part of history: the next undo reverses the reset itself.
    this.past.push(before);
    this.current = after;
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
export function createSession<S extends GameState, A = string>(
  rules: Rules<S, A>,
  initialState: S,
): Session<S, A> {
  return new Session<S, A>(rules, initialState);
}
