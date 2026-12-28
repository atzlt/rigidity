import type { Direction } from "../../src/core";
import type { Game } from "../../src/pixi";
import { pushPresentation } from "./presentation";
import { pushRules } from "./rules";
import type { PushState } from "./level";

export const game: Game<PushState, Direction> = {
  rules: pushRules,
  presentation: pushPresentation,
};
