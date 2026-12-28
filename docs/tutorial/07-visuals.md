# 7. Give a box a real visual

Our tinted squares prove the game works, but they do not tell us much about the pieces. A box should look like a box, and it should look different when it has reached a goal. Rigidity lets us supply our own Pixi drawing for any entity type.

Let’s create `src/box-visual.ts`:

```ts
import { Graphics } from "pixi.js";
import type { Direction } from "rigidity/core";
import { cellRect, type EntityVisual, type VisualContext } from "rigidity/pixi";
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
      const rect = cellRect(ctx.projection, 0, 0);
      const w = rect.width;
      const h = rect.height;
      const size = w * 0.72;

      root.clear();
      root
        .roundRect((w - size) / 2, (h - size) / 2, size, size, w * 0.12)
        .fill(0xffffff)
        .stroke({ color: 0x0b1220, width: 2, alpha: 0.35 });
    },
  };
}
```

Rigidity calls `createBoxVisual` once, when the first box appears, and keeps the object we return. Here is what its parts do:

- `root` is the box’s drawing—a Pixi `Graphics` object. Rigidity places it at the box’s cell on screen and removes it when the box disappears.
- `layout()` runs once when the visual mounts and again whenever the window size changes the cell size. We build the rounded box directly inside it using `ctx.projection` for the cell width and height. Pixi keeps displaying that stored shape on every frame without rebuilding it.
- We set the starting tint once from `initial.glow`: green if the box begins on a goal, orange otherwise. This happens in the factory because the factory runs once; `layout()` runs again on resize, so it only rebuilds geometry and leaves the animator-controlled tint alone.
- `order` tells Rigidity that boxes draw above goals when they share a cell.

How do we know how big a cell is? `ctx` is the context Rigidity hands to the visual. Its `projection` translates between board cells and screen pixels. `cellRect(ctx.projection, 0, 0)` gives cell `(0, 0)`’s rectangle; `layout` uses its width and height, and the code automatically adapts when the window changes size.

Let’s switch the presentation’s box entry to this factory:

```ts
import { createBoxVisual } from "./box-visual";
```

```ts
box: { create: createBoxVisual },
```

Move a box onto a goal and it turns green; push it off and it turns orange again. As an experiment, give goals a custom visual too: build a `Graphics` circle stroked in yellow directly in its `layout`, use `cellRect(ctx.projection, 0, 0)` for its size, and keep its `order` at `0`.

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

It tells the default animator: “when this visual’s box has a changed `glow` and a delta names its `id`, animate `root.tint` from the old mapped color to the new one.” GSAP changes the `tint` property directly while the Graphics shape stays untouched.

`tween` belongs to the visual because the visual owns `root.tint`. The default animator uses it, and our own registered motions in chapter 9 will share the same animation timeline. Undo and reset also change `glow` back, producing deltas that name the box, so the tint returns automatically.
