import { Assets, Container, Texture } from "pixi.js";
import type { RectangleLike } from "pixi.js";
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
import { cellRect, fitProjection, type Projection, type ProjectionFactory } from "./projection";
import type { Presentation } from "./presentation";
import {
  createEntityVisual,
  type EntityHandle,
  type EntityVisualDefinition,
  type TextureRef,
  type VisualContext,
} from "./visual";

/**
 * Live session and runtime supplied to lifecycle callbacks.
 *
 * Use the session to inspect current state and completion status; use the
 * runtime for controls, projection data, and entity handles. Do not retain
 * mutable state objects across turns—read the current snapshot from the
 * session when the callback runs.
 */
export interface GameContext<S extends GameState, A> {
  /** The runtime's session; read current state and completion status from it. */
  session: Session<S, A>;
  /** The mounted runtime, for entity handles, controls, and actions such as calling `quit()`. */
  runtime: GameRuntime<S, A>;
}

/**
 * Host callbacks for game start, transitions, solved state, and teardown.
 * Pass them on `GameRuntimeOptions` or `PlayOptions`. Each hook is optional
 * and may return a promise; the runtime waits for it before continuing.
 *
 * Ordering: `start` runs after mount and presentation `enter`, before input is
 * enabled; `transition` runs after animation and cleanup for every accepted
 * step, undo, or reset, before any solved presentation; `solved` runs only for
 * a solved `step` transition, after `presentation.lifecycle.solved`; `quit`
 * runs when `quit()` cancels animation and begins teardown, concurrently with
 * presentation `leave`; `closed` runs after the scene is destroyed for both
 * `quit()` and `unmount()`.
 *
 * Async hooks delay readiness, idle, or teardown accordingly: `start` delays
 * input, `transition` and `solved` keep actions locked, `quit` and `leave`
 * delay scene destruction, and `closed` delays the close promise. A superseded
 * pipeline ignores its later stages, but a hook promise already running is not
 * aborted and may still perform side effects after its await. Use
 * {@link PresentationLifecycle} for board visuals shared with the workbench
 * and {@link GameHooks} for host HUD, audio, analytics, persistence, and
 * navigation.
 *
 * @see GameRuntimeOptions
 * @see Presentation
 * @see GameContext
 * @see PresentationLifecycle
 *
 * @example
 * import type { Direction, GameState, Session } from "@atzlt/rigidity/core";
 * import type { GameHooks } from "@atzlt/rigidity/pixi";
 *
 * interface MyState extends GameState { map: boolean[][]; entities: []; }
 * type MyAction = Direction;
 * declare const statusEl: HTMLElement;
 * declare function updateHud(session: Session<MyState, MyAction>): void;
 * declare function unlockNextLevel(): void;
 *
 * const hooks: GameHooks<MyState, MyAction> = {
 *   start() {
 *     statusEl.textContent = "Playing";
 *   },
 *   transition(_transition, { session }) {
 *     statusEl.textContent =
 *       session.status === "solved" ? "Solved!" : `Turns: ${session.historyLength}`;
 *   },
 *   solved() {
 *     unlockNextLevel();
 *   },
 *   closed() {
 *     statusEl.textContent = "Closed";
 *   },
 * };
 */
export interface GameHooks<S extends GameState, A> {
  /** Runs after the scene is mounted and presentation `enter` finishes, before input is enabled; an async hook delays readiness and actions dispatched inside it return `null`. */
  start?(ctx: GameContext<S, A>): void | Promise<void>;
  /** Runs after every accepted step, undo, or reset has finished animating and cleanup, before any solved presentation; actions remain locked until it settles. */
  transition?(transition: Transition<S, A>, ctx: GameContext<S, A>): void | Promise<void>;
  /** Runs after a solved `step` transition's `hooks.transition` and presentation `lifecycle.solved` finish; does not fire for undo or reset. */
  solved?(transition: Transition<S, A>, ctx: GameContext<S, A>): void | Promise<void>;
  /** Runs when `quit()` begins, after active animation is cancelled and before teardown; runs concurrently with presentation `leave`. */
  quit?(ctx: GameContext<S, A>): void | Promise<void>;
  /** Runs after input is detached, the scene visuals and layers are destroyed, and the root is removed; runs for both `quit()` and `unmount()`. */
  closed?(ctx: GameContext<S, A>): void | Promise<void>;
}

/**
 * Constructor options for `GameRuntime`. The host owns the stage, application,
 * background, HUD, and resize observation. The runtime adds only its own scene
 * root to `stage` and leaves unrelated stage children and application size
 * untouched; `viewport` is copied and can be changed later with
 * `setViewport()`.
 *
 * Supply either a fresh `initialState` or a saved {@link SessionHistory} from initial to
 * current. When `history` is supplied, the runtime builds its session with
 * `restoreSession(game.rules, history)` and ignores `initialState`, preserving
 * the saved current state, undo stack, and recomputed solved status. Session
 * creation runs in the constructor and throws before `mount()` if `history` is
 * empty or `rules.clone`/`rules.isSolved` fails.
 *
 * @see GameRuntimeOptions.initialState
 * @see restoreSession
 */
export interface GameRuntimeOptions<S extends GameState, A> {
  /** Game definition supplying rules, presentation, and presentation defaults. */
  game: Game<S, A>;
  /** State used to create a fresh session when `history` is omitted; cloned by the session and ignored when `history` is supplied. */
  initialState: S;
  /**
   * Saved {@link SessionHistory} from initial to current. When supplied, the
   * constructor restores its session with `restoreSession(game.rules, history)`
   * instead of creating one from `initialState`, preserving the current state,
   * undo stack, and recomputed status.
   *
   * @see GameRuntimeOptions.initialState
   * @see restoreSession
   */
  history?: SessionHistory<S>;
  /** Host Pixi container the scene root is added to; unrelated children and application size are left untouched. */
  stage: Container;
  /** Initial board area in stage-local pixels used by the projection; copied by the runtime and updated through `setViewport`. */
  viewport: RectangleLike;
  /** Optional runtime lifecycle callbacks; no hooks run when omitted. @see GameHooks */
  hooks?: GameHooks<S, A>;
  /** Attach the runtime's `keydown` listener on mount. Defaults to true. */
  keyboard?: boolean;
  /** Event target for keyboard listeners. Defaults to `window` when available, otherwise no listener is attached. */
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
 * Runs one level on a host-owned Pixi stage. A `GameRuntime` joins a game's
 * rules and presentation to a session, then keeps the displayed scene in sync
 * with each accepted step, undo, or reset. The host owns the Pixi
 * `Application`, background, HUD, and resizing; update the board area with
 * `setViewport()` when the host layout changes.
 *
 * ## Running a level
 *
 * Construct one runtime per level with `new GameRuntime(...)`;
 * the session is created or restored synchronously in the constructor and the
 * stage is not touched until `mount()`. `mount()` builds layers and visuals,
 * computes the projection, adds the scene root to the stage, attaches
 * keyboard input, awaits presentation `lifecycle.enter`, then awaits
 * `hooks.start` before enabling input. Each call to `dispatch`, `undo`, or
 * `reset` updates the session synchronously and starts an asynchronous
 * pipeline: reconcile entity hosts and custom layers, await
 * `animator.play(transition)`, finalize cleanup, await `hooks.transition`, and
 * for a solved `step` transition await `presentation.lifecycle.solved` then
 * `hooks.solved`. Observe completion through hooks or `inputEnabled`.
 *
 * ## Interrupting and closing
 *
 * `inputEnabled` is true only after mount hooks finish, while the runtime is
 * idle, open, and unsolved. Otherwise `dispatch` returns `null` and keyboard
 * action keys do nothing. Undo, reset, and quit remain
 * available while mounted and not closing, including during animation.
 * Starting undo or reset during animation cancels that animation and starts
 * the new transition. An asynchronous hook that has already started is not
 * forcibly aborted. An animator must settle its `play` promise after either
 * finishing or cancellation, or game actions remain locked.
 *
 * `quit()` is the player-facing path: it cancels animation, runs `hooks.quit`
 * and presentation `lifecycle.leave` concurrently, destroys
 * the scene, then runs `hooks.closed`. `unmount()` skips `hooks.quit` and runs
 * `leave`, destroys the scene, then runs `closed`. Both are idempotent and
 * share the close promise; neither destroys the host stage or application. A
 * callback failure does not prevent later teardown stages from running.
 *
 * Use `GameRuntime` when the host already owns a Pixi application; use
 * `play()` to create an application and runtime together.
 *
 * @see play
 * @see GameHooks
 * @see PresentationLifecycle
 * @example
 * import type { Application } from "pixi.js";
 * import type { Direction, GameState, SessionHistory } from "@atzlt/rigidity/core";
 * import { GameRuntime } from "@atzlt/rigidity/pixi";
 *
 * interface MyState extends GameState { map: boolean[][]; entities: []; }
 * type MyAction = Direction;
 * declare const myGame: Game<MyState, MyAction>;
 * declare const initialState: MyState;
 * declare const history: SessionHistory<MyState>;
 * declare const app: Application;
 *
 * const runtime = new GameRuntime<MyState, MyAction>({
 *   game: myGame,
 *   initialState,
 *   stage: app.stage,
 *   viewport: { x: 0, y: 0, width: 640, height: 480 },
 *   hooks: {
 *     transition(_transition, { session }) {
 *       updateHud(session);
 *     },
 *   },
 * });
 *
 * await runtime.mount();
 * runtime.dispatch("right");
 * runtime.undo();
 * runtime.reset();
 * runtime.setViewport({ x: 0, y: 0, width: 800, height: 500 });
 * await runtime.quit();
 *
 * @example
 * // Restore a level with its undo stack from a saved history:
 * declare const myGame: Game<MyState, MyAction>;
 * declare const history: SessionHistory<MyState>;
 * declare const app: Application;
 * const restored = new GameRuntime<MyState, MyAction>({
 *   game: myGame,
 *   initialState: history[0],
 *   history,
 *   stage: app.stage,
 *   viewport: { x: 0, y: 0, width: 640, height: 480 },
 * });
 */
export class GameRuntime<S extends GameState, A> {
  /** Session created or restored in the constructor. */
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
  private viewport: RectangleLike;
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

  /**
   * Creates a runtime and its session from `options.game.rules` and either
   * `options.history` (restored) or `options.initialState` (fresh). The stage
   * is not touched until `mount()`. Throws when the history is empty or session
   * construction (`rules.clone`, `rules.isSolved`) fails.
   */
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

  /** Current session state snapshot (`session.state`). */
  get state(): S {
    return this.session.state;
  }

  /** Current session status (`session.status`). */
  get status(): "unsolved" | "solved" {
    return this.session.status;
  }

  /** True while `dispatch` can accept a game action: mounted, presentation `enter` and `hooks.start` settled, idle, not closing, and unsolved. Undo, reset, and quit are not gated by this property. */
  get inputEnabled(): boolean {
    return this.canAct();
  }

  /** Viewport rectangle currently used to compute the projection. Treat the returned object as read-only. */
  get currentViewport(): Readonly<RectangleLike> {
    return this.viewport;
  }

  /** Active projection computed for the current viewport and grid extent; updated at mount, on `setViewport`, and when map dimensions change. */
  get projection(): Projection {
    return this.currentProjection;
  }

  /** Live handle for `entityId`, including visuals pending removal until finalize, or `undefined` when no entity layer matched the entity. */
  entity(entityId: number): EntityHandle<S, A> | undefined {
    return this.hosts.get(entityId);
  }

  /** Game actions wait until mounting has finished, no transition or hook is running, the runtime is not closing, and the session is unsolved. */
  private canAct(): boolean {
    return (
      this.mounted &&
      this.ready &&
      !this.busy &&
      !this.closing &&
      this.session.status === "unsolved"
    );
  }

  /** Undo and reset remain available while mounted and not closing, including during a running transition. */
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
    // EntityVisuals preserves the type-key/entity-subtype relationship for
    // callers. At runtime the reconciler has only the base Entity shape, so
    // narrowing the selected definition happens at this dispatch boundary.
    const visualDefinitions = this.presentation.entityVisuals as
      Record<string, EntityVisualDefinition<S, A, Entity>> | undefined;
    const visual = createEntityVisual(visualDefinitions?.[entity.type], this.visualContext, entity);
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

  private async runHook(name: string, hook: () => void | Promise<void> | undefined): Promise<void> {
    try {
      await hook();
    } catch (error) {
      console.error(`rigidity: ${name} hook failed`, error);
    }
  }

  private async runLifecycle(
    name: string,
    callback: () => void | Promise<void> | undefined,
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

  /**
   * Applies `action` through the session and starts its transition pipeline
   * without awaiting it. Returns `null` when `inputEnabled` is false or the
   * rules reject the action; otherwise the state updates synchronously and the
   * accepted `Transition` is returned. Observe completion through hooks or
   * `inputEnabled`.
   *
   * @example
   * const transition = runtime.dispatch("right");
   * if (!transition) {
   *   // Rejected by rules, not mounted/started, busy, closing, or solved.
   *   return;
   * }
   * // runtime.state already reflects the accepted change.
   */
  dispatch(action: A): Transition<S, A> | null {
    if (!this.canAct()) return null;
    const transition = this.session.dispatch(action);
    if (!transition) return null;
    void this.runTransition(transition);
    return transition;
  }

  /**
   * Pops one session state and starts its `undo` transition without awaiting
   * it. Returns `null` when the runtime is not mounted or is closing, or when
   * history has only the initial state. Allowed while busy: cancels the active
   * animation, increments the generation so the superseded pipeline skips
   * remaining cleanup and hooks, and starts reconciling/finalizing the restored
   * state. State updates synchronously.
   *
   * @example
   * runtime.dispatch("right");
   * runtime.undo(); // allowed even while the move is still animating
   */
  undo(): Transition<S, A> | null {
    if (!this.canControl()) return null;
    const transition = this.session.undo();
    if (!transition) return null;
    void this.runTransition(transition);
    return transition;
  }

  /**
   * Appends the session's initial state to history and starts its `reset`
   * transition without awaiting it. Returns `null` only when the runtime is not
   * mounted or is closing; the session reset itself always produces a
   * transition. Allowed while busy and supersedes the active transition like
   * `undo()`. State updates synchronously.
   *
   * @example
   * runtime.reset(); // appends the reset entry to session history in place
   */
  reset(): Transition<S, A> | null {
    if (!this.canControl()) return null;
    const transition = this.session.reset();
    if (!transition) return null;
    void this.runTransition(transition);
    return transition;
  }

  /**
   * Replaces the viewport rectangle, recomputes the projection from the
   * current session state and grid extent, and lays out layers and visuals.
   * Safe before `mount()` (the viewport is stored for scene construction). If
   * a transition animation is running, it is cancelled; the pending transition
   * still proceeds to cleanup and hooks.
   */
  setViewport(viewport: RectangleLike): void {
    this.viewport = { ...viewport };
    if (!this.sceneBuilt) return;
    if (this.busy) this.cancelAnimation();
    this.currentProjection = this.computeProjection(this.session.state);
    this.layoutScene(this.session.state);
  }

  /**
   * Builds layers and visuals, adds the scene root to the stage, attaches
   * keyboard input, awaits presentation `lifecycle.enter`, then awaits
   * `hooks.start` before enabling input. Idempotent: repeated calls return the
   * same promise, and a call after close resolves immediately. Scene
   * construction failures clean up and rethrow.
   */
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

  /**
   * Player quit path. Marks the runtime closing, disables input, cancels active
   * animation, runs `hooks.quit` and presentation `lifecycle.leave`
   * concurrently, destroys the scene, then runs `hooks.closed`. Idempotent and
   * returns the shared close promise; calling `unmount()` while quitting
   * returns the same promise without running `hooks.quit`.
   */
  quit(): Promise<void> {
    if (this.quitPromise) return this.quitPromise;
    if (this.closePromise) return this.closePromise;
    if (this.closed) return Promise.resolve();
    this.quitPromise = this.closeWithQuit(true);
    return this.quitPromise;
  }

  /**
   * Host-facing teardown. Marks the runtime closing, disables input, cancels
   * active animation, runs presentation `lifecycle.leave`, destroys visuals,
   * layers, and the root, then runs `hooks.closed`. Does not run `hooks.quit`
   * or destroy the host stage. Idempotent; if `quit()` already started, returns
   * its promise.
   */
  unmount(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    if (this.quitPromise) return this.quitPromise;
    if (this.closed) return Promise.resolve();
    return this.closeWithQuit(false);
  }
}
