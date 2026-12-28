import type { Graphics } from "pixi.js";
import { entityById, isTransitionDelta } from "../../src/core";
import { createDefaultAnimator, transitionMotion, type AnimatorFactory } from "../../src/pixi";
import { BACKGROUND_KEY, backdropTint } from "./layers";
import { DEFAULT_FLOOR_COLOR, type AdvancedAction, type LevelState } from "./level";

export const advancedAnimator: AnimatorFactory<LevelState, AdvancedAction> = (ctx) => {
  const animator = createDefaultAnimator<LevelState, AdvancedAction>({
    timing: { move: 0.12, spawn: 0.22, remove: 0.18, ease: "power1.out" },
  });

  animator.register("transition", (delta, api) => {
    transitionMotion(delta, api);
    if (!isTransitionDelta(delta)) return;

    const after = api.transition.after as LevelState;
    const player = entityById(after, after.playerId);
    if (!player || delta.id !== player.id) return;

    const backdrop = ctx.shared.get(BACKGROUND_KEY) as Graphics | undefined;
    if (!backdrop) return;
    const color = after.colors[player.pos.y]?.[player.pos.x] ?? DEFAULT_FLOOR_COLOR;
    api.timeline.to(
      backdrop,
      {
        pixi: { tint: backdropTint(color) },
        duration: api.timing.move,
        ease: api.timing.ease,
      },
      0,
    );
  });

  return animator(ctx);
};
