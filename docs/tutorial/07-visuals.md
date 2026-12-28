# 7. Give a box a real visual

Our colored squares show that the puzzle works, but we can draw real boxes and make them react when they stand on a goal. Rigidity lets an entity type use custom Pixi drawing instead of a canned square. Let's create `src/box-visual.ts`:

```ts
import { Graphics } from "pixi.js";
import { samePos, type Direction, type Entity } from "rigidity/core";
import type { EntityVisual, VisualContext } from "rigidity/pixi";
import type { PushState } from "./level";

export function createBoxVisual(
  ctx: VisualContext<PushState>,
  initial: Entity,
): EntityVisual<PushState, Direction> {
  const root = new Graphics();
  let entity = initial;
  let state = ctx.state;

  const draw = () => {
    const rect = ctx.projection.cellRect(0, 0);
    const w = rect.width;
    const h = rect.height;
    const size = w * 0.72;
    const onGoal = state.entities.some(
      (candidate) => candidate.type === "goal" && samePos(candidate.pos, entity.pos),
    );

    root.clear();
    root
      .roundRect((w - size) / 2, (h - size) / 2, size, size, w * 0.12)
      .fill(onGoal ? 0xbad761 : 0xff9b5e)
      .stroke({ color: 0x0b1220, width: 2, alpha: 0.35 });
  };

  draw();

  return {
    root,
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
```

Rigidity calls `createBoxVisual` once, when the first box appears. In it, we build the drawing and return an object that tells Rigidity how to manage it:

- `root` is the drawing itself, a Pixi `Graphics` here. Rigidity places it at the box's cell on screen and removes it when the box disappears.
- `draw` clears the old shape and paints the box centered inside the cell: orange normally, green when `state` has a goal at the box's position.
- `update(entity, state)` is called whenever the box or board state changes. We store the latest values and redraw, so a pushed box turns green as soon as it lands on a goal.
- `layout()` is called when the window size changes how big a cell is on screen. Redrawing here keeps the box sharp and correctly sized.
- `ctx.projection.cellRect(x, y)` gives us the pixel rectangle of a board cell. `cellRect(0, 0)` tells us one cell's current width and height, so our drawing never hard-codes a pixel size.
- `order` plays the same role as the sprite's `order`: boxes draw above goals when they share a cell.

Let's open `src/presentation.ts` and import the factory:

```ts
import { createBoxVisual } from "./box-visual";
```

Then we replace the `box` sprite definition with:

```ts
box: { create: createBoxVisual },
```

When we move a box onto a goal it turns green; when we move it off it turns orange again. Undo and reset also restore the right color because the visual is always redrawn from the current state.

Let's make a custom goal visual the same way: a `Graphics` circle stroked in yellow, sized from `ctx.projection.cellRect(0, 0)`, with `order: 0`.
