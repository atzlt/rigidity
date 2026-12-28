import { gsap } from "gsap";
import { Texture } from "pixi.js";
import { entityLayer, visualContent, type GameRuntime, type Presentation } from "../../src/pixi";
import { advancedAnimator } from "./animator";
import { backgroundLayer, coloredBoardLayer } from "./layers";
import type { AdvancedAction, LevelState } from "./level";

function entityNodes(runtime: GameRuntime<LevelState, AdvancedAction>) {
  return runtime.session.state.entities.flatMap((entity) => {
    const handle = runtime.entity(entity.id);
    return handle ? [visualContent(handle.visual)] : [];
  });
}

export const advancedPresentation: Presentation<LevelState, AdvancedAction> = {
  layers: [backgroundLayer(), coloredBoardLayer(), entityLayer()],
  entityVisuals: {
    player: {
      texture: Texture.WHITE,
      size: 0.5,
      tint: 0xffffff,
      order: 2,
    },
    portal: {
      texture: Texture.WHITE,
      size: 0.72,
      tint: 0xffd08a,
      alpha: 0.9,
      order: 1,
    },
  },
  animator: advancedAnimator,
  lifecycle: {
    enter({ runtime }) {
      const nodes = entityNodes(runtime);
      if (nodes.length === 0) return;
      gsap.from(nodes, {
        duration: 0.35,
        pixi: { scale: 0 },
        stagger: 0.06,
        ease: "back.out(1.7)",
      });
    },
    leave({ runtime }) {
      const nodes = entityNodes(runtime);
      if (nodes.length === 0) return;
      return new Promise<void>((resolve) => {
        gsap.to(nodes, {
          duration: 0.18,
          pixi: { scale: 0 },
          ease: "power1.in",
          overwrite: true,
          onComplete: resolve,
        });
      });
    },
  },
};
