# 7. Give a box a real visual

A tinted square works as a placeholder, but boxes should look like boxes—and change color when standing on a goal. For custom drawing, create an `EntityVisual` factory.

Rigidity gives each entity a runtime-owned host `Container` positioned in screen pixels, ordered by row, and faded on spawn/despawn. Your visual draws inside `root`. Keeping them separate means the runtime can slide or fade the host without overwriting your own scale, alpha, or children.

Create `src/box-visual.ts`:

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

- `ctx.projection.cellRect(0, 0)` gives the cell's current pixel width and height. The projection is the only cell-to-pixel map, so visuals never hard-code a cell size.
- `draw` checks state to choose orange or green. When a box moves onto a goal, `update` receives the new state and redraws it green.
- `layout` calls `draw` after the viewport changes the projection.
- `root.scale.set(1)` restores the canonical scale after animation; a custom motion can temporarily scale `root`, and finalize calls `update` to put it back.
- `order` breaks same-row overlap ties, matching the sprite's old `order`.

In `src/presentation.ts`, import the factory:

```ts
import { createBoxVisual } from "./box-visual";
```

Replace the `box` sprite spec with:

```ts
box: { create: createBoxVisual },
```

Push a box onto a goal and it turns green; push it off and it turns orange. Undo and reset return to the same state-derived color.

Try this: give the goal a custom visual too. Create a `Graphics` circle with `.stroke(...)`, size it from `ctx.projection.cellRect(0, 0)`, and keep `order: 0`.
