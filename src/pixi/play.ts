import { Application } from "pixi.js";
import type { ColorSource } from "pixi.js";
import type { GameState, Session } from "../core";
import type { Game } from "./game";
import type { Rect } from "./projection";
import { GameRuntime, type GameHooks, type GameRuntimeOptions } from "./runtime";

/** Options for `play()`. The wrapper creates the Pixi application and stage. */
export interface PlayOptions<S extends GameState, A> extends Omit<
  GameRuntimeOptions<S, A>,
  "game" | "initialState" | "stage" | "viewport"
> {
  /** Element the canvas is appended to. Defaults to `document.body`. */
  container?: HTMLElement;
  /** Resize target for the app. Defaults to `window`; use `null` for a fixed size. */
  resizeTo?: Window | HTMLElement | null;
  /** Explicit viewport in app pixels. Defaults to the full app screen. */
  viewport?: Rect;
  /** Host-owned canvas background color. */
  background?: ColorSource;
  /** Called after the runtime finished teardown and the app was destroyed. */
  onClosed?: () => void;
}

/** Controls for an application mounted by `play()`. */
export interface GameHandle<S extends GameState, A> {
  app: Application;
  session: Session<S, A>;
  runtime: GameRuntime<S, A>;
  /** Tears down the runtime and destroys the app. Idempotent. */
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
 * Convenience entry point: owns a Pixi application, creates a session from the
 * game definition and initial state, and mounts a `GameRuntime`.
 */
export async function play<S extends GameState, A>(
  game: Game<S, A>,
  initialState: S,
  options: PlayOptions<S, A> = {},
): Promise<GameHandle<S, A>> {
  const container = options.container;
  const doc = container?.ownerDocument ?? (typeof document !== "undefined" ? document : undefined);
  if (!doc) throw new Error("play requires a browser document");
  const win = doc.defaultView;

  const followScreen = options.viewport === undefined;
  const resizeTo = options.resizeTo === undefined ? (win ?? null) : options.resizeTo;

  const app = new Application();
  await app.init({
    ...(options.background !== undefined ? { background: options.background } : {}),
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

  let appDestroyed = false;
  let stopResize: (() => void) | null = null;

  function cleanupApp(): void {
    stopResize?.();
    stopResize = null;
    if (!appDestroyed) {
      appDestroyed = true;
      app.destroy({ removeView: true }, { children: true });
    }
  }

  const userClosed = options.hooks?.closed;
  const userOnClosed = options.onClosed;
  const hooks: GameHooks<S, A> = {
    ...options.hooks,
    closed: async (ctx) => {
      try {
        await userClosed?.(ctx);
      } finally {
        cleanupApp();
        userOnClosed?.();
      }
    },
  };

  let runtime: GameRuntime<S, A>;
  try {
    runtime = new GameRuntime<S, A>({
      game,
      initialState,
      history: options.history,
      stage: app.stage,
      viewport: initialViewport,
      hooks,
      keyboard: options.keyboard,
      keyboardTarget: options.keyboardTarget,
    });
  } catch (error) {
    cleanupApp();
    throw error;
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
        app.resize();
        sync();
      });
      observer.observe(elementTarget);
    }

    stopResize = () => {
      if (windowListener && windowTarget) {
        windowTarget.removeEventListener("resize", windowListener);
      }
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
    session: runtime.session,
    runtime,
    async destroy() {
      await runtime.unmount();
      cleanupApp();
    },
  };
}
