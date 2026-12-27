import type { ColorSource } from "pixi.js";

export interface ThemeTiming {
  /** Seconds for a moved entity to reach its destination. */
  move: number;
  /** Seconds for newly spawned entities to fade in. */
  spawn: number;
  /** Seconds for removed entities to fade out. */
  remove: number;
  /** GSAP ease name used by the default animator. */
  ease: string;
}

export interface Theme {
  /** Base cell size in pixels at scale 1. */
  cellWidth: number;
  /** When true, scale the board to fit the viewport, capped at `maxScale`. */
  fit: boolean;
  maxScale: number;
  background: ColorSource;
  backgroundAlpha: number;
  floor: ColorSource;
  gridColor: ColorSource;
  gridAlpha: number;
  fontFamily: string;
  textColor: ColorSource;
  timing: ThemeTiming;
}

export type ThemeInput = Partial<Omit<Theme, "timing">> & {
  timing?: Partial<ThemeTiming>;
};

export interface ResolvedTheme extends Theme {
  timing: ThemeTiming;
}

export const DEFAULT_THEME: ResolvedTheme = {
  cellWidth: 40,
  fit: true,
  maxScale: 2,
  background: 0x0b1220,
  backgroundAlpha: 1,
  floor: 0x1c2940,
  gridColor: 0x8a9bb0,
  gridAlpha: 0.2,
  fontFamily: "system-ui, sans-serif",
  textColor: 0xf0eada,
  timing: {
    move: 0.1,
    spawn: 0.18,
    remove: 0.12,
    ease: "power1.out",
  },
};

export function resolveTheme(input?: ThemeInput): ResolvedTheme {
  return {
    ...DEFAULT_THEME,
    ...input,
    timing: { ...DEFAULT_THEME.timing, ...input?.timing },
  };
}
