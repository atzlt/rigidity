# 9. Add a bump animation

Deltas are the presentation contract from rules. `transition` moves entities; add a visual-only `bump` delta without touching state. The default animator has a motion per delta type. Registering `bump` gives that tag a timeline action; registering `transition`, `spawn`, or `despawn` replaces its built-in motion.

In `src/rules.ts`, add a bump after the player's move delta:

```ts
const deltas: Delta[] = [
  { type: "transition", id: player.id, to: { pos: target } },
  { type: "bump", id: player.id },
];
```

When a box moves, append its bump after its move delta:

```ts
deltas.push({ type: "transition", id: box.id, to: { pos: beyond } });
deltas.push({ type: "bump", id: box.id });
```

The bump is plain data; state and rules don't need visual fields.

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

`createDefaultAnimator` handles `transition`, `spawn`, and `despawn` using the configured timing. `register("bump", bump)` adds a motion to the same paused GSAP timeline. A motion receives the delta and `api`:

- `api.entity(id)` returns the live `{ host, visual }` handle, including entities pending removal.
- `visualContent(handle.visual)` picks the visual's transform node (`content ?? root`).
- `api.timeline` accepts normal GSAP tweens; the final `0` starts the bump at time zero alongside movement.
- Motions run synchronously in delta order. Without a position argument a tween appends to the timeline end.

In `src/presentation.ts`, import `pushAnimator` and set `animator: pushAnimator`. Press a move key; player and pushed boxes pulse quickly, then settle at scale `1` because finalize calls `update`.

Try changing duration to `0.4`, scale to `1.4`, and timeline position from `0` to `"<"`. Remove `root.scale.set(1)` from `createBoxVisual`'s `update` and remove `yoyo`/`repeat`, leaving scale `1.2`: boxes stay enlarged after pushing until the reset line is restored.
