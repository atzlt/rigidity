# 10. Add a custom animation

Moving hosts and fading spawns/despawns are built into the default animator, but games often have unique effects. In this chapter you emit a custom `bump` delta and register a motion on the default animator's GSAP timeline.

## Emit a custom delta from rules

Open `src/rules.ts`. Add a `bump` delta for the player on every accepted move, and for the box when one is pushed. The delta is a plain tagged object; `id` lets the motion find the entity handle.

```ts
  step(draft, action) {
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

`Rules<PushState, Direction>` already types `action` as a direction, so there is no runtime direction guard. `bump` has no built-in meaning. The default animator ignores the unknown tag apart from automatic visual binding tweening; we will register a motion for it.

> **Why not change state for an effect?** The bump is presentation, not logic. Keeping visual-only feedback in deltas/motions keeps state snapshots clean, undo/reset don't replay bumps unless their diff deltas include it, and rule tests can assert the custom tag without knowing how it is drawn.

## Register a motion on the default animator

Create `src/animator.ts`. `createDefaultAnimator` returns a callable animator factory with timing options and a `register` method. It already handles `transition`, `spawn`, and `despawn`; registering `bump` adds another motion on the same timeline.

```ts
import type { Direction } from "rigidity/core";
import { createDefaultAnimator, visualContent, type Motion } from "rigidity/pixi";
import type { PushState } from "./state";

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

Details:

- `delta` is an untrusted tagged object. `delta.id` is `unknown`, so narrow it before calling `api.entity(id)`. The handle is `{ id, host, visual }`; `visualContent(handle.visual)` returns the visual's primary transform subtree (`content ?? root`).
- `api.timeline` is the default animator's paused GSAP timeline. Registered motions add tweens during construction; the default animator plays the timeline after processing all deltas.
- `pixi: { scale: 1.12 }` uses GSAP's Pixi plugin, which `rigidity/pixi` registers when imported. `yoyo: true` with `repeat: 1` returns scale to where it started.
- The final `0` starts this tween at time 0 alongside movement. Without a position parameter, the tween appends after the current timeline end.
- `pushAnimator.register("bump", bump)` adds the motion for delta type `"bump"`. Registering for `"transition"`, `"spawn"`, or `"despawn"` would replace the built-in motion for that delta type; `register` returns the same factory for chaining.
- Each `update` in our tutorials sets `root.scale.set(1)`, so finalize restores canonical scale after animation/interruption.

## Install the animator in the presentation

In `src/presentation.ts`, import `pushAnimator` and use it for the `animator` field:

```ts
import type { Presentation } from "rigidity/pixi";
import type { Direction } from "rigidity/core";
import type { PushState } from "./state";
import { pushVisuals } from "./visuals";
import { pushAnimator } from "./animator";

export const pushPresentation: Presentation<PushState, Direction> = {
  entityVisuals: pushVisuals,
  animator: pushAnimator,
  input: {
    actions: {
      ArrowUp: "up",
      ArrowDown: "down",
      ArrowLeft: "left",
      ArrowRight: "right",
      w: "up",
      W: "up",
      s: "down",
      S: "down",
      a: "left",
      A: "left",
      d: "right",
      D: "right",
    },
    undo: ["z", "Z"],
    reset: ["r", "R"],
    quit: ["q", "Q"],
  },
};
```

## Update the tests

Delta arrays changed, so tests pinning exact lengths/positions must change. The first push now emits four deltas:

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

Run `npm test` and update other delta assertions likewise. Delta order is part of your animation contract even when the end state is identical.

## Try it

Move the player and push a box. Both should quickly scale up and settle back while moving. Then change the motion duration to `0.4` and scale to `1.4`. Change the timeline position from `0` to `"<"` and predict how timing changes.

Break it on purpose: remove `root.scale.set(1)` from a visual's `update`, remove `yoyo`/`repeat` and end at scale `1.2`, then play several moves. Scale drifts because finalize has no state-derived scale to restore. Put the reset back.

## Checkpoint

- [ ] Rules emit a custom `bump` delta in deterministic order.
- [ ] `pushAnimator.register("bump", ...)` handles it using the shared default timeline; movement still works.
- [ ] Tests reflect the new delta sequence.
- [ ] Bumps return to scale `1` after animation and interruption.

Your game now has custom presentation without changing `Session` or `GameRuntime`. Next, edit levels in the browser.
