import { cloneDeep } from "lodash";
import type { SessionHistory } from "../../src/core";
import { play, type Game, type GameHandle, type GameHooks } from "../../src/pixi";
import { createLevelState, type AdvancedAction, type LevelState } from "./level";
import { advancedPresentation } from "./presentation";
import { advancedRules } from "./rules";

export const game: Game<LevelState, AdvancedAction> = {
  rules: advancedRules,
  presentation: advancedPresentation,
};

export interface AdvancedGameOptions {
  /** Element each level's Pixi application fills. */
  container: HTMLElement;
  /** Called after a level finishes mounting. */
  onLevel?: (levelId: number) => void;
}

interface PortalCheckpoint {
  levelId: number;
  history: SessionHistory<LevelState>;
}

/**
 * Host controller for the multi-level example. Each level has its own runtime
 * and session history. Same-level undo and reset run in place. A portal
 * crossing saves a cloned checkpoint of the current room's history without the
 * portal step; undo restores that checkpoint only after the active room's own
 * history is exhausted.
 */
export class AdvancedGame {
  private handle: GameHandle<LevelState, AdvancedAction> | null = null;
  private levelId = 0;
  private readonly portalHistory: PortalCheckpoint[] = [];
  private switching = false;
  private disposed = false;
  private generation = 0;
  private task: Promise<void> | null = null;

  constructor(private readonly options: AdvancedGameOptions) {}

  /** Mounts the first level. */
  async start(): Promise<void> {
    const task = this.enterLevel(0, [createLevelState(0)], game);
    this.track(task);
    await task;
  }

  /** Sends a movement action to the current level runtime. */
  move(action: AdvancedAction): void {
    if (!this.handle || this.switching || this.disposed) return;
    const transition = this.handle.runtime.dispatch(action);
    if (!transition) return;

    // The portal step is committed as soon as dispatch accepts it. Lock host
    // controls until the slide finishes and the next level mounts so reset or
    // undo cannot interrupt the crossing.
    const portal = transition.deltas.find((delta) => delta.type === "portal");
    if (portal && typeof portal.toLevel === "number") {
      this.switching = true;
    }
  }

  /** Undoes the active level first; when its history ends, restores the previous portal checkpoint. */
  undo(): void {
    if (!this.handle || this.switching || this.disposed) return;

    if (this.handle.session.canUndo) {
      this.handle.runtime.undo();
      return;
    }

    const checkpoint = this.portalHistory.pop();
    if (!checkpoint) return;
    this.switching = true;
    this.switchTo(checkpoint.levelId, checkpoint.history, game);
  }

  /** Resets the active level in place through its session history. */
  reset(): void {
    if (!this.handle || this.switching || this.disposed) return;
    this.handle.runtime.reset();
  }

  /** Tears down the current level and closes the host game. */
  async quit(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.generation++;
    const pending = this.task;
    const handle = this.handle;
    this.handle = null;
    if (pending) await pending.catch(() => undefined);
    if (handle) await handle.runtime.quit();
  }

  private track(task: Promise<void>): void {
    this.task = task;
    const clear = () => {
      if (this.task === task) this.task = null;
    };
    void task.then(clear, clear);
  }

  private switchTo(
    levelId: number,
    history: SessionHistory<LevelState>,
    definition: Game<LevelState, AdvancedAction>,
  ): void {
    const task = this.enterLevel(levelId, history, definition);
    this.track(task);
    void task.catch((error) => {
      console.error("rigidity: level switch failed", error);
    });
  }

  private hooksFor(generation: number): GameHooks<LevelState, AdvancedAction> {
    return {
      transition: (transition, ctx) => {
        if (this.disposed || generation !== this.generation) return;
        const portal = transition.deltas.find((delta) => delta.type === "portal");
        if (!portal || typeof portal.toLevel !== "number") return;

        // Discard the step onto the portal: restoring this room puts the
        // player back at the state before that crossing.
        this.portalHistory.push({
          levelId: this.levelId,
          history: cloneDeep(ctx.session.history.slice(0, -1)),
        });
        const target = portal.toLevel;
        // Let the current transition finish before tearing this level down.
        setTimeout(() => {
          if (this.disposed || generation !== this.generation) return;
          this.switchTo(target, [createLevelState(target)], game);
        }, 0);
      },
    };
  }

  private async enterLevel(
    levelId: number,
    history: SessionHistory<LevelState>,
    definition: Game<LevelState, AdvancedAction>,
  ): Promise<void> {
    const generation = ++this.generation;
    const previous = this.handle;
    this.handle = null;
    if (previous) await previous.destroy();
    if (this.disposed || generation !== this.generation) return;

    let handle: GameHandle<LevelState, AdvancedAction>;
    try {
      handle = await play(definition, history[0], {
        container: this.options.container,
        resizeTo: this.options.container,
        history,
        background: 0x0b1220,
        keyboard: false,
        hooks: this.hooksFor(generation),
      });
    } catch (error) {
      if (generation === this.generation) this.switching = false;
      throw error;
    }
    if (this.disposed || generation !== this.generation) {
      await handle.destroy();
      return;
    }
    this.handle = handle;
    this.levelId = levelId;
    this.switching = false;
    this.options.onLevel?.(levelId);
  }
}
