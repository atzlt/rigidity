# 9. Add a bump animation

We want a quick pulse whenever something moves, so each turn feels finished. Our rules already send a `transition` delta for the slide. Let's add a second delta named `bump` for the pulse.

A delta is a small message from our rules to the presentation. `transition` says “this piece moved to this cell”; `bump` says “this piece was bumped.” Deltas are plain data and do not change the puzzle state. The presentation decides what each delta looks like.

In `src/rules.ts`, let's add a bump after the player's move delta:

```ts
const deltas: Delta[] = [
  { type: "transition", id: player.id, to: { pos: target } },
  { type: "bump", id: player.id },
];
```

When we push a box, we append its bump after its move:

```ts
deltas.push({ type: "transition", id: box.id, to: { pos: beyond } });
deltas.push({ type: "bump", id: box.id });
```

The `bump` delta still names the entity by id, so the presentation knows which piece to animate.

Let's create `src/animator.ts`:

```ts
import type { Direction } from "rigidity/core";
import { createDefaultAnimator, visualContent, type Motion } from "rigidity/pixi";
import type { PushState } from "./level";

export const pushAnimator = createDefaultAnimator<PushState, Direction>({
  timing: { move: 0.12, spawn: 0.18, remove: 0.12, ease: "power1.out" },
});

const bump: Motion<PushState, Direction> = (delta, api) => {
  if (typeof delta.id !== "number") return;
  const handle = api.entity(delta.id);
  if (!handle) return;

  api.timeline.to(
    visualContent(handle.visual),
    {
      pixi: { scale: 1.12 },
      duration: 0.08,
      yoyo: true,
      repeat: 1,
      ease: "power1.out",
    },
    0,
  );
};

pushAnimator.register("bump", bump);
```

The default animator already handles `transition` (move), `spawn` (appear), and `despawn` (disappear), using the timing above. With `register("bump", bump)` we teach it what a `bump` delta should look like. If we registered `"transition"`, `"spawn"`, or `"despawn"` instead, we would replace one of its built-in effects.

Inside the `bump` function, we use:

- `delta.id` is the entity named by the delta. `api.entity(id)` finds that piece's visual on screen, as `{ host, visual }`. The check `if (typeof delta.id !== "number") return;` protects us against unexpected delta data.
- `visualContent(handle.visual)` gives us the object to animate: the visual's own drawing.
- `api.timeline.to(...)` adds a GSAP animation to the same timeline that plays the slide. Scale grows to `1.12` and returns to `1` because of `yoyo` and `repeat`. The last argument, `0`, means this animation starts at the beginning of the turn, at the same time as movement.

Let's import `pushAnimator` in `src/presentation.ts` and add `animator: pushAnimator` to `pushPresentation`. Moving or pushing now slides the pieces while they pulse.

Our `update` in `createBoxVisual` sets `root.scale.set(1)` every time a turn finishes, so the pulse cannot leave a box permanently enlarged—even if the player interrupts it with undo or reset.

Let's try changing duration to `0.4`, scale to `1.4`, and timeline position from `0` to `"<"`. Then we can remove `root.scale.set(1)` from the box's `update` and remove `yoyo` and `repeat`, leaving scale `1.2`. Repeated pushes leave boxes stuck large because nothing resets their scale. Let's put the reset line back.
