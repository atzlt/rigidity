# 10. Custom animation

The default animator handles the common cases: movement, fades, and numeric property changes. Games usually want something more specific on top of that: a squash when a box is pushed, a flash when a switch toggles, a camera nudge, or a special sequence for undoing a move. This chapter covers the two extension levels — composing delta handlers onto the default animator, and replacing the animator entirely — and the cancellation rules that keep them safe.

## Choosing an extension level

| Need                                                                          | Use                                                 |
| ----------------------------------------------------------------------------- | --------------------------------------------------- |
| A custom effect tag emitted by rules (`bump`, `flash`, `shake`)               | Delta handler on `createDefaultAnimator`            |
| Override how an existing delta type looks, while keeping other defaults       | Delta handler keyed by that type                    |
| Add pauses, sequences, or reusable timeline snippets alongside default tweens | Delta handler using the shared timeline             |
| Async work (await timers, assets, external player) or no GSAP                 | Custom `AnimatorFactory`                            |
| A transition-wide effect that isn't tied to an entity delta                   | Custom animator or delta handler for a global delta |
| Branching animation on `kind === "undo"                                       | "reset"`                                            | Handler checking `api.transition.kind`, or custom animator |

Start with a handler. Replacing the animator means reimplementing movement, fades, and binding tweening (or wrapping `createDefaultAnimator` manually) plus cancellation.

## Delta handlers on the default animator

`createDefaultAnimator(ctx, { deltas })` accepts a map keyed by delta type. A handler has this shape:

```ts
type AnimatorDeltaHandler<S> = (delta: Delta, api: AnimatorDeltaContext<S>) => void;

interface AnimatorDeltaContext<S> {
  readonly timeline: gsap.core.Timeline; // shared, paused while building
  readonly transition: Transition<S>;
  view(id: number): EntityView<S> | undefined;
  beforeEntity(id: number): Entity | undefined;
  afterEntity(id: number): Entity | undefined;
}
```

The map is consulted for each delta **before** the built-in handling:

```ts
const animator = createDefaultAnimator(ctx, {
  deltas: {
    bump(delta, { timeline, view }) {
      if (typeof delta.id !== "number") return;
      const target = view(delta.id);
      if (!target) return;
      timeline.to(
        target.container,
        { pixi: { scale: 1.12 }, duration: 0.08, yoyo: true, repeat: 1, ease: "power1.out" },
        0,
      );
    },
  },
});
```

What to know when writing handlers:

- **Built-in handling is skipped when a handler exists for that type.** If you register a handler for `"transition"`, the default animator will call your handler instead of its built-in pos/property tween loop. It will still run the automatic changed-binding pass for that delta's entity id after your handler returns. This lets you fully customize a conventional delta's look; if you want default movement _and_ something else, either use a distinct custom delta type for the extra effect or reimplement the movement in your handler.
- **Handlers run synchronously while the timeline is paused.** They receive the timeline and add tweens with `timeline.to/from/set/...`. They must return `void`; do not play, kill, or await inside them. The default animator plays the timeline after iterating all deltas (if it has duration).
- **Position parameters matter.** A handler call with no position appends after the current end of the timeline. The example passes `0` to start the bump at the beginning alongside movement. Use `"<"` to align with the previous tween's start, `">"` to append after it, numbers for absolute times, or relative strings for offsets. Think of all handlers and default tweens as sharing one GSAP timeline.
- **Use explicit `duration` and `ease`.** Custom tweens do not inherit `theme.timing.move` automatically. Read values from `api`/the animator context theme when you want consistent timing; closure over `ctx.theme.timing` if you create the animator factory.
- **The handler namespace is keyed by delta type only, one handler per type.** You can't register two handlers for the same type separately; branch inside your single handler on payload fields.
- **`view(id)` returns live entity views** including views pending removal (removed entities stay until finalize). `beforeEntity(id)`/`afterEntity(id)` give snapshots for state-dependent effects. Return `undefined` defensively when narrowing payload.
- **Automatic binding tweening still happens after your handler** for any numeric `id` and changed view tween bindings. If you manually tween a property that also has an automatic binding, you can create two concurrent tweens on the same target; disable one side (for example don't bind that property, or don't add a manual tween). The default animator's dedupe only covers its own binding pass.
- **Deltas without a numeric `id`** can still be handled; `view(id)` won't work unless you look up what you need via closure/context (custom animator context has `views` map so a handler can accept a global delta and iterate `Object.values(ctx.views)` if desired).

### Handler patterns

A few practical examples:

**Sequence instead of overlap:**

```ts
deltas: {
  "double-bump"(delta, { timeline, view }) {
    if (typeof delta.id !== "number") return;
    const target = view(delta.id);
    if (!target) return;
    timeline.to(target.container, { pixi: { scale: 1.15 }, duration: 0.06, yoyo: true, repeat: 1 });
    timeline.to(target.container, { pixi: { scale: 1.08 }, duration: 0.06, yoyo: true, repeat: 1 });
  },
}
```

With no position given, the second tween starts after the first finishes. The whole sequence is built on the shared timeline and cancelled with it.

**A pause/separator between groups of movement:** add an empty tween:

```ts
timeline.to({}, { duration: 0.1 });
```

or place later tweens using a relative position like `"-=0.05"` to overlap.

**A transition-wide flash using a layer in `ctx.context.shared`:** a handler can fetch a display object registered by a layer (see [chapter 8](./08-overlays-and-layers.md)) and add a tween on its container, just like an entity view container.

**Undo-specific effects:** check `api.transition.kind`:

```ts
bump(delta, { transition, timeline, view }) {
  if (transition.kind === "undo") return; // don't replay bumps on undo
  // ...
}
```

Remember undo/reset transitions come from diff deltas; custom delta types generally are not present on them (unless a custom animator or code adds them), so checking `kind` is most useful when you override a conventional type or add effects for all transitions.

**Using the theme:**

```ts
const makeAnimator: AnimatorFactory<MyState> = (ctx) =>
  createDefaultAnimator(ctx, {
    deltas: {
      flash(delta, { timeline, view }) {
        // ...
        timeline.to(
          target.container,
          { alpha: 0.2, duration: ctx.theme.timing.move / 2, yoyo: true, repeat: 1 },
          "<",
        );
      },
    },
  });
```

## Replacing the animator

Set `Presentation.animator` to an `AnimatorFactory<S>`:

```ts
type AnimatorFactory<S> = (ctx: AnimatorContext<S>) => Animator<S>;

interface Animator<S> {
  play(transition: Transition<S>): Promise<void>;
  cancel?(): void;
}
```

`AnimatorContext` gives the custom animator:

- `theme`: resolved theme (including timing);
- `cellSize`: board-local cell size;
- `context`: the `ViewContext<S>` (theme, shared map, board, cell helpers, texture);
- `session`: the live session;
- `views`: a read-only map of live entity views by id (including views pending removal);
- `positionOf(entity)`: a fresh `Point` for an entity's board-local top-left;
- `snap(state)`: immediately place all surviving views and apply after-state props (the same snap finalize uses).

A no-op animator is the simplest custom animator. It lets finalize snap every change immediately and needs no cancellation state because `play` resolves synchronously:

```ts
const instantAnimator: AnimatorFactory<MyState> = () => ({
  play: () => Promise.resolve(),
});
```

This is useful for tests, accessibility "reduce motion" modes chosen by the host, or headless snapshot setups. For a custom animator that does real asynchronous work, keep a generation token and an active cancellation function so `cancel()` can stop everything it started:

```ts
function createTimedAnimator(): Animator<MyState> {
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
          await something(transition);
          if (myGeneration !== generation) return finish();
          // Build and play your animation; call finish() on completion or error.
          finish();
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

`something(transition)` is any async work you want, such as a host animation or a delay. After every `await`, compare `myGeneration` with `generation` (or a local cancel flag) before touching display objects. The `cancel` function is what the runtime calls when undo/reset supersedes this transition, when quit begins, or when the runtime tears down.

The easiest way to keep the default movement/fade/binding behavior while adding custom visual effects is still a delta handler on `createDefaultAnimator`; the shared timeline inherits the default animator's cancellation and promise handling. Replace the animator when you actually need control over scheduling, asynchronous pre/post work, or a non-GSAP animation system.

The essential contract:

- **`play(transition)` returns a Promise that resolves when the animation finishes or is cancelled.** If it never resolves, game actions stay locked indefinitely. Resolve in all paths, including early-return/cancel/error conditions.
- **`cancel()` must settle any pending `play` promise** and stop in-flight work (kill timelines, clear timers, abort listeners). The runtime invokes it when undo/reset supersedes a busy transition, when quit/unmount begins, and on teardown. If you replace the animator, implementing `cancel` is not optional in practice.
- **Ignore stale async continuations.** After every `await`, check that the generation/your own cancellation flag still matches before touching display objects or calling GSAP. The runtime also ignores finalize/hooks from superseded transitions via its own generation, but your animator should not keep animating stale work after cancel.
- **Call `snap(state)` only when you want to jump the board immediately.** Normal animation relies on runtime finalize snapping after `play` resolves. Calling `snap(transition.after)` early would place things at their target immediately; useful for custom effects that need a settled board before animating from it, but understand it bypasses the usual timeline handoff.
- **Errors are caught by the runtime and logged as `rigidity: animator failed`; finalize still runs.** Don't use exceptions for normal cancellation; call `finish()`/resolve instead. If an exception is thrown from `play` before it returns a promise or inside async, `runTransition` catches it and continues.
- **`before`/`after` snapshots are available** as `transition.before`/`transition.after`, and live views via `ctx.views`. Pending-removal views are present until finalize destroys them. Views for newly added entities are created during reconcile before `play` is called.
- **Importing `rigidity/pixi` registers GSAP's PixiPlugin.** You can use `pixi: { ... }` properties in GSAP tweens without registration. `ctx.context` gives you texture/theme helpers if you create display objects dynamically.

### Example: a delayed reset transition using the default animator

The following wrapper adds a short pause before a reset begins, then delegates the actual diff-delta animation to the default animator. The pending timer and the base animation both have to be cancellable:

```ts
function createDelayedResetAnimator(ctx: AnimatorContext<MyState>): Animator<MyState> {
  const base = createDefaultAnimator(ctx);
  let pendingCancel: (() => void) | null = null;

  return {
    play(transition) {
      if (transition.kind !== "reset") return base.play(transition);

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
          base.cancel?.();
          finish();
        };
        const timer = setTimeout(() => {
          void base.play(transition).then(finish, finish);
        }, 80);
        pendingCancel = cancel;
      });
    },
    cancel() {
      pendingCancel?.();
    },
  };
}
```

Walking through the paths:

- `cancel()` before the timer fires clears the timer, calls `base.cancel()` defensively (it has nothing active yet), and resolves the promise.
- `cancel()` after the timer fires calls `base.cancel()`, which resolves the base promise; both the cancel path and the `.then` callback call `finish()`, which guards against double resolution and clears the pending cancel.
- Normal completion clears `pendingCancel`, so a later `cancel()` does nothing.
- Non-reset transitions bypass the wrapper's timer state and go straight to `base.play(transition)`.

This pattern still requires care with shared state (`pendingCancel` assumes one active custom transition at a time, which the runtime enforces by cancelling before starting a new transition). For effects expressible purely as timeline tweens, delta handlers avoid this bookkeeping entirely.

## Custom animator patterns

- **Fully custom board effects:** animate layers/containers stored in `ctx.context.shared` or discovered from `ctx.views`; call `ctx.snap` if needed.
- **Non-visual timing:** wait for a sound or host animation before resolving a transition (although audio is host-owned, a host might coordinate it through hooks instead). Remember actions stay locked while `play` is pending; keep external waits short or cancellable.
- **No animation at all:** an animator whose `play` returns `Promise.resolve()` lets finalize snap every change immediately. Useful for tests, accessibility reduce-motion modes supplied by host configuration, or instantiating the runtime in a snapshot test.
- **Reduced motion:** choose `presentation.animator` based on a host media query; a no-op animator is a clean way to disable motion while keeping hooks/state intact.

## Testing custom animation

GSAP timelines need a browser-like environment (jsdom or a real browser). Runtime tests typically wait for `runtime.inputEnabled` to become true again after dispatching. When writing your own tests:

- after `dispatch`, `runtime.inputEnabled` stays false until `play` and hooks resolve; use a small polling helper with a timeout to wait for idle;
- assert initial view state while an animation is paused (for example after a handler adds a tween, the target's start value should reflect before-state), then assert final state after idle;
- test `cancel()` by dispatching undo during a long custom animation and confirming the old transition's hooks/finalize do not run and the new after-state is correct;
- test that a rejected action does not call the animator at all.

## Common pitfalls

- **Awaiting inside a delta handler.** Handlers are synchronous; the default animator doesn't await returned promises. Use a custom animator for async flows.
- **Registering a handler for a built-in delta and forgetting you replaced its built-in behavior.** For `transition`, that means no movement tween unless your handler adds it. For `spawn`/`despawn`, no alpha fade unless you add it.
- **Adding a manual tween and a binding for the same property.** Two tweens fight; pick one path. If you use a handler for a property, remove or don't bind that property for automatic tweening.
- **Forgetting to settle the promise on cancel.** Actions stay locked and the superseding transition's lifetime gets messy. Always resolve once on both completion and cancellation.
- **Animating views pending removal after finalize.** `view(id)` exists during the animation but the container is destroyed at finalize; if your async animation outlives `play`/finalize it will touch destroyed objects. Resolve before runtime finalize or guard with `container.destroyed`.
- **Not resetting transforms in view `update`.** Any scale/position/rotation/tint your custom tween changes should be reproducible by `update` from after-state; otherwise finalize won't restore it.

## Summary

- Delta handlers (`createDefaultAnimator(ctx, { deltas })`) compose custom tweens onto the default timeline, skip built-in handling for their delta type, and still receive the automatic binding pass.
- Handlers are synchronous timeline builders; use GSAP position parameters and the handler context (`timeline`, `transition`, `view`, before/after entities).
- Custom animators implement `play(transition): Promise<void>` and `cancel?()` and receive layout, theme, session, live views, position lookup, and `snap`.
- Cancellation and early generation checks are mandatory for custom async animation; always resolve pending promises.
- Runtime catches animator errors, logs them, and still finalizes against the after-state.

Next, [chapter 11](./11-runtime-and-input.md) moves up one level to the runtime that hosts the board and handles input and resizing.
