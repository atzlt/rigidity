import { gsap } from "gsap";
import type { Point } from "pixi.js";
import type { Entity, GameState, Session, Transition } from "../core";
import type { ResolvedTheme } from "./theme";
import type { EntityView, ViewContext } from "./view";

export interface AnimatorContext<S extends GameState = GameState> {
  readonly theme: ResolvedTheme;
  readonly cellSize: number;
  /** The current view context (state, board, texture lookup). */
  readonly context: ViewContext<S>;
  readonly session: Session<S>;
  /** Live entity views keyed by entity id, including views pending removal. */
  readonly views: ReadonlyMap<number, EntityView<S>>;
  /** Board-local top-left position of an entity's container. */
  positionOf(entity: Entity): Point;
  /** Immediately places every surviving view and applies its after-state props. */
  snap(state: S): void;
}

export interface Animator<S extends GameState = GameState> {
  /** Resolves once the transition's animation is finished or cancelled. */
  play(transition: Transition<S>): Promise<void>;
  /** Cancels any in-flight animation and resolves its pending `play` promise. */
  cancel?(): void;
}

export type AnimatorFactory<S extends GameState = GameState> = (
  ctx: AnimatorContext<S>,
) => Animator<S>;

/**
 * Default diff animator: tweens moved containers with GSAP, fades in spawned
 * views, and fades out removed views. Custom animators can delegate to it for
 * undo/reset transitions.
 */
export function createDefaultAnimator<S extends GameState>(ctx: AnimatorContext<S>): Animator<S> {
  let active: gsap.core.Timeline | null = null;
  let settle: (() => void) | null = null;

  return {
    play(transition) {
      const { diff } = transition;
      const moved = diff.moved.filter(({ after }) => ctx.views.get(after.id)?.managed !== false);
      if (moved.length === 0 && diff.added.length === 0 && diff.removed.length === 0) {
        return Promise.resolve();
      }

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

        const { timing } = ctx.theme;
        const timeline = gsap.timeline({ onComplete: finish });
        active = timeline;

        for (const { after } of moved) {
          const view = ctx.views.get(after.id);
          if (!view) continue;
          timeline.to(
            view.container,
            {
              x: after.pos.x * ctx.cellSize,
              y: after.pos.y * ctx.cellSize,
              duration: timing.move,
              ease: timing.ease,
            },
            0,
          );
        }

        for (const entity of diff.added) {
          const view = ctx.views.get(entity.id);
          if (!view) continue;
          view.container.alpha = 0;
          timeline.to(view.container, { alpha: 1, duration: timing.spawn, ease: timing.ease }, 0);
        }

        for (const entity of diff.removed) {
          const view = ctx.views.get(entity.id);
          if (!view) continue;
          timeline.to(view.container, { alpha: 0, duration: timing.remove, ease: "power1.in" }, 0);
        }

        if (timeline.duration() === 0) finish();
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
