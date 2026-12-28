# 10. Add a custom animation

Moving entities and fading spawns/despawns are built into the default animator, but games often have effects that are uniquely theirs. In this chapter you will emit a custom `bump` delta and compose a handler onto the default animator's GSAP timeline.

## Emit a custom delta from the rules

Open `src/rules.ts` and change `step` so every accepted move adds a `bump` delta for the player, and pushing a box also adds one for the box. The delta is just a tagged object; `id` lets the animator find the entity's view.

```ts
  step(draft, action) {
    if (!isDirection(action)) return null;

    const player = entityById(draft, draft.playerId);
    if (!player) return null;

    const target = stepPos(player.pos, action);
    if (!isWalkable(draft.map, target)) return null;

    const boxes = entitiesOfType(draft, "box");
    const box = boxes.find((entity) => samePos(entity.pos, target));
    const deltas: Delta[] = [
      { type: "transition", id: player.id, to: { pos: target } },
      { type: "bump", id: player.id },
    ];

    if (box) {
      const beyond = stepPos(target, action);
      if (!isWalkable(draft.map, beyond)) return null;
      if (boxes.some((entity) => samePos(entity.pos, beyond))) return null;

      box.pos = beyond;
      deltas.push({ type: "transition", id: box.id, to: { pos: beyond } });
      deltas.push({ type: "bump", id: box.id });
    }

    player.pos = target;
    return deltas;
  },
```

`bump` has no built-in meaning to Rigidity. The default animator would ignore the unknown tag (apart from automatic view binding tweening, described in the guide). We are about to teach it what to do.

> **Why not change state for an effect?** The bump is presentation, not game logic. Keeping visual-only feedback in deltas and the animator means state snapshots stay clean, undo/reset do not replay bumps, and rules tests can ignore or assert the custom tag without knowing how it is drawn.

## Compose a handler onto the default animator

Create `src/animator.ts`. `createDefaultAnimator` returns an animator that handles `transition`, `spawn`, and `despawn` deltas. The `deltas` option inserts handlers keyed by delta type on the same paused timeline, in delta order, before the built-in pass for that type.

```ts
import type { Delta } from "rigidity/core";
import { createDefaultAnimator, type Animator, type AnimatorContext } from "rigidity/pixi";
import type { PushState } from "./rules";

export function createPushAnimator(ctx: AnimatorContext<PushState>): Animator<PushState> {
  return createDefaultAnimator(ctx, {
    deltas: {
      bump(delta: Delta, { timeline, view }) {
        if (typeof delta.id !== "number") return;
        const target = view(delta.id);
        if (!target) return;

        timeline.to(
          target.container,
          {
            pixi: { scale: 1.12 },
            duration: 0.08,
            yoyo: true,
            repeat: 1,
            ease: "power1.out",
          },
          0,
        );
      },
    },
  });
}
```

Some details of this handler:

- `delta` is an untrusted tagged object. `delta.id` is `unknown`, so narrow it to a number before `view(id)`. `view(id)` returns the live `EntityView` for that entity.
- `timeline` is the default animator's GSAP timeline. The default animator is still building it; handlers only add tweens. It will play the timeline after processing every delta.
- `pixi: { scale: 1.12 }` uses GSAP's Pixi plugin, which `rigidity/pixi` registers when imported. It tweens the Pixi container's scale. `yoyo: true` plus `repeat: 1` returns the scale to where it started.
- The final `0` is a GSAP position parameter: start this tween at time 0, alongside the movement tween. Without it, the bump would start after the preceding tween finishes.
- The view's `update` already resets `container.scale` to `1`. When the transition finalizes, `view.update` runs again, so even an interrupted bump restores the canonical scale.

## Install the animator in the presentation

In `src/presentation.ts`, add the import and the `animator` field:

```ts
import type { Presentation } from "rigidity/pixi";
import type { PushState } from "./rules";
import { createPushAnimator } from "./animator";
import { pushViews } from "./views";

export const pushPresentation: Presentation<PushState> = {
  theme: {
    cellWidth: 48,
    fit: true,
    maxScale: 2.5,
    background: 0x0b1220,
    backgroundAlpha: 1,
    floor: 0x1c2940,
    gridColor: 0x7f93ae,
    gridAlpha: 0.25,
    timing: { move: 0.12, spawn: 0.18, remove: 0.12, ease: "power1.out" },
  },
  views: pushViews,
  animator: createPushAnimator,
  fallback: "placeholder",
};
```

## Update the tests

The delta arrays changed, so tests that asserted their exact length or positions must change. The first push now emits four deltas:

```ts
it("keeps the delta order: transition, bump, transition, bump", () => {
  const session = freshSession();
  const transition = session.dispatch("right");

  expect(transition?.deltas.map((delta) => delta.type)).toEqual([
    "transition",
    "bump",
    "transition",
    "bump",
  ]);
  expect(transition?.deltas[1]).toMatchObject({
    type: "bump",
    id: session.state.playerId,
  });
});
```

Run `npm test` and update the other delta assertions the same way. It is useful to notice this: tests that pin delta order are guarding the animation script produced by your rules. Adding a visual delta is a rules change with an observable contract, even though the end state is identical.

## Try it

Move the player and push a box in the browser. The bump should be quick and subtle: player and box scale up and settle back while moving. Then change the handler's duration to `0.4` and its scale to `1.4` to make it obvious. Try changing the position parameter from `0` to `"<"` and predict how the timing changes.

Now break it on purpose: remove the `container.scale.set(1)` line from the player view, make the bump end at scale `1.2` without `yoyo`/`repeat`, and play several moves. You will see the scale drift because finalize has no state-derived scale to restore. Put the reset back.

## Checkpoint

- [ ] Rules emit a custom `bump` delta in a deterministic order.
- [ ] `createPushAnimator` handles `bump` on the default timeline; transition movement still works.
- [ ] Tests reflect the new delta sequence.
- [ ] Bumps return to scale `1` after animation and after interruption.

Your game now has custom presentation logic without changing `Session` or `GameRuntime`. Last, let's edit the level in the browser.
