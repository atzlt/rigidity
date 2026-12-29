import { Application } from "pixi.js";
import type { ColorSource, RectangleLike } from "pixi.js";
import type { GameState, Session } from "../core";
import type { Game } from "./game";
import { GameRuntime, type GameHooks, type GameRuntimeOptions } from "./runtime";

/**
 * Options for starting a game with {@link play}.
 *
 * These options add canvas and resize behavior to the runtime's history,
 * hooks, and keyboard settings. `play` creates and destroys the Pixi
 * application. Pass a saved `history` to restore the level and its undo stack;
 * otherwise `initialState` starts a new session. Supply `viewport` and update
 * it through `runtime.setViewport()` to manage board layout yourself.
 *
 * @see GameRuntimeOptions
 * @see GameHandle
 */
export interface PlayOptions<S extends GameState, A> extends Omit<
  GameRuntimeOptions<S, A>,
  "game" | "initialState" | "stage" | "viewport"
> {
  /** Element the canvas is appended to. Defaults to `document.body`. */
  container?: HTMLElement;
  /** Resize target for the Pixi application. Defaults to `window`; use `null` for a fixed 800×600 canvas or pass an element. Used only when `viewport` is omitted. */
  resizeTo?: Window | HTMLElement | null;
  /** Explicit board area in app pixels. Defaults to the full app screen. Supplying it disables automatic resize tracking; the host calls `runtime.setViewport`. */
  viewport?: RectangleLike;
  /** Host-owned canvas background color passed to Pixi's `Application.init`. */
  background?: ColorSource;
  /** Called after the runtime finished teardown and the app was destroyed, after any `hooks.closed` callback. */
  onClosed?: () => void;
}

/**
 * The application, session, and runtime created by `play()`.
 *
 * Use `runtime` for game controls. Call `runtime.quit()` for the player-facing
 * quit path, or `destroy()` when the host is removing the game; only `quit()`
 * runs the game's `hooks.quit` callback.
 *
 * @see play
 * @see GameRuntime
 */
export interface GameHandle<S extends GameState, A> {
  /** Pixi application created for this mount. */
  app: Application;
  /** Session created or restored by the runtime. */
  session: Session<S, A>;
  /** Mounted runtime driving the game. */
  runtime: GameRuntime<S, A>;
  /** Calls `runtime.unmount()` (without `hooks.quit`) and destroys the app. Idempotent; resolves after teardown, `hooks.closed`, and `onClosed` complete. */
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
 * Starts a {@link Game} in a new Pixi application and returns its controls.
 *
 * `play` creates a Pixi `Application`, mounts a `GameRuntime` on its stage, and
 * appends the canvas to `options.container` (or `document.body`). It uses the
 * full app screen as the board viewport and tracks resizes unless an explicit
 * `viewport` is supplied. A saved `history` restores the session and undo
 * stack; without it, `initialState` starts a new session.
 *
 * Resize tracking is installed only when no explicit `viewport` is supplied:
 * with the default `window` target, window resizes measure `innerWidth` and
 * `innerHeight`; an element target measures `clientWidth` and `clientHeight`,
 * also listens for window resizes, and uses a `ResizeObserver` when available
 * to call `app.resize()` and resync the viewport; `resizeTo: null` uses a fixed
 * 800×600 canvas. With an explicit viewport, call
 * `handle.runtime.setViewport(rect)` from host layout code.
 *
 * If construction or mounting fails after the application is created, the
 * application is cleaned up before rejecting. The returned handle's `destroy()`
 * calls `runtime.unmount()` (running `hooks.closed` but not `hooks.quit`) and
 * destroys the app; both `runtime.quit()` and `handle.destroy()` invoke
 * `onClosed` after teardown.
 *
 * @see GameRuntime
 * @see GameHandle
 * @example
 * import { play } from "@atzlt/rigidity/pixi";
 *
 * const handle = await play(pushGame, parseLevel(levelText), {
 *   container: document.getElementById("app")!,
 *   resizeTo: document.getElementById("app")!,
 *   background: 0x0b1220,
 * });
 * handle.runtime.dispatch("right");
 * await handle.destroy();
 *
 * @example
 * // Restore a saved checkpoint with its undo stack:
 * const restored = await play(pushGame, history[0], {
 *   history,
 *   container: document.getElementById("app")!,
 *   keyboard: false,
 * });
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

  const initialViewport: RectangleLike = options.viewport ?? {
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

    const measure = (): RectangleLike => {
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
