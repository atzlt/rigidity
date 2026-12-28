import { Texture } from "pixi.js";
import type { Direction } from "../../src/core";
import { createDefaultAnimator, type Presentation } from "../../src/pixi";
import type { PushState } from "./rules";

/**
 * Minimal push-puzzle presentation. Entity visuals are ordinary sprite specs;
 * the default projection, board layer, entity layer, animator, and lifecycle
 * work without extra configuration.
 */
export const pushPresentation: Presentation<PushState, Direction> = {
  entityVisuals: {
    goal: {
      texture: Texture.WHITE,
      size: 0.5,
      alpha: 0.45,
      tint: 0x3d8f6f,
      order: 0,
    },
    box: {
      texture: Texture.WHITE,
      size: 0.78,
      tint: 0xd98a3a,
      order: 1,
    },
    player: {
      texture: Texture.WHITE,
      size: 0.86,
      tint: 0x4ea8de,
      order: 2,
    },
  },
  animator: createDefaultAnimator<PushState, Direction>({
    timing: { move: 0.12, spawn: 0.18, remove: 0.12, ease: "power1.out" },
  }),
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
