import { cloneDeep } from "lodash";
import { diffEntities, type EntityDiff } from "./diff";
import type { GameEvent, GameState, Rules } from "./rules";

export type SessionStatus = "unsolved" | "solved";
export type TransitionKind = "step" | "undo" | "reset";

export interface Transition<S extends GameState = GameState> {
  kind: TransitionKind;
  action?: string;
  before: S;
  after: S;
  events: GameEvent[];
  diff: EntityDiff;
}

export interface SessionOptions {
  /** Keep undo history. Defaults to true. */
  history?: boolean;
  /** Maximum number of stored undo states. Defaults to 500. */
  maxHistory?: number;
  /** Clear undo history when reset() is called. Defaults to true. */
  clearHistoryOnReset?: boolean;
}

function defaultClone<S>(state: S): S {
  return cloneDeep(state);
}

export class Session<S extends GameState = GameState> {
  private readonly rules: Rules<unknown, S>;
  private readonly cloneState: (state: S) => S;
  private readonly historyEnabled: boolean;
  private readonly maxHistory: number;
  private readonly clearHistoryOnReset: boolean;
  private readonly past: S[] = [];
  private current: S;
  private solved: boolean;

  readonly initial: S;

  /** Prefer `createSession(rules, level)` for type-checked level input. */
  constructor(rules: Rules<unknown, S>, level: unknown, options: SessionOptions = {}) {
    this.rules = rules;
    this.cloneState = rules.clone ?? defaultClone;
    this.historyEnabled = options.history ?? true;
    const maxHistory = options.maxHistory ?? 500;
    this.maxHistory = Number.isFinite(maxHistory) ? Math.max(0, Math.floor(maxHistory)) : 500;
    this.clearHistoryOnReset = options.clearHistoryOnReset ?? true;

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

  private record(state: S): void {
    if (!this.historyEnabled || this.maxHistory === 0) return;
    this.past.push(state);
    while (this.past.length > this.maxHistory) this.past.shift();
  }

  dispatch(action: string): Transition<S> | null {
    if (this.solved) return null;

    const before = this.current;
    const draft = this.cloneState(before);
    const events = this.rules.step(draft, action);
    if (events === null) return null;

    this.record(before);
    this.current = draft;
    this.solved = this.rules.isSolved(draft);

    return {
      kind: "step",
      action,
      before,
      after: draft,
      events,
      diff: diffEntities(before.entities, draft.entities),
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
      events: [],
      diff: diffEntities(before.entities, previous.entities),
    };
  }

  reset(): Transition<S> | null {
    const before = this.current;
    const after = this.cloneState(this.initial);
    if (this.clearHistoryOnReset) {
      this.past.length = 0;
    } else {
      // Keep the pre-reset state so the next undo reverses the reset itself.
      this.record(before);
    }

    this.current = after;
    this.solved = this.rules.isSolved(after);

    return {
      kind: "reset",
      before,
      after,
      events: [],
      diff: diffEntities(before.entities, after.entities),
    };
  }
}

export function createSession<L, S extends GameState>(
  rules: Rules<L, S>,
  level: L,
  options?: SessionOptions,
): Session<S> {
  return new Session<S>(rules, level, options);
}
