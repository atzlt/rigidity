import { cloneDeep, isEqual } from "lodash";
import type { Delta, GameState, PropertyChange, Rules } from "./rules";

export type SessionStatus = "unsolved" | "solved";
export type TransitionKind = "step" | "undo" | "reset";

export interface Transition<S extends GameState = GameState> {
  kind: TransitionKind;
  action?: string;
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
 * Undo/reset have no rule action to emit deltas, so derive standard deltas
 * from the full before/after state: additions, removals, moves, and changes
 * to every other entity property.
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
      deltas.push({ type: "move", id: entity.id, to: entity.pos });
    }
    const changes = changedProperties(previous, entity);
    if (changes) deltas.push({ type: "update", id: entity.id, changes });
  }

  for (const entity of before.entities) {
    if (!afterById.has(entity.id)) deltas.push({ type: "despawn", id: entity.id });
  }

  return deltas;
}

export class Session<S extends GameState = GameState> {
  private readonly rules: Rules<unknown, S>;
  private readonly cloneState: (state: S) => S;
  private readonly past: S[] = [];
  private current: S;
  private solved: boolean;

  readonly initial: S;

  /** Prefer `createSession(rules, level)` for type-checked level input. */
  constructor(rules: Rules<unknown, S>, level: unknown) {
    this.rules = rules;
    this.cloneState = rules.clone ?? defaultClone;
    this.initial = rules.setup(level);
    this.current = this.cloneState(this.initial);
    this.solved = rules.isSolved(this.current);
  }

  get state(): S {
    return this.current;
  }

  get status(): SessionStatus {
    return this.solved ? "solved" : "unsolved";
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get historyLength(): number {
    return this.past.length;
  }

  dispatch(action: string): Transition<S> | null {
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

  undo(): Transition<S> | null {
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

  reset(): Transition<S> | null {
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

export function createSession<L, S extends GameState>(rules: Rules<L, S>, level: L): Session<S> {
  return new Session<S>(rules, level);
}
