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

/** Timing values used by the default animator, in seconds. */
export interface AnimatorTiming {
  /** Duration of a moved entity or property tween. */
  move: number;
  /** Duration of a spawn fade. */
  spawn: number;
  /** Duration of a despawn fade. */
  remove: number;
  /** GSAP ease used for movement and property tweens. */
  ease: string;
}

/** Default timing for the built-in motions. */
export const DEFAULT_ANIMATOR_TIMING: AnimatorTiming = {
  move: 0.1,
  spawn: 0.18,
  remove: 0.12,
  ease: "power1.out",
};

/** Runtime services available to an animator factory. */
export interface AnimatorContext<S extends GameState, A> {
  /** Current logical-to-screen projection. */
  readonly projection: Projection;
  /** Per-runtime scratch space shared with visuals and layers. */
  readonly shared: Map<unknown, unknown>;
  /** Live entity handle keyed by entity id, including pending removals. */
  entity(id: number): EntityHandle<S, A> | undefined;
  /** Resolves an asset alias, URL, or texture instance to a Pixi texture. */
  texture(ref: TextureRef): Texture;
}

/** Plays transitions for the runtime. */
export interface Animator<S extends GameState, A> {
  /** Resolves once the transition's motion finishes or is cancelled. */
  play(transition: Transition<S, A>): Promise<void>;
  /** Cancels any in-flight animation and resolves its pending `play` promise. */
  cancel?(): void;
}

/** Creates an animator from the runtime context. */
export type AnimatorFactory<S extends GameState, A> = (
  ctx: AnimatorContext<S, A>,
) => Animator<S, A>;

/** Per-transition services passed to a motion handler. */
export interface MotionContext<S extends GameState, A> {
  /** Shared GSAP timeline owned by the default animator. */
  readonly timeline: gsap.core.Timeline;
  readonly transition: Transition<S, A>;
  readonly projection: Projection;
  readonly timing: AnimatorTiming;
  /** Resolves an asset alias, URL, or texture instance to a Pixi texture. */
  texture(ref: TextureRef): Texture;
  /** Live entity handle, including entities pending removal. */
  entity(id: number): EntityHandle<S, A> | undefined;
  /** Entity snapshot before the transition. */
  beforeEntity(id: number): Entity | undefined;
  /** Entity snapshot after the transition. */
  afterEntity(id: number): Entity | undefined;
  /** Tweens a declared visual property binding once, from `from` to `to`. */
  tweenProperty(
    id: number,
    property: string,
    binding: VisualPropertyBinding,
    from: number,
    to: number,
  ): void;
}

/** Handles every delta with its `type` on the default animator's timeline. */
export type Motion<S extends GameState, A> = (delta: Delta, ctx: MotionContext<S, A>) => void;

/** Options for {@link createDefaultAnimator}. */
export interface DefaultAnimatorOptions<S extends GameState, A> {
  /** Overrides for the default timing values. */
  timing?: Partial<AnimatorTiming>;
  /** Extra motions registered by delta type; entries override built-in keys. */
  motions?: Record<string, Motion<S, A>>;
}

/** Callable animator factory returned by `createDefaultAnimator`, with registration. */
export type DefaultAnimatorFactory<S extends GameState, A> = AnimatorFactory<S, A> & {
  /**
   * Registers or replaces the motion for a delta type. Returns the same factory
   * for chaining.
   */
  register(type: string, motion: Motion<S, A>): DefaultAnimatorFactory<S, A>;
};

function entityId(delta: Delta): number | null {
  return typeof delta.id === "number" ? delta.id : null;
}

/** Default motion for `transition` deltas: move to projected cells and tween targets. */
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

/** Default motion for `spawn` deltas: fade the runtime host in. */
export function spawnMotion<S extends GameState, A>(delta: Delta, ctx: MotionContext<S, A>): void {
  const id = entityId(delta);
  if (id === null) return;
  const handle = ctx.entity(id);
  if (!handle) return;
  handle.host.alpha = 0;
  ctx.timeline.to(handle.host, { alpha: 1, duration: ctx.timing.spawn, ease: ctx.timing.ease }, 0);
}

/** Default motion for `despawn` deltas: fade the runtime host out. */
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
 * Creates the extensible default delta animator. Built-in motions handle
 * `transition`, `spawn`, and `despawn`; call `register(type, motion)` to add
 * new delta types or replace existing ones.
 * @param options Timing overrides and initial extra motions.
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
