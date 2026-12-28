import { Graphics } from "pixi.js";
import { samePos, type Direction, type Entity } from "../../src/core";
import type { EntityVisual, VisualContext } from "../../src/pixi";
import type { PushState } from "./level";

export function createBoxVisual(
  ctx: VisualContext<PushState>,
  initial: Entity,
): EntityVisual<PushState, Direction> {
  const root = new Graphics();
  let entity = initial;
  let state = ctx.state;

  const draw = () => {
    const rect = ctx.projection.cellRect(0, 0);
    const w = rect.width;
    const h = rect.height;
    const size = w * 0.72;
    const onGoal = state.entities.some(
      (candidate) => candidate.type === "goal" && samePos(candidate.pos, entity.pos),
    );

    root.clear();
    root
      .roundRect((w - size) / 2, (h - size) / 2, size, size, w * 0.12)
      .fill(onGoal ? 0xbad761 : 0xff9b5e)
      .stroke({ color: 0x0b1220, width: 2, alpha: 0.35 });
  };

  draw();

  return {
    root,
    order: () => 2,
    update(next, nextState) {
      entity = next;
      state = nextState;
      root.scale.set(1);
      draw();
    },
    layout() {
      draw();
    },
  };
}
