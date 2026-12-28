# 8. Draw entities with views

Placeholders prove the logic works, but a game needs its own art. In this chapter you will replace the placeholder tiles with Pixi view factories for goals, boxes, and the player. The drawing code uses only `Graphics`, so the tutorial stays runnable without image assets.

## Understand the view contract

A `Presentation.views` map keys entity types to either a **sprite spec** or a **view factory**:

- A sprite spec is data: a texture, size, anchor, tint, alpha, visibility, z-bias, and optional functions of `(entity, state)`. It creates a Pixi `Sprite` inside a container.
- A factory is `{ create(ctx, entity) }` returning an `EntityView`. It is the escape hatch for custom drawing, multiple Sprites, hit areas, or state-dependent geometry.

Either way, the runtime owns the returned container:

- It positions the container at the entity's cell unless `managed: false`.
- It assigns `zIndex` from `pos.y * ENTITY_Z_PER_ROW + zBias` when managed.
- It calls `view.update(entity, state, transition?)` on mount, on reconcile, and on finalize.
- It calls `view.destroy?.()` and destroys the container when the entity view is removed.

Your job in `update` is to make the display objects match `(entity, state)`. The runtime will call it again at finalize after any tween, so deriving the look from state is what makes animation restoration reliable.

## Create the views

Create `src/views.ts`:

```ts
import { Container, Graphics } from "pixi.js";
import { entitiesOfType, samePos } from "rigidity/core";
import type { EntityView, Presentation, ViewContext } from "rigidity/pixi";
import type { PushState } from "./rules";

type PushViews = NonNullable<Presentation<PushState>["views"]>;

function createGoalView(ctx: ViewContext<PushState>): EntityView<PushState> {
  const cell = ctx.cellSize;
  const container = new Container();

  const ring = new Graphics();
  ring.circle(cell / 2, cell / 2, cell * 0.28).stroke({ color: 0xffd76d, width: 2 });
  const dot = new Graphics();
  dot.circle(cell / 2, cell / 2, cell * 0.1).fill({ color: 0xffd76d });
  container.addChild(ring, dot);

  return {
    container,
    zBias: () => 1,
  };
}

function createBoxView(ctx: ViewContext<PushState>): EntityView<PushState> {
  const cell = ctx.cellSize;
  const container = new Container();
  const shape = new Graphics();
  container.addChild(shape);

  const size = cell * 0.72;
  const inset = (cell - size) / 2;

  const draw = (onGoal: boolean) => {
    shape.clear();
    shape
      .roundRect(inset, inset, size, size, cell * 0.12)
      .fill({ color: onGoal ? 0xbad761 : 0xff9b5e })
      .stroke({ color: 0x0b1220, width: 2, alpha: 0.35 });
  };
  draw(false);

  return {
    container,
    zBias: () => 2,
    update(entity, state) {
      container.scale.set(1);
      const onGoal = entitiesOfType(state, "goal").some((goal) => samePos(goal.pos, entity.pos));
      draw(onGoal);
    },
  };
}

function createPlayerView(ctx: ViewContext<PushState>): EntityView<PushState> {
  const cell = ctx.cellSize;
  const container = new Container();

  const body = new Graphics();
  body.circle(cell / 2, cell / 2, cell * 0.26).fill({ color: 0x6fc3ff });
  body.circle(cell / 2, cell / 2, cell * 0.26).stroke({ color: 0xffffff, width: 2, alpha: 0.7 });
  container.addChild(body);

  return {
    container,
    visual: container,
    zBias: () => 4,
    update() {
      container.scale.set(1);
    },
  };
}

export const pushViews: PushViews = {
  goal: { create: (ctx) => createGoalView(ctx) },
  box: { create: (ctx) => createBoxView(ctx) },
  player: { create: (ctx) => createPlayerView(ctx) },
};
```

Here is what the important pieces do:

- `ctx.cellSize` is available because view factories receive a `ViewContext` with the resolved theme, cell size, board, texture resolver, and shared map.
- All drawing happens in local cell coordinates. The runtime places the container's top-left at the entity's cell, so the cell center is `(cell / 2, cell / 2)`.
- `zBias` orders entities within the same row: goal `1` below box `2` below player `4`. Without it, a player standing on a goal could draw underneath the goal's ring.
- The box's `update` looks at the state's goals to choose its color. A box on a goal becomes green; this is derived entirely from `(entity, state)`.
- `container.scale.set(1)` in `update` is a small investment for the next chapter, where we will temporarily scale containers during animation and need finalize to restore them.
- `visual` tells host animations which sub-container represents the visual body; for the player it is the same as the container.

## Wire the views into the presentation

In `src/presentation.ts`, import the views and add them to the object:

```ts
import type { Presentation } from "rigidity/pixi";
import type { PushState } from "./rules";
import { pushViews } from "./views";

export const pushPresentation: Presentation<PushState> = {
  theme: {
    cellWidth: 48,
    fit: true,
    maxScale: 2.5,
    background: 0x0b1220,
    backgroundAlpha: 1,
    floor: 0x1c2940,
    gridColor: 0x7f93ae,
    gridAlpha: 0.25,
    timing: { move: 0.12, spawn: 0.18, remove: 0.12, ease: "power1.out" },
  },
  views: pushViews,
  fallback: "placeholder",
};
```

All three entity types now have views, so the placeholder fallback is never used. You could switch `fallback` to `"none"` to make missing views invisible; keeping `"placeholder"` during development is often helpful if you add a new entity type and forget a view.

## Try it yourself

Change the goal view to draw a filled square outline instead of circles, or give the player a small directional mark. Remember that perspective changes should be drawn so the cell center stays at `(cell / 2, cell / 2)`.

Then temporarily remove `goal` from `pushViews` and watch the placeholder `G` tile return. Put it back.

## Checkpoint

- [ ] The board shows a yellow goal ring, orange/green boxes, and a blue player.
- [ ] Pushing a box onto a goal turns it green, including after undo or reset.
- [ ] Pushing a box off a goal turns it back orange.
- [ ] `npm test` still passes; logic code was not touched by view changes.

The board now looks like a game. Next, keep host UI in sync with gameplay using hooks.
