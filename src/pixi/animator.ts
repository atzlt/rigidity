import { gsap } from "gsap";
import { PixiPlugin } from "gsap/PixiPlugin";
import * as PIXI from "pixi.js";
import type { Point, Texture } from "pixi.js";
import {
  isTransitionDelta,
  type Delta,
  type Entity,
  type GameState,
  type Transition,
} from "../core";
import { cellRect, type Projection } from "./projection";
import type { EntityHandle, TextureRef, VisualPropertyBinding } from "./visual";

PixiPlugin.registerPIXI(PIXI);
gsap.registerPlugin(PixiPlugin);

/** Timing values in seconds and GSAP ease used by the default animator's built-in motions. */
export interface AnimatorTiming {
  /** Duration of host movement and bound-property tweens. */
  move: number;
  /** Duration of the host fade-in on `spawn`. */
  spawn: number;
  /** Duration of the host fade-out on `despawn`. */
  remove: number;
  /** GSAP ease name used for movement, property tweens, and spawn fades; despawn always uses `"power1.in"`. */
  ease: string;
}

/** Default timing values used by `createDefaultAnimator` when not overridden. */
export const DEFAULT_ANIMATOR_TIMING: AnimatorTiming = {
  move: 0.1,
  spawn: 0.18,
  remove: 0.12,
  ease: "power1.out",
};

/**
 * Runtime services passed to an animator factory. The factory runs once when
 * the runtime builds its scene, so an animator instance belongs to one mounted
 * runtime and is discarded on teardown. `projection` and `shared` are live for
 * that runtime; `entity` returns live handles including visuals pending
 * removal. `shared` is the same per-runtime scratch map available to visuals
 * and layers, created fresh on each runtime mount; use a module-local `Symbol`
 * to publish layer handles for board-wide effects.
 */
export interface AnimatorContext<S extends GameState, A> {
  /** Current logical-to-screen projection; reads the runtime's live projection as it changes. */
  readonly projection: Projection;
  /** Per-runtime scratch map shared with visuals and layers; reset on each runtime mount. */
  readonly shared: Map<unknown, unknown>;
  /** Live entity handle keyed by entity id, including pending removals; `undefined` when no visual host exists. */
  entity(id: number): EntityHandle<S, A> | undefined;
  /** Resolves a `Texture` unchanged; for string refs, uses the `Assets` cache when present, otherwise `Texture.from(ref)`. */
  texture(ref: TextureRef): Texture;
}

/**
 * Animates one runtime's transitions. The runtime awaits `play` before
 * finalize cleanup and hooks, and keeps game actions locked while `play` is
 * pending. Undo, reset, and quit remain available during animation: starting a
 * superseding undo or reset cancels the current animation, increments the
 * runtime generation so the old pipeline skips remaining cleanup and hooks,
 * and begins reconciling the new transition. Quit and unmount cancel active
 * animation and suppress pending stages through generation and closing checks.
 *
 * `play` receives one complete transition and must settle when its motion
 * finishes or is cancelled. `cancel` must stop in-flight work and resolve the
 * pending `play` promise; a promise that never settles locks game actions
 * indefinitely. Errors thrown or rejected from `play` are caught and logged by
 * the runtime (`rigidity: animator failed`) and cleanup still runs when the
 * generation is current; do not use exceptions for normal cancellation.
 *
 * Use `createDefaultAnimator` for delta-driven GSAP animation with built-in
 * movement, fades, binding tweening, and motion registration. Implement this
 * interface through `AnimatorFactory` for custom scheduling, non-GSAP work, or
 * different cancellation semantics. Importing `rigidity/pixi` registers GSAP's
 * Pixi plugin, so `pixi: { ... }` tween properties work automatically.
 *
 * @see AnimatorFactory
 * @see createDefaultAnimator
 * @example
 * const instantAnimator: Animator<MyState, MyAction> = {
 *   play: () => Promise.resolve(),
 * };
 */
export interface Animator<S extends GameState, A> {
  /** Animates `transition` and resolves when the motion finishes or is cancelled. An unresolved promise keeps game actions locked. */
  play(transition: Transition<S, A>): Promise<void>;
  /** Stops in-flight work and resolves the pending `play` promise. Called before a superseding undo/reset, on quit/unmount, and on teardown. It must make the pending `play` promise settle; otherwise old async work stays parked. */
  cancel?(): void;
}

/**
 * Creates an animator for one mounted runtime from its context. `play` and
 * `cancel` run against that runtime's live projection, shared map, and entity
 * handles. Defaults to `createDefaultAnimator()` when `Presentation.animator`
 * is omitted. The factory should return a fresh animator per call; do not
 * share mutable animation state between runtime mounts.
 *
 * @see Animator
 * @example
 * import type { AnimatorFactory } from "rigidity/pixi";
 *
 * const timedAnimator: AnimatorFactory<MyState, MyAction> = () => {
 *   let cleanup: (() => void) | null = null;
 *   return {
 *     play() {
 *       return new Promise<void>((resolve) => {
 *         let timer: ReturnType<typeof setTimeout>;
 *         const finish = () => {
 *           clearTimeout(timer);
 *           cleanup = null;
 *           resolve();
 *         };
 *         timer = setTimeout(finish, 100);
 *         cleanup = finish;
 *       });
 *     },
 *     cancel() {
 *       cleanup?.();
 *     },
 *   };
 * };
 */
export type AnimatorFactory<S extends GameState, A> = (
  ctx: AnimatorContext<S, A>,
) => Animator<S, A>;

/**
 * Per-transition services passed to each motion handler. A motion runs
 * synchronously while the shared timeline is still paused, in delta order; it
 * may add tweens to `timeline` but must not play, kill, or await it. The
 * default animator plays the timeline after processing all deltas. For every
 * delta with a numeric `id`, the automatic changed-binding pass runs after
 * that delta's motion and tweens changed visual bindings that were not yet
 * claimed in this transition. `entity(id)` returns live handles including
 * hosts pending removal; snapshots from `beforeEntity`/`afterEntity` come from
 * the transition's immutable before and after states.
 */
export interface MotionContext<S extends GameState, A> {
  /** Shared paused GSAP timeline for this transition; the default animator plays it after processing all deltas. */
  readonly timeline: gsap.core.Timeline;
  /** The complete transition being animated, including kind, snapshots, and all deltas. */
  readonly transition: Transition<S, A>;
  /** Projection used to position hosts in screen pixels. */
  readonly projection: Projection;
  /** Resolved timing values for this animator. */
  readonly timing: AnimatorTiming;
  /** Resolves a `Texture` unchanged; for string refs, uses the `Assets` cache when present, otherwise `Texture.from(ref)`. */
  texture(ref: TextureRef): Texture;
  /** Live entity handle, including entities pending removal. */
  entity(id: number): EntityHandle<S, A> | undefined;
  /** Entity snapshot from `transition.before`, or `undefined` when absent. */
  beforeEntity(id: number): Entity | undefined;
  /** Entity snapshot from `transition.after`, or `undefined` when absent. */
  afterEntity(id: number): Entity | undefined;
  /**
   * Adds one binding tween from `from` to `to` at timeline position `"<"` using
   * `timing.move` and `timing.ease`, applying `binding.map` to both endpoints.
   * Writes the mapped start value before adding the tween and skips the tween
   * when `${id}:${property}` was already claimed in this transition.
   */
  tweenProperty(
    id: number,
    property: string,
    binding: VisualPropertyBinding,
    from: number,
    to: number,
  ): void;
}

/** Handles every delta with a matching `type` on the default animator's timeline. Runs synchronously; add tweens to `ctx.timeline` and do not play, kill, or await it. */
export type Motion<S extends GameState, A> = (delta: Delta, ctx: MotionContext<S, A>) => void;

/** Options for {@link createDefaultAnimator}. */
export interface DefaultAnimatorOptions<S extends GameState, A> {
  /** Partial overrides merged over `DEFAULT_ANIMATOR_TIMING`. */
  timing?: Partial<AnimatorTiming>;
  /** Additional motions keyed by delta type; entries replace built-in motions for `transition`, `spawn`, or `despawn`. */
  motions?: Record<string, Motion<S, A>>;
}

/**
 * Callable animator factory returned by `createDefaultAnimator`, with a motion
 * registry. Invoke it with an `AnimatorContext` to instantiate the animator
 * for one runtime mount; `register` mutates the registry shared by every
 * instance created from the same factory.
 */
export type DefaultAnimatorFactory<S extends GameState, A> = AnimatorFactory<S, A> & {
  /**
   * Adds or replaces the motion for delta type `type` and returns the same
   * factory for chaining. Built-in types are `transition`, `spawn`, and
   * `despawn`.
   */
  register(type: string, motion: Motion<S, A>): DefaultAnimatorFactory<S, A>;
};

function entityId(delta: Delta): number | null {
  return typeof delta.id === "number" ? delta.id : null;
}

/**
 * Built-in `transition` motion. When `delta.to.pos` has numeric `x` and `y`,
 * tweens `host.position` to the top-left of `cellRect(projection, x, y)`. Each
 * other numeric key in `delta.to` with a matching `visual.tween` binding is
 * tweened from the before entity property (or `0` when absent) to the target.
 * All tweens use timeline position `"<"`.
 */
export function transitionMotion<S extends GameState, A>(
  delta: Delta,
  ctx: MotionContext<S, A>,
): void {
  if (!isTransitionDelta(delta)) return;
  const handle = ctx.entity(delta.id);
  if (!handle) return;
  const before = ctx.beforeEntity(delta.id) as Record<string, unknown> | undefined;

  for (const [property, target] of Object.entries(delta.to)) {
    if (
      property === "pos" &&
      typeof target === "object" &&
      target !== null &&
      typeof (target as { x?: unknown }).x === "number" &&
      typeof (target as { y?: unknown }).y === "number"
    ) {
      const cell = target as Point;
      const rect = cellRect(ctx.projection, cell.x, cell.y);
      ctx.timeline.to(
        handle.host,
        {
          x: rect.x,
          y: rect.y,
          duration: ctx.timing.move,
          ease: ctx.timing.ease,
        },
        "<",
      );
      continue;
    }

    const binding = handle.visual.tween?.[property];
    if (!binding || typeof target !== "number") continue;
    const from = before && typeof before[property] === "number" ? (before[property] as number) : 0;
    ctx.tweenProperty(delta.id, property, binding, from, target);
  }
}

/**
 * Built-in `spawn` motion. Sets the runtime host alpha to 0 and tweens it to 1
 * at timeline position `0` using `timing.spawn` and `timing.ease`.
 */
export function spawnMotion<S extends GameState, A>(delta: Delta, ctx: MotionContext<S, A>): void {
  const id = entityId(delta);
  if (id === null) return;
  const handle = ctx.entity(id);
  if (!handle) return;
  handle.host.alpha = 0;
  ctx.timeline.to(handle.host, { alpha: 1, duration: ctx.timing.spawn, ease: ctx.timing.ease }, 0);
}

/**
 * Built-in `despawn` motion. Tweens the runtime host alpha to 0 at timeline
 * position `0` using `timing.remove` and `"power1.in"`; finalize destroys the
 * host after the timeline resolves.
 */
export function despawnMotion<S extends GameState, A>(
  delta: Delta,
  ctx: MotionContext<S, A>,
): void {
  const id = entityId(delta);
  if (id === null) return;
  const handle = ctx.entity(id);
  if (!handle) return;
  ctx.timeline.to(handle.host, { alpha: 0, duration: ctx.timing.remove, ease: "power1.in" }, 0);
}

function createDefaultAnimatorInstance<S extends GameState, A>(
  ctx: AnimatorContext<S, A>,
  timing: AnimatorTiming,
  motions: ReadonlyMap<string, Motion<S, A>>,
): Animator<S, A> {
  let active: gsap.core.Timeline | null = null;
  let settle: (() => void) | null = null;

  return {
    play(transition) {
      return new Promise<void>((resolve) => {
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          if (settle === resolve) settle = null;
          active = null;
          resolve();
        };
        settle = resolve;

        const timeline = gsap.timeline({ paused: true, onComplete: finish });
        const beforeById = new Map(transition.before.entities.map((entity) => [entity.id, entity]));
        const afterById = new Map(transition.after.entities.map((entity) => [entity.id, entity]));
        const tweened = new Set<string>();

        const tweenProperty = (
          id: number,
          property: string,
          binding: VisualPropertyBinding,
          from: number,
          to: number,
        ) => {
          const key = `${id}:${property}`;
          if (tweened.has(key)) return;
          tweened.add(key);
          const start = binding.map ? binding.map(from) : from;
          const target = binding.map ? binding.map(to) : to;
          (binding.target as Record<string, unknown>)[binding.property] = start;
          timeline.to(
            binding.target,
            binding.property === "tint"
              ? {
                  pixi: { tint: target },
                  duration: timing.move,
                  ease: timing.ease,
                }
              : {
                  [binding.property]: target,
                  duration: timing.move,
                  ease: timing.ease,
                },
            "<",
          );
        };

        const motionCtx: MotionContext<S, A> = {
          timeline,
          transition,
          projection: ctx.projection,
          timing,
          texture: (ref) => ctx.texture(ref),
          entity: (id) => ctx.entity(id),
          beforeEntity: (id) => beforeById.get(id),
          afterEntity: (id) => afterById.get(id),
          tweenProperty,
        };

        const tweenChangedBindings = (delta: Delta) => {
          const id = entityId(delta);
          if (id === null) return;
          const handle = ctx.entity(id);
          if (!handle?.visual.tween) return;
          const before = beforeById.get(id) as Record<string, unknown> | undefined;
          const after = afterById.get(id) as Record<string, unknown> | undefined;
          if (!before || !after) return;
          for (const [property, binding] of Object.entries(handle.visual.tween)) {
            if (
              typeof before[property] !== "number" ||
              typeof after[property] !== "number" ||
              Object.is(before[property], after[property])
            ) {
              continue;
            }
            tweenProperty(
              id,
              property,
              binding,
              before[property] as number,
              after[property] as number,
            );
          }
        };

        for (const delta of transition.deltas) {
          const motion = motions.get(delta.type);
          if (motion) motion(delta, motionCtx);
          tweenChangedBindings(delta);
        }

        if (timeline.duration() === 0) {
          timeline.progress(1);
          timeline.kill();
          active = null;
          finish();
          return;
        }
        active = timeline;
        timeline.play();
      });
    },

    cancel() {
      if (active) {
        active.kill();
        active = null;
      }
      const resolve = settle;
      settle = null;
      resolve?.();
    },
  };
}

/**
 * Creates a callable, extensible animator factory. Each transition builds a
 * fresh paused GSAP timeline, processes deltas in order by calling the
 * registered motion and then the automatic binding pass for deltas with a
 * numeric `id`, and resolves when the timeline finishes or `cancel` is called.
 * Built-in motions handle `transition`, `spawn`, and `despawn`; entries in
 * `options.motions` and calls to `register` replace motions by delta type. If
 * the completed timeline has zero duration, it advances to the end before
 * resolving so target values are applied.
 *
 * @see Animator
 * @see MotionContext
 * @see AnimatorTiming
 * @example
 * import { createDefaultAnimator, visualContent } from "rigidity/pixi";
 *
 * const animator = createDefaultAnimator<PushState, Direction>({
 *   timing: { move: 0.12, spawn: 0.18, remove: 0.12, ease: "power1.out" },
 * });
 *
 * animator.register("bump", (delta, ctx) => {
 *   if (typeof delta.id !== "number") return;
 *   const handle = ctx.entity(delta.id);
 *   if (!handle) return;
 *   const content = visualContent(handle.visual);
 *   const scale = content.scale.x * 1.12;
 *   ctx.timeline.to(
 *     content,
 *     { pixi: { scale }, duration: 0.08, yoyo: true, repeat: 1, ease: "power1.out" },
 *     0,
 *   );
 * });
 */
export function createDefaultAnimator<S extends GameState, A>(
  options: DefaultAnimatorOptions<S, A> = {},
): DefaultAnimatorFactory<S, A> {
  const timing: AnimatorTiming = { ...DEFAULT_ANIMATOR_TIMING, ...options.timing };
  const motions = new Map<string, Motion<S, A>>([
    ["transition", transitionMotion],
    ["spawn", spawnMotion],
    ["despawn", despawnMotion],
  ]);
  if (options.motions) {
    for (const [type, motion] of Object.entries(options.motions)) {
      motions.set(type, motion);
    }
  }

  const factory = ((ctx: AnimatorContext<S, A>) =>
    createDefaultAnimatorInstance(ctx, timing, motions)) as DefaultAnimatorFactory<S, A>;
  factory.register = (type, motion) => {
    motions.set(type, motion);
    return factory;
  };
  return factory;
}
