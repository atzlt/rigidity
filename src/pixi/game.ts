import type { GameState, Rules } from "../core";
import type { Presentation } from "./presentation";

/** Complete game definition: logical rules and visual presentation. */
export interface Game<S extends GameState, A> {
  readonly rules: Rules<S, A>;
  readonly presentation: Presentation<S, A>;
}

/** Identity helper that preserves a typed `Game` definition. */
export function defineGame<S extends GameState, A>(game: Game<S, A>): Game<S, A> {
  return game;
}
