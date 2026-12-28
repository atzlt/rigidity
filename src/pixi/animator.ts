import { gsap } from "gsap";
import { PixiPlugin } from "gsap/PixiPlugin";
import * as PIXI from "pixi.js";
import type { Point } from "pixi.js";
import {
  isTransitionDelta,
  type Delta,
  type Entity,
  type GameState,
  type Session,
  type Transition,
} from "../core";
import type { ResolvedTheme } from "./theme";
import type { EntityView, ViewContext } from "./view";

PixiPlugin.registerPIXI(PIXI);
gsap.registerPlugin(PixiPlugin);

/**
 * Runtime services handed to an animator factory. The context stays live for
 * the lifetime of the runtime's animator.
 */
export interface AnimatorContext<S extends GameState = GameState> {
  readonly theme: ResolvedTheme;
  /** Cell size in board-local pixels. */
  readonly cellSize: number;
  /** The current view context (state, board, texture lookup). */
  readonly context: ViewContext<S>;
  /** The active session. */
  readonly session: Session<S>;
  /** Live entity views keyed by entity id, including views pending removal. */
  readonly views: ReadonlyMap<number, EntityView<S>>;
  /** Board-local top-left position of an entity's container. */
  /** Board-local top-left position for an entity's cell. */
  positionOf(entity: Entity): Point;
  /** Immediately places every surviving view and applies its after-state props. */
  snap(state: S): void;
}

/**
 * Plays transitions for the runtime. Custom animators implement `play` and
 * optionally `cancel` to stop an in-flight transition and resolve its promise.
 */
export interface Animator<S extends GameState = GameState> {
  /** Resolves once the transition's animation is finished or cancelled. */
  play(transition: Transition<S>): Promise<void>;
  /** Cancels any in-flight animation and resolves its pending `play` promise. */
  cancel?(): void;
}

/** Creates an animator from the runtime context. */
export type AnimatorFactory<S extends GameState = GameState> = (
  ctx: AnimatorContext<S>,
) => Animator<S>;

/** State and timeline passed to a custom delta handler. */
export interface AnimatorDeltaContext<S extends GameState = GameState> {
  /** Shared timeline owned by the default animator. */
  readonly timeline: gsap.core.Timeline;
  readonly transition: Transition<S>;
  /** Live view for an entity id, including views pending removal. */
  view(id: number): EntityView<S> | undefined;
  /** Entity snapshot before the transition. */
  beforeEntity(id: number): Entity | undefined;
  /** Entity snapshot after the transition. */
  afterEntity(id: number): Entity | undefined;
}

/** Handles every delta with its `type`; runs in delta order on the shared timeline. */
export type AnimatorDeltaHandler<S extends GameState = GameState> = (
  delta: Delta,
  api: AnimatorDeltaContext<S>,
) => void;

/** Extension options for `createDefaultAnimator`. */
export interface DefaultAnimatorOptions<S extends GameState = GameState> {
  /** Extra handlers keyed by delta type, checked before the built-in handlers. */
  deltas?: Record<string, AnimatorDeltaHandler<S>>;
}

function entityId(delta: { [key: string]: unknown }): number | null {
  return typeof delta.id === "number" ? delta.id : null;
}

/**
 * Default delta animator: tweens `transition` deltas (`pos` and view-declared
 * tweenable properties), fades `spawn`/`despawn` deltas, and automatically
 * tweens every changed view-tween binding named by a delta's entity id. Other
 * deltas are ignored. Positions and props not covered by a delta are snapped in
 * finalize. `options.deltas` extends the animator with game-specific delta
 * handlers that share its timeline, so they compose with the built-in tweening
 * and cancellation.
 * @param ctx Runtime context supplied by `GameRuntime`.
 * @param options Optional per-delta-type handler overrides.
 */
export function createDefaultAnimator<S extends GameState>(
  ctx: AnimatorContext<S>,
  options: DefaultAnimatorOptions<S> = {},
): Animator<S> {
  let active: gsap.core.Timeline | null = null;
  let settle: (() => void) | null = null;

  return {
    play(transition) {
      const { timing } = ctx.theme;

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
        const api: AnimatorDeltaContext<S> = {
          timeline,
          transition,
          view: (id) => ctx.views.get(id),
          beforeEntity: (id) => beforeById.get(id),
          afterEntity: (id) => afterById.get(id),
        };
        const tweened = new Set<string>();

        const tweenProperty = (
          id: number,
          property: string,
          binding: NonNullable<EntityView<S>["tween"]>[string],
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
            { [binding.property]: target, duration: timing.move, ease: timing.ease },
            "<",
          );
        };

        const tweenEntityPosition = (view: EntityView<S>, to: { x: number; y: number }) => {
          if (view.managed === false) return;
          timeline.to(
            view.container,
            {
              x: to.x * ctx.cellSize,
              y: to.y * ctx.cellSize,
              duration: timing.move,
              ease: timing.ease,
            },
            "<",
          );
        };

        const tweenChangedBindings = (delta: Delta) => {
          const id = entityId(delta);
          if (id === null) return;
          const view = ctx.views.get(id);
          if (!view?.tween) return;
          const before = beforeById.get(id) as Record<string, unknown> | undefined;
          const after = afterById.get(id) as Record<string, unknown> | undefined;
          if (!before || !after) return;
          for (const [property, binding] of Object.entries(view.tween)) {
            if (typeof before[property] !== "number" || typeof after[property] !== "number") {
              continue;
            }
            if (Object.is(before[property], after[property])) continue;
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
          const handler = options.deltas?.[delta.type];
          if (handler) {
            handler(delta, api);
            tweenChangedBindings(delta);
            continue;
          }

          if (isTransitionDelta(delta)) {
            const view = ctx.views.get(delta.id);
            if (view) {
              for (const [property, target] of Object.entries(delta.to)) {
                if (
                  property === "pos" &&
                  typeof target === "object" &&
                  target !== null &&
                  typeof (target as { x?: unknown }).x === "number" &&
                  typeof (target as { y?: unknown }).y === "number"
                ) {
                  tweenEntityPosition(view, target as { x: number; y: number });
                  continue;
                }
                const binding = view.tween?.[property];
                if (!binding || typeof target !== "number") continue;
                const before = beforeById.get(delta.id) as Record<string, unknown> | undefined;
                const from =
                  before && typeof before[property] === "number" ? (before[property] as number) : 0;
                tweenProperty(delta.id, property, binding, from, target);
              }
            }
            tweenChangedBindings(delta);
            continue;
          }

          if (delta.type === "spawn") {
            const id = entityId(delta);
            const view = id === null ? undefined : ctx.views.get(id);
            if (view) {
              view.container.alpha = 0;
              timeline.to(
                view.container,
                { alpha: 1, duration: timing.spawn, ease: timing.ease },
                0,
              );
            }
            tweenChangedBindings(delta);
            continue;
          }

          if (delta.type === "despawn") {
            const id = entityId(delta);
            const view = id === null ? undefined : ctx.views.get(id);
            if (view) {
              timeline.to(
                view.container,
                { alpha: 0, duration: timing.remove, ease: "power1.in" },
                0,
              );
            }
            tweenChangedBindings(delta);
            continue;
          }

          tweenChangedBindings(delta);
        }

        if (timeline.duration() === 0) {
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
