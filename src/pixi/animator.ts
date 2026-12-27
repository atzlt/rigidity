import { gsap } from "gsap";
import { PixiPlugin } from "gsap/PixiPlugin";
import * as PIXI from "pixi.js";
import type { Point } from "pixi.js";
import { isMoveDelta, type Entity, type GameState, type Session, type Transition } from "../core";
import type { ResolvedTheme } from "./theme";
import type { EntityView, ViewContext } from "./view";

PixiPlugin.registerPIXI(PIXI);
gsap.registerPlugin(PixiPlugin);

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

function entityId(delta: { [key: string]: unknown }): number | null {
  return typeof delta.id === "number" ? delta.id : null;
}

/**
 * Default delta animator: tweens entities named by conventional `move` deltas,
 * fades entities named by `spawn`/`despawn` deltas, and ignores all other
 * deltas. Positions and props not covered by a delta are snapped in finalize.
 */
export function createDefaultAnimator<S extends GameState>(ctx: AnimatorContext<S>): Animator<S> {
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

        const timeline = gsap.timeline({ onComplete: finish });

        for (const delta of transition.deltas) {
          if (isMoveDelta(delta)) {
            const view = ctx.views.get(delta.id);
            if (!view || view.managed === false) continue;
            timeline.to(
              view.container,
              {
                x: delta.to.x * ctx.cellSize,
                y: delta.to.y * ctx.cellSize,
                duration: timing.move,
                ease: timing.ease,
              },
              0,
            );
            continue;
          }

          if (delta.type === "spawn") {
            const id = entityId(delta);
            const view = id === null ? undefined : ctx.views.get(id);
            if (!view) continue;
            view.container.alpha = 0;
            timeline.to(view.container, { alpha: 1, duration: timing.spawn, ease: timing.ease }, 0);
            continue;
          }

          if (delta.type === "despawn") {
            const id = entityId(delta);
            const view = id === null ? undefined : ctx.views.get(id);
            if (!view) continue;
            timeline.to(
              view.container,
              { alpha: 0, duration: timing.remove, ease: "power1.in" },
              0,
            );
          }
        }

        if (timeline.duration() === 0) {
          timeline.kill();
          active = null;
          finish();
          return;
        }
        active = timeline;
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
