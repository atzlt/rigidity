# 7. Give a box a real visual

Our tinted squares prove the game works, but they do not tell us much about the pieces. A box should look like a box, and it should look different when it has reached a goal. Rigidity lets us supply our own Pixi drawing for any entity type.

Let’s create `src/box-visual.ts`:

```ts
import { Graphics } from "pixi.js";
import type { Direction } from "rigidity/core";
import type { EntityVisual, VisualContext } from "rigidity/pixi";
import type { BoxEntity, PushState } from "./level";

export function createBoxVisual(
  ctx: VisualContext<PushState>,
  initial: BoxEntity,
): EntityVisual<PushState, Direction> {
  const root = new Graphics();
  root.tint = initial.glow ? 0xbad761 : 0xff9b5e;

  return {
    root,
    order: () => 2,
    tween: {
      glow: {
        target: root,
        property: "tint",
        map: (glow) => (glow ? 0xbad761 : 0xff9b5e),
      },
    },
    layout() {
      const w = ctx.projection.cellWidth;
      const h = ctx.projection.cellHeight;
      const size = w * 0.72;

      root.clear();
      root
        .roundRect((w - size) / 2, (h - size) / 2, size, size, w * 0.12)
        .fill(0xffffff)
        .stroke({ color: 0x0b1220, width: 2, alpha: 0.35 });
      root.pivot.set(w / 2, h / 2);
      root.position.set(w / 2, h / 2);
    },
  };
}
```

Rigidity calls `createBoxVisual` once for each box visual it creates and keeps the returned object. Here is what its parts do:

- `root` is the box’s drawing—a Pixi `Graphics` object. Rigidity places it at the box’s cell on screen and removes it when the box disappears.
- `layout()` runs once when the visual mounts and again whenever the window size changes the cell size. We build the rounded box directly inside it using `ctx.projection.cellWidth` and `ctx.projection.cellHeight` for the cell size. Pixi keeps displaying that stored shape on every frame without rebuilding it.
- We set the starting tint once from `initial.glow`: green if the box begins on a goal, orange otherwise. This happens in the factory because the factory runs once; `layout()` runs again on resize, so it only rebuilds geometry and leaves the animator-controlled tint alone.
- `order` tells Rigidity that boxes draw above goals when they share a cell.
- Setting both `root.pivot` and `root.position` to the cell center makes animations that change `root.scale` grow from the box’s center instead of its upper-left corner.

How do we know how big a cell is? `ctx` is the context Rigidity hands to the visual. Its `projection` translates between board cells and screen pixels, and exposes the cell’s current pixel size as `cellWidth` and `cellHeight`. The code automatically adapts when the window changes size.

Let’s switch the presentation’s box entry to this factory:

```ts
import { createBoxVisual } from "./box-visual";
```

```ts
box: { create: createBoxVisual },
```

Move a box onto a goal and it turns green; push it off and it turns orange again. As an experiment, give goals a custom visual too: build a `Graphics` circle stroked in yellow directly in its `layout`, use `ctx.projection.cellWidth` and `ctx.projection.cellHeight` for its size, and keep its `order` at `0`.

## Where does the tint animation come from?

Earlier we saw that Rigidity has a **default animator**. Every game starts with it unless we replace it later. It listens to deltas and animates their effects with GSAP: a `transition` delta moves a piece, and `spawn`/`despawn` deltas fade pieces in and out.

Our rule now moves a box _and_ changes the box’s `glow` property. The animator knows which box the delta refers to by `id`, but it cannot know that `glow` should control the box’s Pixi `tint`. One game might use `glow` for alpha, another for scale, and another for a texture swap. That is what the `tween` entry declares:

```ts
tween: {
  glow: {
    target: root,
    property: "tint",
    map: (glow) => (glow ? 0xbad761 : 0xff9b5e),
  },
},
```

It tells the default animator: “when this visual’s box has a changed `glow` and a delta names its `id`, animate `root.tint` from the old mapped color to the new one.” The default animator uses GSAP’s Pixi color support for `tint`, so the color blends smoothly through RGB instead of interpolating the packed integer. The Graphics shape stays untouched.

`tween` belongs to the visual because the visual owns `root.tint`. The default animator uses it, and our own registered motions in chapter 9 will share the same animation timeline. Undo and reset also change `glow` back, producing deltas that name the box, so the tint returns automatically.
