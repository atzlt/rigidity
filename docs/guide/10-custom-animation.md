# 10. Custom animation

The default animator handles entity movement, bound numeric properties, and spawn/despawn fades. Add a registered motion for effects driven by deltas. Use a custom animator when the game needs a different animation system or asynchronous work.

1. **Register motions on the default animator** for delta-driven effects.
2. **Replace the animator factory** for fully custom scheduling, non-GSAP async work, or a different animation system.

## Choosing an extension level

| Need                                          | Use                                                          |
| --------------------------------------------- | ------------------------------------------------------------ |
| Custom delta tag (`bump`, `flash`, `light`)   | Default animator + `animator.register`                       |
| Change how a built-in delta type behaves      | Register a replacement motion for that type                  |
| Add pauses or sequences beside default tweens | Registered motion using the shared timeline                  |
| Animate layers or non-entity visuals          | Registered motion using `shared` handles, or custom animator |
| Async work or a different animation system    | Custom `AnimatorFactory`                                     |
| Transition-wide logic independent of deltas   | Custom animator                                              |

`register` is enough for most game-specific effects. A custom animator replaces the default, so it must implement all movement, fades, bindings, cancellation, and final visual values the game needs.

## Registering motions

```ts
import type { Direction } from "@atzlt/rigidity/core";
import { createDefaultAnimator, visualContent, type Motion } from "@atzlt/rigidity/pixi";
import type { PushState } from "./level";

declare const entityVisuals: EntityVisuals<PushState, Direction>;

const animator = createDefaultAnimator<PushState, Direction>({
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

animator.register("bump", bump);
```

Then install it on the presentation:

```ts
const presentation: Presentation<PushState, Direction> = {
  entityVisuals,
  animator,
};
```

A registered motion is responsible for adding timeline work for one delta type while the timeline is paused. Its constraints are:

- **Keyed by delta type.** `register(type, motion)` adds a new type or replaces a built-in motion (`transition`, `spawn`, `despawn`). There is one motion per delta type; branch inside it on payload fields if needed.
- **Synchronous.** Motions run while the timeline is paused. Return `void`; do not call `play()`, `kill()`, or `await` inside a motion. The default animator plays the timeline after processing all deltas.
- **Ordered.** Motions run in delta order, before the automatic changed-binding pass for that delta.
- **Shared timeline.** `api.timeline` includes built-in tweens. Use position parameters deliberately: `0` aligns with the start, `"<"` with the previous tween's start, `">"` with the previous tween's end, numeric times are absolute, and relative strings like `"-=0.05"` offset from the previous position. Omitting the position appends after the current timeline end.
- **Explicit durations.** Choose durations for custom tweens; `api.timing` exposes the animator's configured timing for consistency.
- **Live handles and snapshots.** `api.entity(id)` returns the live handle `{ host, visual }`, including hosts pending removal. `api.beforeEntity(id)` and `api.afterEntity(id)` return entity snapshots. Narrow `delta.id` before lookup.
- **Binding overlap.** Automatic binding tweening still runs after the motion for any numeric `id` and changed view bindings. Manually tweening a property that also has an automatic binding creates two conflicting tweens; disable one side. The default animator's first-wins claim covers its own binding pass, not tweens added directly.
- **Globals.** Deltas without a numeric `id` can still be handled. If a global motion needs an entity visual, look it up through a shared handle, an entity lookup, or a captured closure.

### Using the projection and host

Movement-like custom motions should use `cellRect(api.projection, x, y)` and set the host's screen position, just as the built-in `transition` motion does:

```ts
animator.register("teleport", (delta, api) => {
  if (typeof delta.id !== "number" || typeof delta.x !== "number" || typeof delta.y !== "number")
    return;
  const handle = api.entity(delta.id);
  if (!handle) return;

  const rect = cellRect(api.projection, delta.x, delta.y);
  handle.host.position.set(rect.x, rect.y);
});
```

A motion can also add an empty tween to create a pause or shift subsequent timeline positions:

```ts
animator.register("shadow", (_delta, api) => {
  api.timeline.to({}, { duration: 0.08 });
});
```

An empty tween appended without a position adds a delay to the shared timeline; later motions using default or `">"` positions begin after it.

### Overriding built-in motions

Registering a motion for `"transition"`, `"spawn"`, or `"despawn"` replaces that built-in motion:

```ts
animator.register("spawn", (delta, api) => {
  if (typeof delta.id !== "number") return;
  const handle = api.entity(delta.id);
  if (!handle) return;

  handle.host.alpha = 0;
  api.timeline.fromTo(
    handle.host,
    { alpha: 0, scale: 0.8 },
    { alpha: 1, scale: 1, duration: api.timing.spawn, ease: "back.out" },
    0,
  );
});
```

If the `transition` motion is replaced, the replacement is responsible for its position and property behavior. The built-in functions `transitionMotion`, `spawnMotion`, and `despawnMotion` are exported to wrap or reuse pieces of them.

Likewise, a transition-specific effect can inspect `api.transition.kind`:

```ts
animator.register("bump", (delta, api) => {
  if (api.transition.kind === "undo") return; // skip effect on undo
  bump(delta, api);
});
```

### Automatic highlighting without a custom motion

Before writing a motion, check whether declarative bindings suffice. If a box has a numeric state property `glow`, its visual can declare:

```ts
tween: {
  glow: {
    target: root,
    property: "alpha",
    map: (value) => 0.75 + 0.25 * value,
  },
},
```

and initialize `root.alpha` from the initial box's `glow` in the visual factory. Then any delta naming the box (including custom tags) automatically animates the glow change. No registered motion is needed.

## Writing a custom animator

Set `Presentation.animator` to an `AnimatorFactory<S, A>`:

```ts
type AnimatorFactory<S, A> = (ctx: AnimatorContext<S, A>) => Animator<S, A>;

interface AnimatorContext<S, A> {
  readonly projection: Projection;
  readonly shared: Map<unknown, unknown>;
  entity(id: number): EntityHandle<S, A> | undefined;
  texture(ref: TextureRef): Texture;
}
```

A custom animator owns the entire transition animation and is responsible for final visual state. The runtime still reconciles new and removed hosts, awaits `play`, and runs cleanup and hooks; it never snaps survivors afterward.

A no-op animator resolves immediately and leaves all visual values unchanged:

```ts
const instantAnimator: AnimatorFactory<MyState, MyAction> = () => ({
  play: () => Promise.resolve(),
});
```

It is useful only when nothing visible needs to move or change, such as tests or host-selected reduced-motion modes.

A custom animator that performs asynchronous work must keep a cancellation flag and settle its promise in every path:

```ts
function createTimedAnimator(): Animator<MyState, MyAction> {
  let generation = 0;
  let activeCancel: (() => void) | null = null;

  return {
    play(transition) {
      const myGeneration = ++generation;

      return new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (activeCancel === cancel) activeCancel = null;
          resolve();
        };
        const cancel = () => {
          // Clear timers, kill timelines, remove listeners here.
          finish();
        };
        activeCancel = cancel;

        void (async () => {
          try {
            await something(transition);
            if (myGeneration !== generation) return;
            // Build and play your animation; call finish() on completion.
          } catch (error) {
            // Log or ignore errors; cancellation is not an error.
          } finally {
            finish();
          }
        })();
      });
    },
    cancel() {
      generation++;
      activeCancel?.();
      activeCancel = null;
    },
  };
}
```

After every `await`, verify our generation or cancel flag before touching display objects. The runtime also ignores stale cleanup and hooks through its own generation check, but the animator must stop animating stale work.

### Wrapping the default animator

To add async pre/post work around default delta animation, create a default animator inside the factory and wrap `play` and `cancel`:

```ts
const delayedResetAnimator: AnimatorFactory<MyState, MyAction> = (ctx) => {
  const base = createDefaultAnimator<MyState, MyAction>();
  const inner = base(ctx);
  let pendingCancel: (() => void) | null = null;

  return {
    play(transition) {
      if (transition.kind !== "reset") return inner.play(transition);

      return new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (pendingCancel === cancel) pendingCancel = null;
          resolve();
        };
        const cancel = () => {
          clearTimeout(timer);
          inner.cancel?.();
          finish();
        };
        const timer = setTimeout(() => {
          void inner.play(transition).then(finish, finish);
        }, 80);
        pendingCancel = cancel;
      });
    },
    cancel() {
      pendingCancel?.();
      inner.cancel?.();
    },
  };
};
```

The wrapper resolves once, cancels both its timer and the base timeline, and delegates non-reset transitions directly.

### Custom animator contract

- `play(transition)` must resolve when the animation finishes or is cancelled. An unresolved promise locks game actions indefinitely.
- `cancel()` must stop in-flight work and settle the pending `play` promise.
- Use `ctx.entity(id)` for live handles (including pending removals), `ctx.texture(ref)` for texture lookup, and `transition.before` and `transition.after` for snapshots. New entity visuals exist before `play`; removed hosts stay until cleanup.
- An exception thrown or rejected from `play` is caught by the runtime, logged as `rigidity: animator failed`, and cleanup still runs when the transition is current. Do not use exceptions as normal cancellation.
- `ctx.shared` is the same per-runtime scratch map available to visuals and layers. Use it to find layer containers for board-wide effects.
- Importing `@atzlt/rigidity/pixi` registers GSAP's Pixi plugin, so `pixi: { ... }` tween properties work out of the box.

## Testing animation

GSAP timelines need jsdom or a browser. Useful runtime test patterns:

- After `dispatch`, `inputEnabled` remains false until `play` and hooks settle; wait for idle with a timeout before asserting final positions and alpha.
- While a gated animator is paused, assert reconcile state: surviving hosts stay at their before pixel position; new hosts sit at their after cell; removed hosts still exist.
- Assert final positions by `cellRect(projection, x, y)` rather than hard-coded cell arithmetic.
- Test cancellation by starting a gated animation, dispatching undo or reset, releasing or cancelling, and asserting the superseded transition does not clean up or call hooks.
- Assert rejected actions never call the animator.

## Things to watch for

- **Awaiting inside a registered motion.** Motions are synchronous; use a custom animator for async work.
- **Replacing a built-in motion by accident.** Registering `"transition"`, `"spawn"`, or `"despawn"` replaces its built-in behavior.
- **Forgetting to settle on cancel.** Unresolved old promises and stuck actions follow.
- **Animating destroyed hosts.** Removed visuals exist during animation but are destroyed during cleanup; await or resolve before touching them afterward.
- **Ignoring the projection.** Use `cellRect(api.projection, x, y)`, not fixed cell arithmetic, so custom motions follow resize and projection changes.
- **Adding duplicate property tweens.** We can conflict with automatic binding tweening or explicit `transition.to`; choose one path per property.
