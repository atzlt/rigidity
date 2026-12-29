import type { GameState, Rules } from "../core";
import type { Presentation } from "./presentation";

/**
 * The rules and presentation needed to run a game. `rules` defines state
 * changes; `presentation` defines how the runtime displays them. This object
 * owns no mounted resources, so the same definition can be used for multiple
 * levels or runtimes.
 *
 * Pass a plain `{ rules, presentation }` object to {@link GameRuntime},
 * {@link play}, or `mountWorkbench`. TypeScript checks the rules and presentation against the
 * same state and action types.
 *
 * @see Presentation
 * @see Rules
 * @example
 * import type { Direction, GameState, Rules } from "@atzlt/rigidity/core";
 * import type { Game, Presentation } from "@atzlt/rigidity/pixi";
 *
 * interface MyState extends GameState { entities: []; }
 * declare const myRules: Rules<MyState, Direction>;
 * declare const myPresentation: Presentation<MyState, Direction>;
 *
 * const game: Game<MyState, Direction> = {
 *   rules: myRules,
 *   presentation: myPresentation,
 * };
 */
export interface Game<S extends GameState, A> {
  /**
   * Headless rules evaluated by sessions.
   * @see Rules
   */
  readonly rules: Rules<S, A>;
  /**
   * Visual, input, animation, and lifecycle configuration.
   * @see Presentation
   */
  readonly presentation: Presentation<S, A>;
}
