import { Application } from "pixi.js";
import {
  createSession,
  type GameState,
  type Rules,
  type Session,
  type SessionOptions,
} from "../core";
import { GameRuntime, type GameRuntimeOptions, type Rect } from "./runtime";
import { resolveTheme } from "./theme";
import type { Presentation } from "./view";

export interface PlayOptions<S extends GameState = GameState> extends Omit<
  GameRuntimeOptions<S>,
  "session" | "stage" | "viewport" | "onClosed"
> {
  /** Pre-built session; skips `createSession(rules, level)` when supplied. */
  session?: Session<S>;
  sessionOptions?: SessionOptions;
  /** Element the canvas is appended to. Defaults to `document.body`. */
  container?: HTMLElement;
  /** Resize target for the app. Defaults to `window`; use `null` for a fixed size. */
  resizeTo?: Window | HTMLElement | null;
  /** Explicit viewport in app pixels. Defaults to the full app screen. */
  viewport?: Rect;
  /** Called after the runtime finished teardown and the app was destroyed. */
  onClosed?: () => void;
}

export interface GameHandle<S extends GameState = GameState> {
  app: Application;
  session: Session<S>;
  runtime: GameRuntime<S>;
  /** Tears down the runtime (running `closed`) and destroys the app. Idempotent. */
  destroy(): Promise<void>;
}

/**
 * Convenience entry point for prototypes: owns a full-window Pixi application,
 * creates a session for `level`, and mounts a `GameRuntime` over the whole screen.
 */
export async function play<L, S extends GameState>(
  rules: Rules<L, S>,
  level: L,
  options: PlayOptions<S> = {},
): Promise<GameHandle<S>> {
  const presentation: Presentation<S> = options.presentation ?? {};
  const theme = resolveTheme(presentation.theme);
  const session = options.session ?? createSession(rules, level, options.sessionOptions);

  const followScreen = options.viewport === undefined;
  const resizeTo =
    options.resizeTo === undefined
      ? typeof window !== "undefined"
        ? window
        : null
      : options.resizeTo;

  const app = new Application();
  await app.init({
    background: theme.background,
    antialias: true,
    autoDensity: true,
    resolution: typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
    ...(resizeTo ? { resizeTo } : { width: 800, height: 600 }),
  });

  const parent = options.container ?? document.body;
  parent.appendChild(app.canvas);
  app.canvas.style.display = "block";

  const initialViewport: Rect = options.viewport ?? {
    x: 0,
    y: 0,
    width: app.screen.width,
    height: app.screen.height,
  };

  const userClosed = options.hooks?.closed;
  const userOnClosed = options.onClosed;
  let resizeListener: (() => void) | null = null;

  const runtime = new GameRuntime<S>({
    session,
    stage: app.stage,
    presentation,
    viewport: initialViewport,
    hooks: {
      ...options.hooks,
      closed: async (ctx) => {
        detachResize();
        try {
          await userClosed?.(ctx);
        } finally {
          cleanupApp();
          userOnClosed?.();
        }
      },
    },
    keyboard: options.keyboard,
  });

  let appDestroyed = false;
  function detachResize(): void {
    if (resizeListener && typeof window !== "undefined") {
      window.removeEventListener("resize", resizeListener);
      resizeListener = null;
    }
  }
  function cleanupApp(): void {
    detachResize();
    if (!appDestroyed) {
      appDestroyed = true;
      app.destroy({ removeView: true }, { children: true });
    }
  }

  if (followScreen && typeof window !== "undefined") {
    resizeListener = () => {
      runtime.setViewport({
        x: 0,
        y: 0,
        width: app.screen.width,
        height: app.screen.height,
      });
    };
    window.addEventListener("resize", resizeListener);
  }

  try {
    await runtime.mount();
  } catch (error) {
    await runtime.unmount().catch(() => undefined);
    cleanupApp();
    throw error;
  }

  return {
    app,
    session,
    runtime,
    async destroy() {
      await runtime.unmount();
      cleanupApp();
    },
  };
}
