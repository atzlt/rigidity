# 7. Give a box a real visual

Sprite specs are enough for colored tiles, but custom drawing needs an `EntityVisual`. The runtime gives each entity a host `Container` positioned in screen pixels, ordered by projected row, and faded on spawn/despawn. The visual owns everything inside that host. The host can move or fade without overwriting the visual's scale, alpha, or children; the visual exposes only explicit `tween` bindings if the animator should drive a property.

Create `src/box-visual.ts`:

```ts
import { Container, Graphics } from "pixi.js";
import { samePos, type Direction, type Entity } from "rigidity/core";
import type { EntityVisual, VisualContext } from "rigidity/pixi";
import type { PushState } from "./level";

export function createBoxVisual(
  ctx: VisualContext<PushState>,
  initial: Entity,
): EntityVisual<PushState, Direction> {
  const root = new Container();
  const shape = new Graphics();
  root.addChild(shape);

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

    shape.clear();
    shape
      .roundRect((w - size) / 2, (h - size) / 2, size, size, w * 0.12)
      .fill(onGoal ? 0xbad761 : 0xff9b5e)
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
```

Each part has one job:

- `ctx.projection.cellRect(0, 0)` returns the current cell size in pixels. The projection is the only logical-cell-to-pixel map; visuals never multiply by a fixed cell width.
- `layout` reruns `draw` when the viewport changes the projection.
- `update` derives appearance from `(entity, state)`. Moving a box onto a goal changes state and update repaints it green.
- `root.scale.set(1)` gives finalize a canonical scale to restore after animation.
- `order` breaks ties within a projected row.
- `content` names the main transform subtree; `visualContent(visual)` returns `content ?? root`.

In `src/presentation.ts`, import the factory:

```ts
import { createBoxVisual } from "./box-visual";
```

Replace the `box` sprite spec with:

```ts
box: { create: createBoxVisual },
```

Push a box onto a goal and it turns green; push it off and it turns orange. Undo and reset restore the same state-derived color. Replace the goal sprite with a custom visual using `Graphics.circle(...).stroke(...)` and `ctx.projection.cellRect(0, 0)` for its radius.
