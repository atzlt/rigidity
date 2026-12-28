# 9. Add a bump animation

Moved entities should briefly pulse so each turn feels responsive. The rules already emit `transition` deltas for movement. Add a second, purely visual delta named `bump`; state stays unchanged.

In `src/rules.ts`, add a bump after the player's move delta:

```ts
const deltas: Delta[] = [
  { type: "transition", id: player.id, to: { pos: target } },
  { type: "bump", id: player.id },
];
```

For a pushed box, append its bump after its move:

```ts
deltas.push({ type: "transition", id: box.id, to: { pos: beyond } });
deltas.push({ type: "bump", id: box.id });
```

Deltas are plain data. The bump does not need any state field or rule logic; it only tells presentation “this entity got bumped”.

Create `src/animator.ts`:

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

`createDefaultAnimator` already handles `transition`, `spawn`, and `despawn` with the configured timing. `register("bump", bump)` adds one more motion for the `bump` delta type; registering `transition`, `spawn`, or `despawn` would replace those built-ins.

The motion receives the delta and `api`. `api.entity(id)` finds the moving entity's live `{ host, visual }` handle. `visualContent(handle.visual)` returns the visual's main transform node—for the box, its `root` `Graphics`. `api.timeline.to(...)` adds a GSAP scale-up/scale-back tween to the same paused timeline used for movement. The final `0` starts the bump at time zero, alongside the slide.

In `src/presentation.ts`, import `pushAnimator` and add `animator: pushAnimator` to the presentation object. Moving or pushing now pulses both affected entities.

`update` calls `root.scale.set(1)`, so each pulse settles at normal size and interrupted animations still end at canonical scale.

Try this: change duration to `0.4`, scale to `1.4`, and timeline position from `0` to `"<"` to compare timing. Then remove `root.scale.set(1)` from `createBoxVisual`'s `update` and remove `yoyo`/`repeat`, leaving scale `1.2`. Repeated pushes leave boxes enlarged until finalize can no longer restore them; put the reset line back.
