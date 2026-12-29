import type { GameState, Rules } from "../core";
import type { Presentation } from "./presentation";

/**
 * Complete game definition, passed to `GameRuntime`, `play`, `mountWorkbench`,
 * and `defineGame`. Build it as a plain `{ rules, presentation }` object or
 * with `defineGame` when generic inference is useful; it owns no runtime
 * resources, and one definition can be mounted by several runtimes or reused
 * across levels.
 *
 * `rules` is the headless logic consumed by sessions; `presentation` supplies
 * all visuals, animation, input bindings, and presentation lifecycle.
 *
 * @see defineGame
 * @example
 * const game = defineGame<MyState, MyAction>({
 *   rules: myRules,
 *   presentation: myPresentation,
 * });
 * const handle = await play(game, initialState, {
 *   container: document.getElementById("app")!,
 * });
 */
export interface Game<S extends GameState, A> {
  /** Headless rules evaluated by sessions. */
  readonly rules: Rules<S, A>;
  /** Visual, input, animation, and lifecycle configuration. */
  readonly presentation: Presentation<S, A>;
}

/**
 * Creates a typed `Game<S, A>` from a `{ rules, presentation }` object. Returns
 * the object unchanged while inferring both generic parameters from `rules`
 * and `presentation`; the result is passed to `GameRuntime`, `play`, or
 * `mountWorkbench`.
 *
 * @see Game
 */
export function defineGame<S extends GameState, A>(game: Game<S, A>): Game<S, A> {
  return game;
}
