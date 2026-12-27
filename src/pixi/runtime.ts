import { Assets, Container, Graphics, Point, Texture } from "pixi.js";
import {
  gridHeight,
  gridWidth,
  type Entity,
  type GameState,
  type Session,
  type Transition,
} from "../core";
import { createDefaultAnimator, type Animator, type AnimatorContext } from "./animator";
import { isEditableTarget, resolveKeymap, type Keymap } from "./input";
import { createCellOverlay, type CellOverlayHandle } from "./overlays";
import { resolveTheme, type ResolvedTheme } from "./theme";
import { createEntityView } from "./views";
import {
  ENTITY_Z_PER_ROW,
  LAYER_Z_DEFAULT,
  OVERLAY_Z_DEFAULT,
  type EntityView,
  type FallbackMode,
  type Presentation,
  type TextureRef,
  type ViewContext,
} from "./view";
import type { LayerInstance } from "./layers";

const FLOOR_Z = -20000;
const GRID_Z = -19000;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Awaitable<T> = T | Promise<T>;

export interface GameContext<S extends GameState = GameState> {
  session: Session<S>;
  runtime: GameRuntime<S>;
}

export interface GameHooks<S extends GameState = GameState> {
  /** After mount, before input is enabled. */
  start?(ctx: GameContext<S>): Awaitable<void>;
  /** After each step, undo, or reset has been applied and animated. */
  transition?(transition: Transition<S>, ctx: GameContext<S>): Awaitable<void>;
  /** After the transition that solved the level finished animating. */
  solved?(transition: Transition<S>, ctx: GameContext<S>): Awaitable<void>;
  /** Immediately when quit is requested, before teardown. Cancels animations. */
  quit?(ctx: GameContext<S>): Awaitable<void>;
  /** After input is detached, views are destroyed, and cleanup is done. */
  closed?(ctx: GameContext<S>): Awaitable<void>;
}

export interface GameRuntimeOptions<S extends GameState = GameState> {
  session: Session<S>;
  /** Host Pixi container the board is mounted into. */
  stage: Container;
  presentation?: Presentation<S>;
  /** Area of the stage in stage-local pixels where the board is laid out. */
  viewport: Rect;
  hooks?: GameHooks<S>;
  /** Attach keyboard controls. Defaults to true. */
  keyboard?: boolean;
  /** Element/window that receives keyboard listeners. Defaults to `window`. */
  keyboardTarget?: EventTarget;
}

interface LayerEntry<S extends GameState> {
  instance: LayerInstance<S>;
}

interface OverlayEntry<S extends GameState> {
  handle: CellOverlayHandle<S>;
}

/**
 * Mounts a session's board into a host stage. Handles input, view
 * reconciliation, animation, hooks, and viewport layout; the host owns the
 * Pixi Application and any HUD outside `viewport`.
 */
export class GameRuntime<S extends GameState = GameState> {
  readonly session: Session<S>;

  private readonly stage: Container;
  private readonly hooks: GameHooks<S>;
  private readonly presentation: Presentation<S>;
  private readonly theme: ResolvedTheme;
  private readonly keymap: Keymap;
  private readonly fallback: FallbackMode;
  private readonly cellSize: number;
  private readonly ctx: GameContext<S>;
  private readonly keyboardEnabled: boolean;
  private readonly keyboardTarget: EventTarget | null;

  private readonly root = new Container();
  private readonly background = new Graphics();
  private readonly board = new Container();
  private readonly floor = new Graphics();
  private readonly grid = new Graphics();
  private readonly entityLayer = new Container();
  private readonly viewMap = new Map<number, EntityView<S>>();
  private readonly pendingRemoval = new Set<number>();

  private viewCtx: ViewContext<S> | null = null;
  private layers: LayerEntry<S>[] = [];
  private overlays: OverlayEntry<S>[] = [];
  private animator: Animator<S> | null = null;

  private viewport: Rect;
  private mounted = false;
  private ready = false;
  private closing = false;
  private closed = false;
  private busy = false;
  private generation = 0;
  private mountPromise: Promise<void> | null = null;
  private closePromise: Promise<void> | null = null;
  private quitPromise: Promise<void> | null = null;
  private keyboardAttached = false;
  private animationCanceled = false;

  constructor(options: GameRuntimeOptions<S>) {
    this.session = options.session;
    this.stage = options.stage;
    this.hooks = options.hooks ?? {};
    this.presentation = options.presentation ?? {};
    this.theme = resolveTheme(this.presentation.theme);
    this.keymap = resolveKeymap(this.presentation.keymap);
    this.fallback = this.presentation.fallback ?? "placeholder";
    this.cellSize = this.theme.cellWidth;
    this.keyboardEnabled = options.keyboard ?? true;
    this.keyboardTarget = options.keyboardTarget ?? (typeof window !== "undefined" ? window : null);
    this.viewport = { ...options.viewport };
    this.ctx = { session: this.session, runtime: this };

    this.board.sortableChildren = true;
    this.entityLayer.sortableChildren = true;
    this.floor.zIndex = FLOOR_Z;
    this.grid.zIndex = GRID_Z;
    this.entityLayer.zIndex = 0;
    this.board.addChild(this.floor, this.grid, this.entityLayer);
    this.root.addChild(this.background, this.board);
  }

  get state(): S {
    return this.session.state;
  }

  get status(): "unsolved" | "solved" {
    return this.session.status;
  }

  /** True while the runtime is mounted, started, not animating, and unsolved. */
  get inputEnabled(): boolean {
    return this.canInput();
  }

  get currentViewport(): Readonly<Rect> {
    return this.viewport;
  }

  /** The live view for an entity id, if it currently has one. */
  viewOf(entityId: number): EntityView<S> | undefined {
    return this.viewMap.get(entityId);
  }

  private canInput(): boolean {
    return (
      this.mounted &&
      this.ready &&
      !this.busy &&
      !this.closing &&
      this.session.status === "unsolved"
    );
  }

  private resolveTexture = (ref: TextureRef): Texture => {
    if (typeof ref !== "string") return ref;
    if (Assets.cache.has(ref)) return Assets.get<Texture>(ref);
    return Texture.from(ref);
  };

  private createViewContext(): ViewContext<S> {
    const session = this.session;
    const map = session.state.map;
    return {
      theme: this.theme,
      cellSize: this.cellSize,
      gridWidth: gridWidth(map),
      gridHeight: gridHeight(map),
      board: this.board,
      get state() {
        return session.state;
      },
      cellToWorld: (x, y) => new Point(x * this.cellSize, y * this.cellSize),
      cellCenter: (x, y) => new Point((x + 0.5) * this.cellSize, (y + 0.5) * this.cellSize),
      texture: this.resolveTexture,
    };
  }

  private buildScene(): void {
    this.viewCtx = this.createViewContext();
    this.drawBoard(this.session.state.map);

    for (const spec of this.presentation.layers ?? []) {
      const instance = spec.create(this.viewCtx);
      instance.container.zIndex = spec.zIndex ?? LAYER_Z_DEFAULT;
      this.board.addChild(instance.container);
      this.layers.push({ instance });
      instance.update?.(this.session.state, undefined);
    }

    for (const spec of this.presentation.overlays ?? []) {
      const handle = createCellOverlay(spec, this.theme);
      handle.container.zIndex = spec.zIndex ?? OVERLAY_Z_DEFAULT;
      this.board.addChild(handle.container);
      this.overlays.push({ handle });
      handle.update(this.session.state, undefined);
    }

    const animatorCtx: AnimatorContext<S> = {
      theme: this.theme,
      cellSize: this.cellSize,
      context: this.viewCtx,
      session: this.session,
      views: this.viewMap,
      positionOf: (entity) => new Point(entity.pos.x * this.cellSize, entity.pos.y * this.cellSize),
      snap: (state) => this.snap(state),
    };
    const animatorFactory = this.presentation.animator ?? createDefaultAnimator;
    this.animator = animatorFactory(animatorCtx);

    for (const entity of this.session.state.entities) {
      this.addView(entity, this.session.state, undefined);
    }
  }

  private drawBoard(map: boolean[][]): void {
    const cell = this.cellSize;
    const cols = gridWidth(map);
    const rows = gridHeight(map);

    this.floor.clear();
    let hasFloor = false;
    for (let y = 0; y < map.length; y++) {
      const row = map[y];
      for (let x = 0; x < row.length; x++) {
        if (!row[x]) continue;
        this.floor.rect(x * cell, y * cell, cell, cell);
        hasFloor = true;
      }
    }
    if (hasFloor) this.floor.fill({ color: this.theme.floor });

    this.grid.clear();
    if (cols > 0 && rows > 0 && this.theme.gridAlpha > 0) {
      for (let x = 0; x <= cols; x++) {
        this.grid.moveTo(x * cell, 0).lineTo(x * cell, rows * cell);
      }
      for (let y = 0; y <= rows; y++) {
        this.grid.moveTo(0, y * cell).lineTo(cols * cell, y * cell);
      }
      this.grid.stroke({
        width: 1,
        color: this.theme.gridColor,
        alpha: this.theme.gridAlpha,
      });
    }
  }

  private destroyScene(): void {
    this.viewMap.forEach((view) => this.destroyView(view));
    this.viewMap.clear();
    this.pendingRemoval.clear();

    for (const entry of this.layers) {
      entry.instance.destroy?.();
      if (!entry.instance.container.destroyed) {
        entry.instance.container.removeFromParent();
        entry.instance.container.destroy({ children: true });
      }
    }
    this.layers = [];

    for (const entry of this.overlays) entry.handle.destroy();
    this.overlays = [];

    this.animator = null;
    this.viewCtx = null;

    this.root.removeFromParent();
    if (!this.root.destroyed) this.root.destroy({ children: true });
  }

  private destroyView(view: EntityView<S>): void {
    view.destroy?.();
    if (!view.container.destroyed) {
      view.container.removeFromParent();
      view.container.destroy({ children: true });
    }
  }

  private addView(entity: Entity, state: S, transition: Transition<S> | undefined): void {
    if (!this.viewCtx) return;
    const definition = this.presentation.views?.[entity.type];
    const view = createEntityView(definition, this.viewCtx, entity, this.fallback);
    const container = view.container;
    container.alpha = 1;
    this.entityLayer.addChild(container);
    this.viewMap.set(entity.id, view);
    this.updateView(view, entity, state, transition, false);
  }

  private updateView(
    view: EntityView<S>,
    entity: Entity,
    state: S,
    transition: Transition<S> | undefined,
    keepPosition: boolean,
  ): void {
    if (view.managed !== false) {
      if (!keepPosition) {
        view.container.position.set(entity.pos.x * this.cellSize, entity.pos.y * this.cellSize);
      }
      const bias = view.zBias?.(entity, state) ?? 0;
      view.container.zIndex = entity.pos.y * ENTITY_Z_PER_ROW + bias;
    }
    view.update?.(entity, state, transition);
  }

  private cancelAnimation(): void {
    if (this.animationCanceled) return;
    this.animationCanceled = true;
    this.animator?.cancel?.();
  }

  /** Runs one lifecycle hook; failures are logged and never stop the pipeline. */
  private async runHook(name: string, hook: () => Awaitable<void> | undefined): Promise<void> {
    try {
      await hook();
    } catch (error) {
      console.error(`rigidity: ${name} hook failed`, error);
    }
  }

  /** Places all surviving views at their after-state positions and props. */
  private snap(state: S): void {
    for (const entity of state.entities) {
      const view = this.viewMap.get(entity.id);
      if (!view) continue;
      view.container.alpha = 1;
      this.updateView(view, entity, state, undefined, false);
    }
  }

  private reconcile(transition: Transition<S>): void {
    const { before, after, diff } = transition;

    this.pendingRemoval.clear();
    for (const entity of diff.removed) this.pendingRemoval.add(entity.id);

    // Surviving views take their after-state props, but moved containers stay
    // at their before positions until the animator moves them.
    const movedIds = new Set(diff.moved.map(({ after: entity }) => entity.id));
    const previousById = new Map(before.entities.map((entity) => [entity.id, entity]));

    for (const entity of after.entities) {
      const previous = previousById.get(entity.id);
      if (!previous) continue;
      const view = this.viewMap.get(entity.id);
      if (!view || this.pendingRemoval.has(entity.id)) continue;
      if (previous.type !== entity.type) {
        // Same id, different entity kind: replace the view definition.
        this.destroyView(view);
        this.viewMap.delete(entity.id);
        this.addView(entity, after, transition);
        continue;
      }
      this.updateView(view, entity, after, transition, movedIds.has(entity.id));
    }

    for (const entity of diff.added) {
      const view = this.viewMap.get(entity.id);
      if (view) {
        this.updateView(view, entity, after, transition, false);
      } else {
        this.addView(entity, after, transition);
      }
    }

    for (const entry of this.overlays) entry.handle.update(after, transition);
    for (const entry of this.layers) entry.instance.update?.(after, transition);
  }

  private finalize(transition: Transition<S>): void {
    for (const id of this.pendingRemoval) {
      const view = this.viewMap.get(id);
      if (view) {
        this.destroyView(view);
        this.viewMap.delete(id);
      }
    }
    this.pendingRemoval.clear();
    this.snap(transition.after);
  }

  private async runTransition(transition: Transition<S>): Promise<void> {
    const generation = ++this.generation;
    this.busy = true;

    try {
      this.reconcile(transition);
      try {
        await this.animator?.play(transition);
      } catch (error) {
        console.error("rigidity: animator failed", error);
      }
      if (generation !== this.generation || this.closing) return;

      this.finalize(transition);

      await this.runHook("transition", () => this.hooks.transition?.(transition, this.ctx));
      if (generation !== this.generation || this.closing) return;

      if (transition.kind === "step" && this.session.status === "solved") {
        await this.runHook("solved", () => this.hooks.solved?.(transition, this.ctx));
      }
    } catch (error) {
      console.error("rigidity: transition failed", error);
    } finally {
      if (generation === this.generation) this.busy = false;
    }
  }

  /** Applies a game action. Returns null when rejected or while input is locked. */
  dispatch(action: string): Transition<S> | null {
    if (!this.canInput()) return null;
    const transition = this.session.dispatch(action);
    if (!transition) return null;
    void this.runTransition(transition);
    return transition;
  }

  undo(): Transition<S> | null {
    if (!this.canInput()) return null;
    const transition = this.session.undo();
    if (!transition) return null;
    void this.runTransition(transition);
    return transition;
  }

  reset(): Transition<S> | null {
    if (!this.canInput()) return null;
    const transition = this.session.reset();
    if (!transition) return null;
    void this.runTransition(transition);
    return transition;
  }

  setViewport(viewport: Rect): void {
    this.viewport = { ...viewport };
    if (this.viewCtx) this.applyLayout();
  }

  private applyLayout(): void {
    const { x, y, width, height } = this.viewport;
    const cell = this.cellSize;

    this.background.clear();
    if (this.theme.backgroundAlpha > 0 && width > 0 && height > 0) {
      this.background.rect(x, y, width, height).fill({
        color: this.theme.background,
        alpha: this.theme.backgroundAlpha,
      });
    }

    const map = this.session.state.map;
    const boardWidth = gridWidth(map) * cell;
    const boardHeight = gridHeight(map) * cell;

    let scale = 1;
    if (this.theme.fit && boardWidth > 0 && boardHeight > 0 && width > 0 && height > 0) {
      scale = Math.min(width / boardWidth, height / boardHeight, this.theme.maxScale);
      if (!Number.isFinite(scale) || scale <= 0) scale = 1;
    }

    this.board.scale.set(scale);
    this.board.position.set(
      x + (width - boardWidth * scale) / 2,
      y + (height - boardHeight * scale) / 2,
    );
  }

  mount(): Promise<void> {
    if (this.mountPromise) return this.mountPromise;
    if (this.closed || this.closing) return Promise.resolve();
    this.mountPromise = this.doMount();
    return this.mountPromise;
  }

  private async doMount(): Promise<void> {
    this.buildScene();
    this.applyLayout();
    this.stage.addChild(this.root);
    this.mounted = true;
    if (this.keyboardEnabled) this.attachKeyboard();

    await this.runHook("start", () => this.hooks.start?.(this.ctx));
    if (this.mounted && !this.closing) {
      this.ready = true;
    }
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!this.mounted || this.closing) return;
    if (isEditableTarget(event.target)) return;

    const key = event.key;
    if (event.repeat) return;

    if (this.keymap.quit.includes(key)) {
      event.preventDefault();
      void this.quit();
      return;
    }

    if (!this.canInput()) return;

    const action = this.keymap.actions[key];
    if (action !== undefined) {
      event.preventDefault();
      this.dispatch(action);
      return;
    }
    if (this.keymap.undo.includes(key)) {
      event.preventDefault();
      this.undo();
      return;
    }
    if (this.keymap.reset.includes(key)) {
      event.preventDefault();
      this.reset();
    }
  };

  private attachKeyboard(): void {
    if (this.keyboardAttached || !this.keyboardTarget) return;
    this.keyboardTarget.addEventListener("keydown", this.handleKeyDown as EventListener);
    this.keyboardAttached = true;
  }

  private detachKeyboard(): void {
    if (!this.keyboardAttached || !this.keyboardTarget) return;
    this.keyboardTarget.removeEventListener("keydown", this.handleKeyDown as EventListener);
    this.keyboardAttached = false;
  }

  private beginClosing(): void {
    this.closing = true;
    this.ready = false;
    this.busy = true;
    this.generation++;
    this.detachKeyboard();
    this.cancelAnimation();
  }

  private teardown(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    this.destroyScene();
    this.mounted = false;

    this.closePromise = (async () => {
      await this.runHook("closed", () => this.hooks.closed?.(this.ctx));
      this.closed = true;
    })();
    return this.closePromise;
  }

  /** Requests quit: runs the quit hook immediately, cancels animations, then tears down. */
  quit(): Promise<void> {
    if (this.quitPromise) return this.quitPromise;
    if (this.closePromise) return this.closePromise;
    if (this.closed) return Promise.resolve();

    this.beginClosing();
    this.quitPromise = (async () => {
      await this.runHook("quit", () => this.hooks.quit?.(this.ctx));
      await this.teardown();
    })();
    return this.quitPromise;
  }

  /** Tears down views, input, and layers, then runs the closed hook. Idempotent. */
  unmount(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    if (this.quitPromise) return this.quitPromise;
    if (this.closed) return Promise.resolve();

    this.beginClosing();
    return this.teardown();
  }
}
