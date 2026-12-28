import { Assets, Container, Texture } from "pixi.js";
import {
  createSession,
  gridHeight,
  gridWidth,
  type Entity,
  restoreSession,
  type GameState,
  type Session,
  type SessionHistory,
  type Transition,
} from "../core";
import {
  createDefaultAnimator,
  type Animator,
  type AnimatorContext,
  type AnimatorFactory,
} from "./animator";
import type { Game } from "./game";
import { isEditableTarget, type InputBindings } from "./input";
import {
  boardLayer,
  entityLayer,
  type EntityLayerDefinition,
  type Layer,
  type LayerDefinition,
} from "./layers";
import {
  cellRect,
  fitProjection,
  type Projection,
  type ProjectionFactory,
  type Rect,
} from "./projection";
import type { Presentation } from "./presentation";
import {
  createEntityVisual,
  type EntityHandle,
  type TextureRef,
  type VisualContext,
} from "./visual";

/** A value that may be returned directly or through a promise. */
export type Awaitable<T> = T | Promise<T>;

/** Session and runtime passed to lifecycle hooks and presentation callbacks. */
export interface GameContext<S extends GameState, A> {
  session: Session<S, A>;
  runtime: GameRuntime<S, A>;
}

/** Optional runtime lifecycle callbacks; each may be synchronous or asynchronous. */
export interface GameHooks<S extends GameState, A> {
  /** After mount and presentation `enter`, before input is enabled. */
  start?(ctx: GameContext<S, A>): Awaitable<void>;
  /** After each step, undo, or reset has been applied and animated. */
  transition?(transition: Transition<S, A>, ctx: GameContext<S, A>): Awaitable<void>;
  /** After the solved presentation has finished. */
  solved?(transition: Transition<S, A>, ctx: GameContext<S, A>): Awaitable<void>;
  /** Immediately when quit is requested, before teardown. Cancels animations. */
  quit?(ctx: GameContext<S, A>): Awaitable<void>;
  /** After input is detached, visuals are destroyed, and cleanup is done. */
  closed?(ctx: GameContext<S, A>): Awaitable<void>;
}

/** Constructor options for `GameRuntime`. The host owns the stage and HUD. */
export interface GameRuntimeOptions<S extends GameState, A> {
  game: Game<S, A>;
  initialState: S;
  /**
   * Saved session history from initial to current. When supplied, the runtime
   * restores its session from this history instead of starting fresh from
   * `initialState`.
   */
  history?: SessionHistory<S>;
  /** Host Pixi container the scene is mounted into. */
  stage: Container;
  /** Area of the stage in stage-local pixels used by the projection. */
  viewport: Rect;
  /** Optional runtime lifecycle hooks. */
  hooks?: GameHooks<S, A>;
  /** Attach keyboard controls. Defaults to true. */
  keyboard?: boolean;
  /** Element/window that receives keyboard listeners. Defaults to `window`. */
  keyboardTarget?: EventTarget;
}

interface HostEntry<S extends GameState, A> extends EntityHandle<S, A> {
  entity: Entity;
  stateIndex: number;
  layer: RuntimeEntityLayer<S>;
  pending: boolean;
  keep: boolean;
}

interface RuntimeCustomLayer<S extends GameState, A> {
  kind: "custom";
  root: Container;
  instance: Layer<S, A>;
}

interface RuntimeEntityLayer<S extends GameState> {
  kind: "entity";
  root: Container;
  include: (entity: Entity, state: S) => boolean;
}

type RuntimeLayer<S extends GameState, A> = RuntimeCustomLayer<S, A> | RuntimeEntityLayer<S>;

function isEntityLayerDefinition<S extends GameState, A>(
  definition: LayerDefinition<S, A>,
): definition is EntityLayerDefinition<S> {
  return "kind" in definition && definition.kind === "entity-layer";
}

/**
 * Mounts a session's visuals into a host stage. Handles input, projection,
 * layers, entity visual reconciliation, animation, presentation lifecycle, and
 * runtime hooks; the host owns the Pixi Application and any HUD.
 */
export class GameRuntime<S extends GameState, A> {
  /** The session driven by this runtime. */
  readonly session: Session<S, A>;

  private readonly presentation: Presentation<S, A>;
  private readonly hooks: GameHooks<S, A>;
  private readonly bindings: InputBindings<A>;
  private readonly stage: Container;
  private readonly projectionFactory: ProjectionFactory;
  private readonly ctx: GameContext<S, A>;
  private readonly keyboardEnabled: boolean;
  private readonly keyboardTarget: EventTarget | null;
  private readonly shared = new Map<unknown, unknown>();

  private readonly root = new Container();
  private readonly layers: RuntimeLayer<S, A>[] = [];
  private readonly hosts = new Map<number, HostEntry<S, A>>();
  private pendingRemoval: HostEntry<S, A>[] = [];

  private visualContext!: VisualContext<S>;
  private currentProjection!: Projection;
  private columns = 0;
  private rows = 0;
  private viewport: Rect;
  private animator: Animator<S, A> | null = null;

  private sceneBuilt = false;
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

  /** Creates a runtime; call `mount()` to build the scene and attach input. */
  constructor(options: GameRuntimeOptions<S, A>) {
    this.presentation = options.game.presentation;
    this.hooks = options.hooks ?? {};
    this.session = options.history
      ? restoreSession(options.game.rules, options.history)
      : createSession(options.game.rules, options.initialState);
    this.bindings = this.presentation.input ?? {};
    this.stage = options.stage;
    this.projectionFactory = this.presentation.projection ?? fitProjection();
    this.keyboardEnabled = options.keyboard ?? true;
    this.keyboardTarget = options.keyboardTarget ?? (typeof window !== "undefined" ? window : null);
    this.viewport = { ...options.viewport };
    this.ctx = { session: this.session, runtime: this };
  }

  /** The current state of the underlying session. */
  get state(): S {
    return this.session.state;
  }

  /** The current completion status of the underlying session. */
  get status(): "unsolved" | "solved" {
    return this.session.status;
  }

  /** True while the runtime can accept game actions (mounted, started, idle, unsolved). */
  get inputEnabled(): boolean {
    return this.canAct();
  }

  /** The viewport rectangle currently used to lay out the board. */
  get currentViewport(): Readonly<Rect> {
    return this.viewport;
  }

  /** The active logical-to-screen projection. */
  get projection(): Projection {
    return this.currentProjection;
  }

  /** Live handle for an entity id, if it currently has a visual host. */
  entity(entityId: number): EntityHandle<S, A> | undefined {
    return this.hosts.get(entityId);
  }

  /** Game actions wait until any running transition and its hooks have settled. */
  private canAct(): boolean {
    return (
      this.mounted &&
      this.ready &&
      !this.busy &&
      !this.closing &&
      this.session.status === "unsolved"
    );
  }

  /** Undo, reset, and quit remain available while a transition is animating. */
  private canControl(): boolean {
    return this.mounted && !this.closing;
  }

  private resolveTexture = (ref: TextureRef): Texture => {
    if (typeof ref !== "string") return ref;
    if (Assets.cache.has(ref)) return Assets.get<Texture>(ref);
    return Texture.from(ref);
  };

  private computeProjection(state: S): Projection {
    this.columns = gridWidth(state.map);
    this.rows = gridHeight(state.map);
    return this.projectionFactory({
      viewport: { ...this.viewport },
      columns: this.columns,
      rows: this.rows,
    });
  }

  private buildScene(): void {
    const context = {
      shared: this.shared,
      texture: this.resolveTexture,
    } as VisualContext<S>;
    Object.defineProperties(context, {
      projection: { get: () => this.currentProjection, enumerable: true },
      state: { get: () => this.session.state, enumerable: true },
    });
    this.visualContext = context;
    this.currentProjection = this.computeProjection(this.session.state);

    const definitions: LayerDefinition<S, A>[] = this.presentation.layers ?? [
      boardLayer<S, A>(),
      entityLayer<S>(),
    ];

    for (const definition of definitions) {
      if (isEntityLayerDefinition(definition)) {
        const layerRoot = new Container();
        layerRoot.sortableChildren = true;
        this.root.addChild(layerRoot);
        const layer: RuntimeEntityLayer<S> = {
          kind: "entity",
          root: layerRoot,
          include: definition.include,
        };
        this.layers.push(layer);
      } else {
        const instance = definition.create(this.visualContext);
        this.root.addChild(instance.root);
        this.layers.push({ kind: "custom", root: instance.root, instance });
      }
    }

    for (const layer of this.layers) {
      if (layer.kind === "custom") layer.instance.layout?.(this.currentProjection);
    }

    const state = this.session.state;
    for (let index = 0; index < state.entities.length; index++) {
      const entity = state.entities[index];
      const layer = this.layerForEntity(entity, state);
      if (!layer) continue;
      this.createHost(entity, layer, index);
    }

    this.updateCustomLayers(state, undefined);
    this.sortEntityLayers(state);

    const animatorCtx = {
      shared: this.shared,
      texture: this.resolveTexture,
      entity: (id: number) => this.hosts.get(id),
    } as AnimatorContext<S, A>;
    Object.defineProperty(animatorCtx, "projection", {
      get: () => this.currentProjection,
      enumerable: true,
    });
    const animatorFactory: AnimatorFactory<S, A> =
      this.presentation.animator ?? createDefaultAnimator<S, A>();
    this.animator = animatorFactory(animatorCtx);
    this.sceneBuilt = true;
  }

  private layerForEntity(entity: Entity, state: S): RuntimeEntityLayer<S> | undefined {
    let match: RuntimeEntityLayer<S> | undefined;
    for (const layer of this.layers) {
      if (layer.kind !== "entity") continue;
      if (!layer.include(entity, state)) continue;
      if (match) {
        throw new Error(
          `rigidity: entity ${entity.id} (${entity.type}) matches multiple entity layers`,
        );
      }
      match = layer;
    }
    return match;
  }

  private createHost(
    entity: Entity,
    layer: RuntimeEntityLayer<S>,
    stateIndex: number,
  ): HostEntry<S, A> {
    const visual = createEntityVisual(
      this.presentation.entityVisuals?.[entity.type],
      this.visualContext,
      entity,
    );
    const host = new Container();
    host.addChild(visual.root);
    const rect = cellRect(this.currentProjection, entity.pos.x, entity.pos.y);
    host.position.set(rect.x, rect.y);
    host.alpha = 1;
    layer.root.addChild(host);

    const entry: HostEntry<S, A> = {
      id: entity.id,
      host,
      visual,
      entity,
      stateIndex,
      layer,
      pending: false,
      keep: true,
    };
    this.hosts.set(entity.id, entry);
    visual.layout?.(this.currentProjection);
    return entry;
  }

  private destroyHost(entry: HostEntry<S, A>): void {
    entry.visual.destroy?.();
    entry.host.removeFromParent();
    if (!entry.host.destroyed) entry.host.destroy({ children: true });
    if (this.hosts.get(entry.id) === entry) this.hosts.delete(entry.id);
  }

  private destroyScene(): void {
    for (const entry of this.hosts.values()) this.destroyHost(entry);
    this.hosts.clear();
    this.pendingRemoval = [];

    for (const layer of this.layers) {
      if (layer.kind === "custom") {
        layer.instance.destroy?.();
      }
      if (!layer.root.destroyed) {
        layer.root.removeFromParent();
        layer.root.destroy({ children: true });
      }
    }
    this.layers.length = 0;

    this.animator = null;
    this.sceneBuilt = false;
    this.root.removeFromParent();
    if (!this.root.destroyed) this.root.destroy({ children: true });
  }

  private sortEntityLayers(state: S): void {
    const stateIndex = new Map(state.entities.map((entity, index) => [entity.id, index]));
    const projection = this.currentProjection;

    for (const layer of this.layers) {
      if (layer.kind !== "entity") continue;
      const entries = [...this.hosts.values()].filter((entry) => entry.layer === layer);
      entries.sort((a, b) => {
        const rowA = cellRect(projection, a.entity.pos.x, a.entity.pos.y).y;
        const rowB = cellRect(projection, b.entity.pos.x, b.entity.pos.y).y;
        if (rowA !== rowB) return rowA - rowB;
        const orderA = a.visual.order?.(a.entity, state) ?? 0;
        const orderB = b.visual.order?.(b.entity, state) ?? 0;
        if (orderA !== orderB) return orderA - orderB;
        const indexA = stateIndex.get(a.id) ?? a.stateIndex;
        const indexB = stateIndex.get(b.id) ?? b.stateIndex;
        if (indexA !== indexB) return indexA - indexB;
        return a.id - b.id;
      });
      entries.forEach((entry, index) => {
        entry.host.zIndex = index;
      });
      layer.root.sortChildren();
    }
  }

  private updateCustomLayers(state: S, transition: Transition<S, A> | undefined): void {
    for (const layer of this.layers) {
      if (layer.kind === "custom") layer.instance.update?.(state, transition);
    }
  }

  private layoutScene(state: S): void {
    const projection = this.currentProjection;
    for (const layer of this.layers) {
      if (layer.kind === "custom") layer.instance.layout?.(projection);
    }
    for (const entry of this.hosts.values()) {
      const rect = cellRect(projection, entry.entity.pos.x, entry.entity.pos.y);
      entry.host.position.set(rect.x, rect.y);
      entry.visual.layout?.(projection);
    }
    this.sortEntityLayers(state);
  }

  private cancelAnimation(): void {
    this.animator?.cancel?.();
  }

  private async runHook(name: string, hook: () => Awaitable<void> | undefined): Promise<void> {
    try {
      await hook();
    } catch (error) {
      console.error(`rigidity: ${name} hook failed`, error);
    }
  }

  private async runLifecycle(
    name: string,
    callback: () => Awaitable<void> | undefined,
  ): Promise<void> {
    try {
      await callback();
    } catch (error) {
      console.error(`rigidity: presentation ${name} failed`, error);
    }
  }

  private reconcile(transition: Transition<S, A>): void {
    const { before, after } = transition;

    const previousColumns = this.columns;
    const previousRows = this.rows;
    const afterColumns = gridWidth(after.map);
    const afterRows = gridHeight(after.map);
    if (afterColumns !== previousColumns || afterRows !== previousRows) {
      this.currentProjection = this.computeProjection(after);
      this.layoutScene(this.session.state);
    }

    for (const entry of this.hosts.values()) {
      entry.pending = false;
      entry.keep = false;
    }
    this.pendingRemoval = [];

    const previousById = new Map(before.entities.map((entity) => [entity.id, entity]));
    const afterIndex = new Map(after.entities.map((entity, index) => [entity.id, index]));

    for (const entity of after.entities) {
      const target = this.layerForEntity(entity, after);
      if (!target) continue;

      let existing = this.hosts.get(entity.id);
      const previous = previousById.get(entity.id);

      if (existing && (existing.layer !== target || existing.entity.type !== entity.type)) {
        this.destroyHost(existing);
        existing = undefined;
      }

      if (existing) {
        existing.entity = entity;
        existing.stateIndex = afterIndex.get(entity.id) ?? existing.stateIndex;
        existing.keep = true;
        if (!previous) {
          const rect = cellRect(this.currentProjection, entity.pos.x, entity.pos.y);
          existing.host.position.set(rect.x, rect.y);
        }
        continue;
      }

      this.createHost(entity, target, afterIndex.get(entity.id) ?? 0);
    }

    for (const entry of this.hosts.values()) {
      if (!entry.keep) {
        entry.pending = true;
        this.pendingRemoval.push(entry);
      }
    }

    this.sortEntityLayers(after);
    this.updateCustomLayers(after, transition);
  }

  private finalize(transition: Transition<S, A>): void {
    for (const entry of this.pendingRemoval) {
      if (entry.pending) {
        entry.pending = false;
        this.destroyHost(entry);
      }
    }
    this.pendingRemoval = [];

    this.sortEntityLayers(transition.after);
    this.updateCustomLayers(transition.after, undefined);
  }

  private async runTransition(transition: Transition<S, A>): Promise<void> {
    const wasBusy = this.busy;
    const generation = ++this.generation;
    if (wasBusy) this.cancelAnimation();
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
        await this.runLifecycle("solved", () => this.presentation.lifecycle?.solved?.(this.ctx));
        if (generation !== this.generation || this.closing) return;
        await this.runHook("solved", () => this.hooks.solved?.(transition, this.ctx));
      }
    } catch (error) {
      console.error("rigidity: transition failed", error);
    } finally {
      if (generation === this.generation) this.busy = false;
    }
  }

  /** Applies a game action. Returns null when rejected or while an animation is pending. */
  dispatch(action: A): Transition<S, A> | null {
    if (!this.canAct()) return null;
    const transition = this.session.dispatch(action);
    if (!transition) return null;
    void this.runTransition(transition);
    return transition;
  }

  /** Undoes the last state change, interrupting an in-flight transition if needed. */
  undo(): Transition<S, A> | null {
    if (!this.canControl()) return null;
    const transition = this.session.undo();
    if (!transition) return null;
    void this.runTransition(transition);
    return transition;
  }

  /** Resets to the initial state, interrupting an in-flight transition if needed. */
  reset(): Transition<S, A> | null {
    if (!this.canControl()) return null;
    const transition = this.session.reset();
    if (!transition) return null;
    void this.runTransition(transition);
    return transition;
  }

  /** Updates the host-provided board area and rebuilds the projection. */
  setViewport(viewport: Rect): void {
    this.viewport = { ...viewport };
    if (!this.sceneBuilt) return;
    if (this.busy) this.cancelAnimation();
    this.currentProjection = this.computeProjection(this.session.state);
    this.layoutScene(this.session.state);
  }

  /** Builds the scene, attaches input, and runs the presentation enter + start hooks. Idempotent. */
  mount(): Promise<void> {
    if (this.mountPromise) return this.mountPromise;
    if (this.closed || this.closing) return Promise.resolve();
    this.mountPromise = this.doMount();
    return this.mountPromise;
  }

  private async doMount(): Promise<void> {
    try {
      this.buildScene();
      this.stage.addChild(this.root);
      this.mounted = true;
      if (this.keyboardEnabled) this.attachKeyboard();

      await this.runLifecycle("enter", () => this.presentation.lifecycle?.enter?.(this.ctx));
      if (this.closing) return;

      await this.runHook("start", () => this.hooks.start?.(this.ctx));
      if (this.mounted && !this.closing) {
        this.ready = true;
      }
    } catch (error) {
      if (this.sceneBuilt) this.destroyScene();
      this.mounted = false;
      throw error;
    }
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) return;
    if (!this.mounted || this.closing) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isEditableTarget(event.target)) return;

    const key = event.key;
    if (this.bindings.quit?.includes(key)) {
      event.preventDefault();
      void this.quit();
      return;
    }
    if (this.bindings.undo?.includes(key)) {
      event.preventDefault();
      this.undo();
      return;
    }
    if (this.bindings.reset?.includes(key)) {
      event.preventDefault();
      this.reset();
      return;
    }

    if (!this.canAct()) return;
    const action = this.bindings.actions?.[key];
    if (action !== undefined) {
      event.preventDefault();
      this.dispatch(action);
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

  private closeWithQuit(runQuit: boolean): Promise<void> {
    if (this.closePromise) return this.closePromise;
    if (this.closed) return Promise.resolve();
    this.beginClosing();

    this.closePromise = (async () => {
      const hookAndLeave = async () => {
        const quit = runQuit
          ? this.runHook("quit", () => this.hooks.quit?.(this.ctx))
          : Promise.resolve();
        const leave = this.runLifecycle("leave", () =>
          this.presentation.lifecycle?.leave?.(this.ctx),
        );
        await Promise.all([quit, leave]);
      };

      try {
        await hookAndLeave();
      } finally {
        this.destroyScene();
        this.mounted = false;
        await this.runHook("closed", () => this.hooks.closed?.(this.ctx));
        this.closed = true;
      }
    })();
    return this.closePromise;
  }

  /** Requests quit: runs quit hook and presentation leave, then tears down. */
  quit(): Promise<void> {
    if (this.quitPromise) return this.quitPromise;
    if (this.closePromise) return this.closePromise;
    if (this.closed) return Promise.resolve();
    this.quitPromise = this.closeWithQuit(true);
    return this.quitPromise;
  }

  /** Tears down views, input, and layers, then runs the closed hook. Idempotent. */
  unmount(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    if (this.quitPromise) return this.quitPromise;
    if (this.closed) return Promise.resolve();
    return this.closeWithQuit(false);
  }
}
