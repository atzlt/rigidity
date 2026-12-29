import { Graphics } from "pixi.js";
import type { Direction } from "../../src/core";
import type { EntityVisual, VisualContext } from "../../src/pixi";
import type { BoxEntity, PushState } from "./level";

export function createBoxVisual(
  ctx: VisualContext<PushState>,
  initial: BoxEntity,
): EntityVisual<PushState, Direction, BoxEntity> {
  const root = new Graphics();

  root.tint = initial.glow ? 0xbad761 : 0xff9b5e;

  return {
    root,
    order: () => 2,
    tween: {
      glow: {
        target: root,
        property: "tint",
        map: (glow) => (glow ? 0xbad761 : 0xff9b5e),
      },
    },
    layout() {
      const w = ctx.projection.cellWidth;
      const h = ctx.projection.cellHeight;
      const size = w * 0.72;

      root.clear();
      root
        .roundRect((w - size) / 2, (h - size) / 2, size, size, w * 0.12)
        .fill(0xffffff)
        .stroke({ color: 0x0b1220, width: 2, alpha: 0.35 });
      root.pivot.set(w / 2, h / 2);
      root.position.set(w / 2, h / 2);
    },
  };
}
