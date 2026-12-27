import type { Presentation } from "../../src/pixi";
import type { PushState } from "./rules";

/**
 * The minimal example defines no entity views: the runtime's dev placeholder
 * fallback draws tinted initial tiles so rules-only prototypes are playable.
 */
export const pushPresentation: Presentation<PushState> = {
  theme: {
    cellWidth: 40,
    maxScale: 2.2,
    background: 0x0b1220,
    floor: 0x1c2940,
    gridColor: 0x7f93ae,
    gridAlpha: 0.25,
    timing: { move: 0.12, spawn: 0.18, remove: 0.12, ease: "power1.out" },
  },
  fallback: "placeholder",
};
