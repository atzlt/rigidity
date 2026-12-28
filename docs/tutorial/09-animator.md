# 9. Add a bump animation

Moving pieces work, but each turn could feel a little more alive. We want a quick pulse whenever something moves. How do we tell the presentation to do that?

We already have a channel for talking from rules to presentation: **deltas**. When the player moves, our rule returns a `transition` delta, and the default animator uses it to slide the visual. Let’s add a second delta named `bump` for the pulse. A delta is just a small message—its `type` says what happened, and fields like `id` say which entity it concerns. The rules decide _that_ a piece moved; the presentation decides what that looks like.

In `src/rules.ts`, we add a bump right after the player’s move delta:

```ts
const deltas: Delta[] = [
  { type: "transition", id: player.id, to: { pos: target } },
  { type: "bump", id: player.id },
];
```

When a box is pushed, we append its bump after its move:

```ts
deltas.push({ type: "transition", id: box.id, to: { pos: beyond } });
deltas.push({ type: "bump", id: box.id });
```

Why put a visual effect in the rules at all? Because the rule is the part that knows a box was pushed. Adding `bump` there lets the rule report the event without deciding how a bump looks. Later we could make a bump flash, shake, or play a sound by changing only the presentation.

Now we need to teach Rigidity what `bump` means. The default animator already understands `transition`, `spawn`, and `despawn`, but it has never heard of `bump`. We can register a new **motion** for it. Let’s create `src/animator.ts`:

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

  const content = visualContent(handle.visual);
  api.timeline.to(
    content,
    {
      pixi: { scale: content.scale.x * 1.12 },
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

`createDefaultAnimator` gives us an animator that already knows how to move pieces, fade new ones in, fade removed ones out using the timing we chose, and animate the box tint through the `tween` binding from the previous chapter. `pushAnimator.register("bump", bump)` adds one more reaction: whenever a delta with type `"bump"` appears, run our `bump` function. If we registered `"transition"`, `"spawn"`, or `"despawn"` instead, we would replace one of the built-in reactions.

Inside `bump`:

- `delta.id` is the entity the delta is about. `api.entity(id)` looks up that piece’s visual on screen. The check `if (typeof delta.id !== "number") return;` guards against malformed delta data.
- `visualContent(handle.visual)` gives us the drawing to animate. Rigidity registers GSAP’s Pixi plugin when `rigidity/pixi` is imported, so the `pixi: { ... }` properties below work without extra setup. We read the drawing’s current scale and tween to `1.12` times that value, so every piece pulses by the same proportion instead of shrinking toward an absolute scale. The box visual sets its pivot at the cell center, and sprites scale around their anchor, so the pulse grows from each piece’s center rather than its upper-left corner. `yoyo` and `repeat` bring it back to where it started. The last argument, `0`, places this animation at the very start of the turn, at the same time as the slide, because all effects in a turn share one timeline.

Let’s import `pushAnimator` in `src/presentation.ts` and set `animator: pushAnimator` in `pushPresentation`. Moving or pushing now slides the pieces while they pulse.

The `yoyo` and `repeat` settings make the scale return to `1` on their own. The animator owns the final state of every motion: any custom motion that changes a visual property must end at the value the next turn expects.

We could play with the effect. We change the duration to `0.4`, the factor to `1.4`, and the timeline position from `0` to `"<"`. If we remove `yoyo` and `repeat` while leaving the factor at `1.2`, each pulse leaves the piece larger until a later motion resets it. Put `yoyo` and `repeat` back and every piece recovers each turn.
