# 8. Draw entities with entity visuals

Tinted sprite squares prove the logic and pipeline work, but a game needs its own art. In this chapter you replace the simple sprite specs with custom `EntityVisual` factories that draw goals, boxes, and the player with Pixi `Graphics`, in screen pixels via the projection.

## Understand the `EntityVisual` contract

`Presentation.entityVisuals` maps entity types to a sprite spec or a custom `EntityVisual` factory:

- A sprite spec is data: texture, size, anchor, offset, tint, alpha, visibility, and order, each optionally a function of `(entity, state)`.
- A factory is a function `(ctx, entity) => EntityVisual` or an object `{ create(ctx, entity) }`. It is the escape hatch for custom drawing, multiple display objects, hit areas, pointer interactions, or state-dependent geometry.

The runtime wraps every visual in its own entity host container:

```text
entity layer root
└── runtime host       ← positioned in screen pixels, row-sorted, faded on spawn/despawn
    └── visual.root    ← owned by your EntityVisual
```

Your responsibilities and the runtime's:

- The runtime positions the **host** at the projected cell rectangle using the active `Projection`, orders it by projected row then visual `order`, and owns host alpha during spawn/despawn fades.
- The visual owns everything under `root`: its child display objects, its own alpha/scale/transform, and what `update` draws. There is no `managed` or `preserveAlpha` flag because the runtime and visual own separate containers.
- `update(entity, state, transition?)` is called on mount, during reconcile for surviving visuals, and at finalize with `undefined`. Derive the canonical look from `(entity, state)` so finalize restores it after animation.
- `layout(projection)` is called when the projection changes (and after creation). Recompute any pixel geometry here using `projection.cellRect(x, y)`; never rely on a fixed `cellSize` field.
- `order(entity, state)` is the overlap tie-breaker inside an entity layer. The default animator still sorts projected rows first.
- `tween` declares numeric entity properties that the default animator may tween on visual-owned objects. We will use this in the exercises.
- `destroy` releases non-container resources; the runtime destroys the host and `root`.

## Create the visual factories

Create `src/visuals.ts`. Each factory draws in local pixel coordinates whose origin is the top-left of its projected cell; the cell dimensions come from `ctx.projection.cellRect(0, 0)`.

```ts
import { Container, Graphics } from "pixi.js";
import { samePos, type Direction, type Entity } from "rigidity/core";
import type { EntityVisual, Presentation, VisualContext } from "rigidity/pixi";
import type { PushState } from "./state";

type PushVisuals = NonNullable<Presentation<PushState, Direction>["entityVisuals"]>;

function cellSize(ctx: VisualContext<PushState>): { w: number; h: number } {
  const rect = ctx.projection.cellRect(0, 0);
  return { w: rect.width, h: rect.height };
}

function createGoalVisual(
  ctx: VisualContext<PushState>,
  initial: Entity,
): EntityVisual<PushState, Direction> {
  const root = new Container();
  const ring = new Graphics();
  const dot = new Graphics();
  root.addChild(ring, dot);

  const draw = () => {
    const { w, h } = cellSize(ctx);
    ring.clear();
    dot.clear();
    ring.circle(w / 2, h / 2, w * 0.28).stroke({ color: 0xffd76d, width: 2 });
    dot.circle(w / 2, h / 2, w * 0.1).fill({ color: 0xffd76d });
  };
  draw();

  return {
    root,
    content: root,
    order: () => 1,
    update() {
      root.scale.set(1);
      draw();
    },
    layout() {
      draw();
    },
  };
}

function createBoxVisual(
  ctx: VisualContext<PushState>,
  initial: Entity,
): EntityVisual<PushState, Direction> {
  const root = new Container();
  const shape = new Graphics();
  root.addChild(shape);

  let entity = initial;
  let state = ctx.state;

  const draw = () => {
    const { w, h } = cellSize(ctx);
    const size = w * 0.72;
    const insetX = (w - size) / 2;
    const insetY = (h - size) / 2;
    const onGoal = (state as PushState).entities.some(
      (candidate) => candidate.type === "goal" && samePos(candidate.pos, entity.pos),
    );
    shape.clear();
    shape
      .roundRect(insetX, insetY, size, size, w * 0.12)
      .fill({ color: onGoal ? 0xbad761 : 0xff9b5e })
      .stroke({ color: 0x0b1220, width: 2, alpha: 0.35 });
  };
  draw();

  return {
    root,
    content: root,
    order: () => 2,
    update(next, nextState) {
      entity = next;
      state = nextState;
      root.scale.set(1);
      draw();
    },
    layout() {
      draw();
    },
  };
}

function createPlayerVisual(
  ctx: VisualContext<PushState>,
  initial: Entity,
): EntityVisual<PushState, Direction> {
  const root = new Container();
  const body = new Graphics();
  root.addChild(body);

  const draw = () => {
    const { w, h } = cellSize(ctx);
    body.clear();
    body.circle(w / 2, h / 2, w * 0.26).fill({ color: 0x6fc3ff });
    body.circle(w / 2, h / 2, w * 0.26).stroke({ color: 0xffffff, width: 2, alpha: 0.7 });
  };
  draw();

  return {
    root,
    content: root,
    order: () => 4,
    update() {
      root.scale.set(1);
      draw();
    },
    layout() {
      draw();
    },
  };
}

export const pushVisuals: PushVisuals = {
  goal: { create: (ctx, entity) => createGoalVisual(ctx, entity) },
  box: { create: (ctx, entity) => createBoxVisual(ctx, entity) },
  player: { create: (ctx, entity) => createPlayerVisual(ctx, entity) },
};
```

What is happening:

- `ctx.projection.cellRect(0, 0)` provides the current projected cell dimensions in pixels. `layout` redraws with the new size after resize, so drawings stay sharp and centered.
- `root` is the visual-owned subtree; the runtime host already sits at the entity's projected cell top-left, so local origin is that cell's top-left.
- `order` is an overlap tie-breaker inside the entity layer: goal 1 is below box 2 below player 4 within a projected row.
- The box's `draw` reads the state's goals to decide whether it is on a goal. This is derived entirely from `(entity, state)`.
- `root.scale.set(1)` in `update` is a small investment for the next chapter: a custom animation will briefly scale `content`, and finalize's `update` restores scale to 1.
- `content` points to the main transformable subtree (`root` here); `visualContent(visual)` returns `content ?? root` for host animations.

## Wire the visuals into the presentation

In `src/presentation.ts`, import `pushVisuals` and replace the earlier sprite specs:

```ts
import { createDefaultAnimator, type Presentation } from "rigidity/pixi";
import type { Direction } from "rigidity/core";
import type { PushState } from "./state";
import { pushVisuals } from "./visuals";

export const pushPresentation: Presentation<PushState, Direction> = {
  entityVisuals: pushVisuals,
  animator: createDefaultAnimator<PushState, Direction>({
    timing: { move: 0.12, spawn: 0.18, remove: 0.12, ease: "power1.out" },
  }),
  input: {
    actions: {
      ArrowUp: "up",
      ArrowDown: "down",
      ArrowLeft: "left",
      ArrowRight: "right",
      w: "up",
      W: "up",
      s: "down",
      S: "down",
      a: "left",
      A: "left",
      d: "right",
      D: "right",
    },
    undo: ["z", "Z"],
    reset: ["r", "R"],
    quit: ["q", "Q"],
  },
};
```

All three entity types now have custom visuals. If an entity type is missing from `entityVisuals`, its host mounts an empty visual and nothing is drawn; the framework gives no placeholder.

## Try it yourself

Change the goal visual to draw a filled square outline instead of circles, or add a small directional mark to the player. Keep the cell center at `(w / 2, h / 2)` based on `ctx.projection.cellRect`.

Then remove `goal` from `pushVisuals` and observe that goal graphics simply disappear (boxes still turn green when on goals because that logic reads state). Put it back.

## Checkpoint

- [ ] The board shows a yellow goal ring, orange/green boxes, and a blue player.
- [ ] Pushing a box onto a goal turns it green, including after undo or reset.
- [ ] Pushing a box off a goal turns it back orange.
- [ ] `npm test` still passes; logic code was not changed by visual changes.
- [ ] You can explain the difference between the runtime host and `visual.root`.

The board now looks like a game. Next, keep host UI in sync with gameplay using hooks.
