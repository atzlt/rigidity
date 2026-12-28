import { Application } from "pixi.js";
import { createSession, Session, type GameState, type Rules } from "../core";
import { GameRuntime, type GameRuntimeOptions, type Rect } from "./runtime";
import { resolveTheme } from "./theme";
import type { Presentation } from "./view";

/**
 * Options for `play()`. The wrapper creates the Pixi application and fills in
 * the stage and default viewport; most other fields mirror `GameRuntimeOptions`.
 */
export interface PlayOptions<S extends GameState = GameState> extends Omit<
  GameRuntimeOptions<S>,
  "session" | "stage" | "viewport"
> {
  /** Element the canvas is appended to. Defaults to `document.body`. */
  container?: HTMLElement;
  /** Resize target for the app. Defaults to `window`; use `null` for a fixed size. */
  resizeTo?: Window | HTMLElement | null;
  /** Explicit viewport in app pixels. Defaults to the full app screen. */
  viewport?: Rect;
  /** Called after the runtime finished teardown and the app was destroyed. */
  onClosed?: () => void;
}

/** Controls for an application mounted by `play()`. */
export interface GameHandle<S extends GameState = GameState> {
  app: Application;
  session: Session<S>;
  runtime: GameRuntime<S>;
  /** Tears down the runtime (running `closed`) and destroys the app. Idempotent. */
  destroy(): Promise<void>;
}

function isElementTarget(target: unknown): target is HTMLElement {
  return (
    typeof target === "object" &&
    target !== null &&
    "clientWidth" in target &&
    "clientHeight" in target
  );
}

/**
 * Convenience entry point for prototypes: owns a full-window Pixi application,
 * creates a session for an initial game state (or accepts a pre-built session),
 * and mounts a `GameRuntime` over the whole screen.
 */
export function play<S extends GameState>(
  rules: Rules<S>,
  initialState: S,
  options?: PlayOptions<S>,
): Promise<GameHandle<S>>;
export function play<S extends GameState>(
  session: Session<S>,
  options?: PlayOptions<S>,
): Promise<GameHandle<S>>;
export async function play<S extends GameState>(
  rulesOrSession: Rules<S> | Session<S>,
  initialStateOrOptions?: S | PlayOptions<S>,
  maybeOptions?: PlayOptions<S>,
): Promise<GameHandle<S>> {
  let session: Session<S>;
  let options: PlayOptions<S>;

  if (rulesOrSession instanceof Session) {
    session = rulesOrSession as Session<S>;
    options = (initialStateOrOptions as PlayOptions<S> | undefined) ?? {};
  } else {
    options = maybeOptions ?? {};
    session = createSession(rulesOrSession, initialStateOrOptions as S);
  }

  const presentation: Presentation<S> = options.presentation ?? {};
  const theme = resolveTheme(presentation.theme);

  const container = options.container;
  const doc = container?.ownerDocument ?? (typeof document !== "undefined" ? document : undefined);
  if (!doc) throw new Error("play requires a browser document");
  const win = doc.defaultView;

  const followScreen = options.viewport === undefined;
  const resizeTo = options.resizeTo === undefined ? (win ?? null) : options.resizeTo;

  const app = new Application();
  await app.init({
    background: theme.background,
    antialias: true,
    autoDensity: true,
    resolution: win?.devicePixelRatio || 1,
    ...(resizeTo ? { resizeTo } : { width: 800, height: 600 }),
  });

  const parent = container ?? doc.body;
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
  let stopResize: (() => void) | null = null;

  const runtime = new GameRuntime<S>({
    session,
    stage: app.stage,
    presentation,
    viewport: initialViewport,
    hooks: {
      ...options.hooks,
      closed: async (ctx) => {
        stopResize?.();
        stopResize = null;
        try {
          await userClosed?.(ctx);
        } finally {
          cleanupApp();
          userOnClosed?.();
        }
      },
    },
    keyboard: options.keyboard,
    keyboardTarget: options.keyboardTarget,
  });

  let appDestroyed = false;
  function cleanupApp(): void {
    stopResize?.();
    stopResize = null;
    if (!appDestroyed) {
      appDestroyed = true;
      app.destroy({ removeView: true }, { children: true });
    }
  }

  if (followScreen) {
    const elementTarget = resizeTo !== null && isElementTarget(resizeTo) ? resizeTo : null;
    const windowTarget =
      resizeTo === null ? null : elementTarget ? win : (resizeTo as Window | null);

    const measure = (): Rect => {
      if (elementTarget) {
        return {
          x: 0,
          y: 0,
          width: elementTarget.clientWidth,
          height: elementTarget.clientHeight,
        };
      }
      if (windowTarget) {
        return {
          x: 0,
          y: 0,
          width: windowTarget.innerWidth,
          height: windowTarget.innerHeight,
        };
      }
      return { x: 0, y: 0, width: app.screen.width, height: app.screen.height };
    };

    const sync = () => runtime.setViewport(measure());
    let windowListener: (() => void) | null = null;
    let observer: ResizeObserver | null = null;

    if (windowTarget) {
      windowListener = sync;
      windowTarget.addEventListener("resize", windowListener);
    }

    const ObserverCtor =
      win?.ResizeObserver ?? (typeof ResizeObserver !== "undefined" ? ResizeObserver : undefined);
    if (elementTarget && ObserverCtor) {
      observer = new ObserverCtor(() => {
        if (appDestroyed) return;
        // Pixi only listens to window resize; keep element targets in sync too.
        app.resize();
        sync();
      });
      observer.observe(elementTarget);
    }

    stopResize = () => {
      if (windowListener && windowTarget)
        windowTarget.removeEventListener("resize", windowListener);
      observer?.disconnect();
      windowListener = null;
      observer = null;
    };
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
