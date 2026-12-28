import { Texture } from "pixi.js";
import type { Direction } from "../../src/core";
import type { Presentation } from "../../src/pixi";
import { createBoxVisual } from "./box-visual";
import { pushAnimator } from "./animator";
import type { PushState } from "./level";

export const pushPresentation: Presentation<PushState, Direction> = {
  entityVisuals: {
    goal: {
      texture: Texture.WHITE,
      size: 0.5,
      alpha: 0.45,
      tint: 0x3d8f6f,
      order: 0,
    },
    box: { create: createBoxVisual },
    player: {
      texture: Texture.WHITE,
      size: 0.86,
      tint: 0x4ea8de,
      order: 2,
    },
  },
  animator: pushAnimator,
  input: {
    actions: {
      ArrowUp: "up",
      ArrowDown: "down",
      ArrowLeft: "left",
      ArrowRight: "right",
      w: "up",
      W: "up",
      s: "down",
      S: "down",
      a: "left",
      A: "left",
      d: "right",
      D: "right",
    },
    undo: ["z", "Z"],
    reset: ["r", "R"],
    quit: ["q", "Q"],
  },
};
