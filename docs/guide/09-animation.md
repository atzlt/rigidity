# 9. The default animator

The default animator (`createDefaultAnimator`) turns a transition's ordered deltas into a single GSAP timeline. It is the engine behind built-in movement, spawn/despawn fades, and automatic tween-bound property changes. This chapter explains precisely how it works so you can predict its behavior, shape it with data, and know when to replace or extend it.

The next chapter covers custom handlers and custom animators in depth; here we focus on the built-in behavior and the timeline model.

## The overall shape

When `runtime` needs an animator, it calls the presentation's `animator` factory or uses `createDefaultAnimator`. The factory receives an `AnimatorContext`. `createDefaultAnimator(ctx, options?)` returns an object with two methods:

- `play(transition): Promise<void>` — builds and plays a timeline, resolving when it completes or is cancelled.
- `cancel()` — kills an active timeline and resolves a pending `play` promise early.

Internally, `play` does roughly this:

```text
return new Promise(resolve => {
  create a paused GSAP timeline with onComplete = finish
  map before/after entities by id
  build an API { timeline, transition, view(id), beforeEntity(id), afterEntity(id) }
  tweened = new Set()

  for each delta in transition.deltas:
    if custom handler exists for delta.type:
      call handler(delta, api)
      tween changed view bindings for delta.id (first wins)
      continue
    if delta is a transition delta:
      move / tween to keys via view bindings
      tween changed view bindings for delta.id
      continue
    if delta.type === "spawn": fade alpha 0→1; tween changed bindings; continue
    if delta.type === "despawn": fade alpha →0; tween changed bindings; continue
    otherwise: tween changed bindings for delta.id

  if timeline.duration() === 0:
    kill timeline; resolve immediately
  else:
    play timeline; onComplete resolves
})
```

`cancel()` kills the active timeline (which prevents its `onComplete`) and invokes the stored resolve callback, so the runtime's `await animator.play(...)` unblocks. Because a new transition may start before the old one fully unwinds, the runtime's generation check is still the authority on whether old finalize/hooks should run; the default animator's cancellation just makes sure awaiting code wakes up.

The active timeline is per-`play` call; there is only one transition animation at a time in a runtime (unless a custom animator manages more). `createDefaultAnimator` does not hold a persistent GSAP timeline across transitions; it builds a fresh one each time and returns a new promise.

## Built-in delta handling

The default animator recognizes a handful of conventional types. Anything else is ignored except for the automatic binding pass.

### `transition` deltas

For `{ type: "transition", id, to }`:

- The animator looks up the live view by `id`. If there is none (for example an entity removed in this transition), nothing is done.
- It iterates entries of `to`:
  - If the key is `"pos"` and the value is an object with numeric `x` and `y`, it tween-moves `view.container` to `(x * cellSize, y * cellSize)` using a GSAP tween with `duration: timing.move`, `ease: timing.ease`. This is skipped when `view.managed === false`.
  - Otherwise, if the key has a `tween` binding on the view and the value is a number, it tweens that binding from the entity's before property (or `0` if the before entity lacks a numeric value for it) to the given target, applying `binding.map` to both endpoints if present.
- Then the automatic changed-binding pass runs for `id`.

Movement tweens are added with timeline position `"<"` — start of the previous animation (or timeline start if it is the first). In practice all built-in movement/property tweens begin together at the start of the timeline, so multiple entity moves in one transition animate concurrently.

Important nuance: if a `transition` delta has a `to` key that also has a changed view binding (for example `to: { pos, glow: 1 }` and `glow` binding), the explicit `to.glow` tween claims the `(id, glow)` slot first; the automatic binding pass then sees that property already tweened and skips it. The explicit `to` value wins for that property.

### `spawn` and `despawn` deltas

For `{ type: "spawn", id }`:

- If the view exists, set `view.container.alpha = 0` immediately and add a tween to `alpha: 1` at timeline position `0` with `duration: timing.spawn`, `ease: timing.ease`.
- Run the automatic binding pass for `id`.

For `{ type: "despawn", id }`:

- If the view exists, add a tween to `alpha: 0` at timeline position `0` with `duration: timing.remove`, `ease: "power1.in"` (the default animator uses a dedicated fading ease for removals rather than `timing.ease`).
- Run the automatic binding pass for `id`.

A view with `preserveAlpha: true` still has its container alpha written by these fades; `preserveAlpha` only affects mount/snap reset behavior. Finalize destroys removed views after the fade; surviving views are snapped through `update` to restore alpha.

### Unknown deltas

An unhandled tag does not get built-in tweening. The automatic changed-binding pass still runs if the delta has a numeric `id`, which means a custom effect delta can animate changed view bindings without any handler or explicit `transition.to`. This is covered more in [chapter 5](./05-deltas.md#automatic-binding-tweening-any-delta-with-an-id).

## Automatic view-binding tweening

This is the mechanism that lets declarative views respond to any state change that has a delta naming the entity:

```text
for each delta with a numeric id:
  view = views.get(id)
  if view has tween bindings:
    before = beforeEntity(id), after = afterEntity(id)
    if both exist:
      for each [property, binding] in view.tween:
        if both before[property] and after[property] are numbers and differ:
          tween target[property] from binding.map(before) to binding.map(after)
          key = `${id}:${property}`
          if key already tweened: skip
          mark key tweened; add tween
```

Details to hold onto:

- Both entity snapshots must exist. A spawn delta for an entity newly added in `after` has no `before` entity, so the automatic pass cannot compare before/after numeric properties and does nothing. A despawn delta for a removed entity has no `after` entity, so it likewise skips. (Explicit `transition.to` keys still work if the view exists, but removed/new views usually use fades.)
- Only properties whose before and after values are both `typeof === "number"` participate. Booleans, strings, points, and `undefined` are skipped; derive a numeric property if you want it tweened.
- `Object.is(before, after)` skips identical values. For changed values, `map` applies to both endpoints if given.
- The tween duration/ease uses `timing.move` / `timing.ease`, not `spawn`/`remove`.
- The target's property is set to the mapped start value before adding the tween, so the property is in its before visual state while the paused timeline is built/played until the tween advances. This also ensures if another later tween is skipped the current value is correct.
- Each `(entity id, state property)` can be tweened only once per transition, regardless of how many deltas name the entity. The first delta that hits the property (either via explicit `to` on a `transition` delta or via the automatic changed-binding pass) claims it. This avoids duplicate simultaneous tweens from multi-delta actions.

Because this pass happens after custom handlers too (see chapter 10), an action with a custom delta can still animate properties changed in state; you don't need to add `transition.to` entries for every property change. Conversely, if the rules mutated an entity property but did not emit any delta naming that entity, the automatic pass will not run and the change either snaps at finalize or stays as the view's update result.

### Bindings and `preserveAlpha`

If a binding targets `container.alpha` and the view manages alpha from state, set `preserveAlpha: true` so mount/snap don't reset alpha independently of `view.update`. The flow is:

1. Reconcile: `view.update(after)` sets alpha to after-state visual.
2. Animator builds tween from before visual to after visual; it writes start value, hiding the after value until the tween progresses.
3. On completion/interrupt, finalize calls `view.update(after)`, which sets alpha to the canonical after value.

If you forget `preserveAlpha`, the runtime resets container alpha to 1 on mount/snap; this may make your state-derived alpha flicker or be overwritten before update, though update usually sets it again. The safest rule: any view that writes `container.alpha` itself sets `preserveAlpha: true`.

## Timeline positions and timing

The default animator uses GSAP timeline position parameters internally:

- In `tweenProperty` and `tweenEntityPosition`, tweens are added at `"<"` (the start of the previous animation, effectively the beginning of the timeline for built-ins added in sequence).
- `spawn`/`despawn` fades are added at position `0`.
- Custom handlers get the paused `timeline` and can add tweens at numeric times, `"<"`, `">"`, relative offsets like `"-=0.05"`, or with labels/vars.

The timeline is built synchronously while looping deltas; custom handlers run before built-in handlers for their delta type. After all deltas are processed, if `timeline.duration() === 0` the animator kills the timeline and resolves immediately without playing. Otherwise it plays from the start and resolves on GSAP's `onComplete`.

Timing values come from the resolved theme:

| Timing   | Used by default for                                                 |
| -------- | ------------------------------------------------------------------- |
| `move`   | Position and property tweens (`transition` and automatic bindings). |
| `spawn`  | Spawn fade-in.                                                      |
| `remove` | Despawn fade-out (with `power1.in`).                                |
| `ease`   | Position/property and spawn fades.                                  |

There is no separate duration for bump-type custom tweens; handlers choose durations explicitly. All timing values are in seconds and can be overridden in `Presentation.theme.timing`; partial timing merges with defaults.

## Cancellation, zero-duration, and errors

- **Zero-duration/invisible transitions:** If no tween got added (empty deltas, or deltas ignored with no changed bindings, or zero durations that collapse?) `timeline.duration()` is checked; if 0 it resolves immediately. A move with `timing.move = 0` still adds a tween of duration 0, so duration may be 0 and resolve immediately; either way the promise settles.
- **Cancellation:** `cancel()` kills the active timeline and resolves the pending play promise. The runtime calls it when a new undo/reset/quit supersedes a transition or when tearing down. If a custom handler put non-GSAP work in flight outside the timeline, the default animator cannot cancel it; use a custom animator for that.
- **Animator errors:** Exceptions thrown during timeline construction or play propagate out of `play()`'s promise (or from synchronous code inside it). The runtime catches errors from `animator.play` in `runTransition`, logs `rigidity: animator failed`, and still proceeds to finalize when the generation still matches. That keeps the board in a stable after-state even if a custom animator misbehaves, but don't rely on it as control flow; make sure your animator resolves.

## How finalize interacts with animation

Finalize/snap does not use the timeline; it calls each surviving view's `update` and sets container positions/z-indexes from the after state, then updates overlays/layers without a transition. This means:

- A tween does not have to end exactly at the canonical visual if `update` sets it (though end values should match for a clean handoff).
- Any transform/property a custom view or handler changes outside what `update` controls can survive finalize—reset it in `update` or in your handler before completion.
- Default movement/property tweens target container position and the bound target property; finalize repositions and re-binds by state, so they hand off cleanly.
- Spawn/despawn alpha writes hand off to `update` (survivors) or container destruction (removed).

The runtime awaits the animator's promise before finalize, so tweens finish (or are cancelled) before snapping; if GSAP's `onComplete` runs on a killed timeline due to cancellation, the default animator's `finished` flag prevents double resolution.

## When the default animator is enough

Use the default animator with data first:

- Icons/sprites moving between cells → `transition` delta with `{ pos }`.
- Numeric visual properties driven by state → `tween` bindings and any delta naming the entity.
- Fading entities in/out → `spawn`/`despawn` deltas.
- Special one-off effects targeting an entity → custom delta plus a handler that uses `timeline` (chapter 10).
- Board-wide timed effects → custom delta without entity id plus a handler, or a custom animator.

Only reach for a custom animator when you need:

- non-GSAP async work (timers, asset loads, external sequencing) before/after animation;
- animations that are not tied to transition deltas or no timeline at all;
- per-transition orchestration that cannot be expressed as adding tweens to one timeline;
- full control over cancellation/promise semantics and custom scheduling.

## Common pitfalls

- **Expecting a property to animate without a binding or explicit `to`.** Only tweenable properties named by a `tween` binding animate; everything else snaps at finalize (or via texture/update changes before animation).
- **Forgetting `preserveAlpha` for alpha-managed views.** See above.
- **Adding a duplicate tween manually in a handler when automatics already cover the property.** First-wins dedupe happens per property using the same `tweened` set; handlers that add their own GSAP tween outside `tweenProperty` don't participate in that set, so you can create conflicting concurrent tweens—avoid unless intentional.
- **Relying on the order of built-in tweens when using `<`.** Built-ins added with `"<"` all cluster at the start; if you need precise sequencing use explicit positions or a custom animator.
- **Mutating views from outside `update` without restoring.** Remember finalize calls `update`; if your view's `update` ignores a property you animated, it won't snap back.
- **Leaking an unresolved play promise.** The default animator always resolves on completion or cancel; in a custom animator you must do the same (chapter 10).

## Summary

- `createDefaultAnimator` builds a fresh paused GSAP timeline from ordered deltas on each `play`.
- Built-ins handle `transition` positions/keys, `spawn`/`despawn` alpha fades, and automatic changed-binding tweening for any delta with an entity id.
- View `tween` bindings map numeric entity properties to numeric visual properties with optional `map`.
- Finalize snaps everything via view `update`; bindings need matching update logic, and alpha owners need `preserveAlpha`.
- Custom delta handlers add to the same timeline; custom animators replace `play`/`cancel` outright.

Next, [chapter 10](./10-custom-animation.md) shows how to write delta handlers and custom animators that compose with or replace this machinery.
