# 7. Give a box a real visual

Our tinted squares prove the game works, but they do not tell us much about the pieces. A box should look like a box, and it should look different when it has reached a goal. Rigidity lets us supply our own Pixi drawing for any entity type.

Let’s create `src/box-visual.ts`:

For custom Pixi drawing, use an `EntityVisualFactory`: a function Rigidity calls once for each mounted box. It receives the visual context and the box, then returns an `EntityVisual` containing the Pixi objects and their layout/animation behavior. A sprite spec is simpler when one configured sprite is enough; this box needs custom drawing, so we’ll use a factory.

```ts
import { Container, Graphics } from "pixi.js";
import type { Direction } from "@atzlt/rigidity/core";
import type { EntityVisualFactory } from "@atzlt/rigidity/pixi";
import type { BoxEntity, PushState } from "./level";

export const createBoxVisual: EntityVisualFactory<PushState, Direction, BoxEntity> = (
  ctx,
  initial,
) => {
  const root = new Container();
  const shape = new Graphics();
  root.addChild(shape);
  shape.tint = initial.glow ? 0xbad761 : 0xff9b5e;

  return {
    root,
    order: () => 2,
    tween: {
      glow: {
        target: shape,
        property: "tint",
        map: (glow) => (glow ? 0xbad761 : 0xff9b5e),
      },
    },
    layout() {
      const w = ctx.projection.cellWidth;
      const h = ctx.projection.cellHeight;
      const size = w * 0.72;

      shape.clear();
      shape
        .roundRect((w - size) / 2, (h - size) / 2, size, size, w * 0.12)
        .fill(0xffffff)
        .stroke({ color: 0x0b1220, width: 2, alpha: 0.35 });
      root.pivot.set(w / 2, h / 2);
      root.position.set(w / 2, h / 2);
    },
  };
};
```

Rigidity calls `createBoxVisual` once for each box visual it creates and keeps the returned object. Here is what its parts do:

- `root` is a Pixi `Container` holding the box's `Graphics` drawing. Rigidity places the root at the box's cell and removes it when the box disappears.
- `layout()` draws the box using the current cell size. Rigidity calls it when the visual is created and whenever the projection changes, such as on resize.
- The factory sets the starting tint from `initial.glow`: green if the box begins on a goal, orange otherwise. `layout()` only redraws the shape, so it does not overwrite an animated tint.
- `order` tells Rigidity that boxes draw above goals when they share a cell.
- Setting both `root.pivot` and `root.position` to the cell center makes animations that change `root.scale` grow from the box’s center instead of its upper-left corner.

The factory receives `ctx`, a `VisualContext` with the current `projection`. The projection converts board cells to screen pixels and provides the current `cellWidth` and `cellHeight`.

Let’s switch the presentation’s box entry to this factory:

```ts
import { createBoxVisual } from "./box-visual";
```

```ts
box: createBoxVisual,
```

Move a box onto a goal and it turns green; push it off and it turns orange again. As an experiment, give goals a custom visual too: build a `Graphics` circle stroked in yellow directly in its `layout`, use `ctx.projection.cellWidth` and `ctx.projection.cellHeight` for its size, and keep its `order` at `0`.

## Where does the tint animation come from?

Earlier we saw that Rigidity has a **default animator**. Every game starts with it unless we replace it later. It listens to deltas and animates their effects with GSAP: a `transition` delta moves a piece, and `spawn`/`despawn` deltas fade pieces in and out.

Our rule now moves a box _and_ changes the box’s `glow` property. The animator knows which box the delta refers to by `id`, but it cannot know that `glow` should control the box’s Pixi `tint`. One game might use `glow` for alpha, another for scale, and another for a texture swap. That is what the `tween` entry declares:

```ts
tween: {
  glow: {
    target: shape,
    property: "tint",
    map: (glow) => (glow ? 0xbad761 : 0xff9b5e),
  },
},
```

It tells the default animator: “when this visual’s box has a changed `glow` and a delta names its `id`, animate `shape.tint` from the old mapped color to the new one.” The default animator uses GSAP’s Pixi color support for `tint`, so the color blends smoothly through RGB instead of interpolating the packed integer. The shape geometry stays untouched.

`tween` belongs to the visual because the visual owns `shape.tint`. Registered motions can add work to the same timeline as the default animator. Undo and reset also change `glow`, so the tint animates back automatically.
