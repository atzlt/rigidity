import type { ColorSource } from "pixi.js";

/** Timings in seconds used by the default animator. */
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

/** Visual defaults for the board, placeholder fallback, and animator timing. */
export interface Theme {
  /** Base cell size in pixels at scale 1. */
  cellWidth: number;
  /** When true, scale the board to fit the viewport, capped at `maxScale`. */
  fit: boolean;
  /** Largest scale applied in fit mode. */
  maxScale: number;
  /** Background fill behind the board and viewport. */
  background: ColorSource;
  /** Opacity of the background fill (0 hides it). */
  backgroundAlpha: number;
  /** Fill color for walkable floor cells. */
  floor: ColorSource;
  /** Grid line color. */
  gridColor: ColorSource;
  /** Grid line opacity (0 disables the grid). */
  gridAlpha: number;
  /** Font family used by dev placeholder tiles. */
  fontFamily: string;
  /** Text color used by dev placeholder tiles. */
  textColor: ColorSource;
  /** Timings for default animation. */
  timing: ThemeTiming;
}

/** Partial theme accepted by `Presentation.theme`; omitted values use defaults. */
export type ThemeInput = Partial<Omit<Theme, "timing">> & {
  timing?: Partial<ThemeTiming>;
};

/** A theme after defaults have been filled in. */
export interface ResolvedTheme extends Theme {
  timing: ThemeTiming;
}

/** Default theme used when no theme is supplied. */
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

/** Merges a partial theme with `DEFAULT_THEME`, including partial timing values. */
export function resolveTheme(input?: ThemeInput): ResolvedTheme {
  return {
    ...DEFAULT_THEME,
    ...input,
    timing: { ...DEFAULT_THEME.timing, ...input?.timing },
  };
}
