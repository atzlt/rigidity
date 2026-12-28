# 7. Give a box a real visual

Our tinted squares prove the game works, but they do not tell us much about the pieces. A box should look like a box, and it should look different when it has reached a goal. Rigidity lets us supply our own Pixi drawing for any entity type.

Let’s create `src/box-visual.ts`:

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

We can think of `createBoxVisual` as a maker function. Rigidity calls it once, when the first box appears, and keeps the object we return. That object tells Rigidity two things: what the box’s drawing is, and how to update it during the game.

- `root` is the drawing itself—a Pixi `Graphics` here. Rigidity places it at the box’s cell on screen and removes it when the box disappears, so we never have to manage its screen position ourselves.
- Our `draw` function clears the old shape and paints a rounded box centered in its cell. It checks the current state to see whether any goal shares the box’s position: green if the box is home, orange otherwise.
- `update(entity, state)` is called whenever the box or board changes. We save the newest entity and state, reset the scale, and redraw. That is why pushing a box onto a goal turns it green—and why undo or reset also returns it to the right color without us writing any special undo code.
- `layout()` is called when the window size changes how large a cell is on screen. It calls `draw` again so the box keeps fitting its new cell size.
- `root.scale.set(1)` matters because animation may temporarily stretch or shrink the box. Setting the scale back in `update` guarantees the box returns to normal size when a turn settles.
- `order` plays the same role as it did in our sprite table: it tells Rigidity that boxes draw above goals when they share a cell.

How did we know how big a cell is? `ctx` is the context Rigidity hands to our visual. Its `projection` translates between board cells and screen pixels. `ctx.projection.cellRect(0, 0)` gives the screen rectangle of cell `(0, 0)`; its width and height are the current size of any cell. Using it means our drawing automatically adapts when the window changes size.

Let’s tell the presentation to use this factory instead of the box sprite. In `src/presentation.ts`, we import it and replace the `box` entry:

```ts
import { createBoxVisual } from "./box-visual";
```

```ts
box: { create: createBoxVisual },
```

Let's move a box onto a goal and it turns green; pushing it off turns it orange again. As an experiment, we can give goals a custom visual too: create a `Graphics` circle stroked in yellow, sized from `ctx.projection.cellRect(0, 0)`, and keep its `order` at `0`.
