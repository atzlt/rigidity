# 9. The default animator

The default animator turns a transition's ordered deltas into one GSAP timeline. It handles movement in screen pixels, numeric property tweens, spawn/despawn fades, and automatic changed-binding animations. It is also a registry of motions keyed by delta type, so games can add or override behavior without rebuilding the animator.

## The animator contract

```ts
interface Animator<S extends GameState, A> {
  play(transition: Transition<S, A>): Promise<void>;
  cancel?(): void;
}

type AnimatorFactory<S extends GameState, A> = (ctx: AnimatorContext<S, A>) => Animator<S, A>;
```

When the runtime builds the scene, it calls `presentation.animator` or uses `createDefaultAnimator<S, A>()`. The factory receives:

```ts
interface AnimatorContext<S extends GameState, A> {
  readonly projection: Projection;
  readonly shared: Map<unknown, unknown>;
  entity(id: number): EntityHandle<S, A> | undefined;
}
```

`entity(id)` returns the live handle `{ id, host, visual }`, including visuals pending removal. `host` is the runtime-owned container positioned in screen pixels; `visual` is the game's `EntityVisual`.

`play(transition)` builds a fresh paused timeline and resolves on completion or cancellation. `cancel()` kills the active timeline and resolves the pending `play` promise.

## Creating and extending the default animator

`createDefaultAnimator` returns a callable animator factory with a `register` method:

```ts
const animator = createDefaultAnimator<MyState, MyAction>({
  timing: { move: 0.12, spawn: 0.18, remove: 0.12, ease: "power1.out" },
});

animator.register("bump", (delta, api) => {
  // add tweens to api.timeline
});

const presentation: Presentation<MyState, MyAction> = { animator };
```

Options:

- `timing`: partial override of `move`, `spawn`, `remove`, and `ease`; all values are in seconds except the GSAP ease name.
- `motions`: optional initial map of delta type to motion; registered entries override built-ins.
- `register(type, motion)`: adds a new delta type or replaces a built-in motion for that type, returning the same factory.

A motion has this shape:

```ts
type Motion<S, A> = (delta: Delta, ctx: MotionContext<S, A>) => void;

interface MotionContext<S, A> {
  readonly timeline: gsap.core.Timeline;
  readonly transition: Transition<S, A>;
  readonly projection: Projection;
  readonly timing: AnimatorTiming;
  entity(id: number): EntityHandle<S, A> | undefined;
  beforeEntity(id: number): Entity | undefined;
  afterEntity(id: number): Entity | undefined;
  tweenProperty(
    id: number,
    property: string,
    binding: VisualPropertyBinding,
    from: number,
    to: number,
  ): void;
}
```

## What `play` does

```text
create a paused GSAP timeline with onComplete = finish
map before/after entities by `id`
create a MotionContext and one tweened-set
for each delta in transition.deltas:
  motion = motions.get(delta.type)
  if motion exists: call motion(delta, motionContext)
  run automatic changed-binding pass for delta.id (first wins)
if timeline.duration() === 0:
  kill timeline; resolve immediately
else:
  play timeline; resolve onComplete
```

Built-in motions are exported as `transitionMotion`, `spawnMotion`, and `despawnMotion`. The automatic changed-binding pass runs after every delta with a numeric `id`, including unknown or custom deltas.

## Built-in motions

### `transition`

`transitionMotion` handles `{ type: "transition", id, to }`:

- If `to.pos` is a point-like object, it moves `handle.host` to `cellRect(projection, to.pos.x, to.pos.y)`'s top-left pixel position using `timing.move` and `timing.ease`.
- Any other numeric `to` key is looked up in `handle.visual.tween`. If a binding exists, it tweens that binding from the before entity property (or `0` when absent) to the target. `binding.map` applies to both endpoints.
- Movement and property tweens are added at timeline position `"<"`, so built-in tweens start together.

Positions are always computed through the projection. There is no cell-size arithmetic in visuals, layers, or animators.

### `spawn` and `despawn`

- `spawn`: sets `handle.host.alpha = 0` and tweens it to `1` at timeline position `0` using `timing.spawn` and `timing.ease`.
- `despawn`: tweens `handle.host.alpha` to `0` at timeline position `0` using `timing.remove` and `"power1.in"`.

These fade the **runtime host**, not the visual's own alpha. A visual can manage its own alpha/scale without interference. Spawn fades end at host alpha `1`; removed hosts are destroyed during cleanup after the timeline settles.

### Unknown deltas

A delta type with no registered motion contributes no custom timeline work. Its automatic binding pass still runs if it names an entity’s `id`. That allows a custom delta to animate changed `tween` properties without a registration.

## Automatic tween bindings

For each delta with a numeric `id`:

1. Find `handle = ctx.entity(id)` and `before`/`after` entity snapshots.
2. For each `[property, binding]` in `handle.visual.tween`, check that both before and after values are numbers and differ.
3. Tween the binding target's numeric property from `binding.map(before)` to `binding.map(after)`, using `timing.move` and `timing.ease`.
4. Claim `${id}:${property}` in the per-transition set; the first tween for that property wins.

Details:

- Before and after snapshots must both exist. New entities (`spawn`) and removed entities (`despawn`) have no matching pair, so automatic binding tweening does not run for them.
- Only numeric values participate. Derive a numeric state property if you want a tween.
- `Object.is(before, after)` skips unchanged values.
- The mapped start value is written before adding the tween, so paused timeline construction leaves the target at its before visual state.
- Explicit `transition.to` keys claim their property before the automatic pass. A property declared both as `to.glow` and as a binding is tweened once, using the explicit value.

A visual must initialize its bound visual property in the factory from the initial entity/state so mount shows the right value; after that, the animator owns the property through its tween binding. There is no `preserveAlpha` flag: bindings target whatever display object the visual owns (for example `visual.root`), while runtime host fades are separate.

## Timeline positions and timing

Built-in movement/property tweens use `"<"`; spawn/despawn fades use `0`. Custom motions receive the paused timeline and can add tweens with any GSAP position parameter: numeric absolute times, `"<"`, `">"`, or relative offsets like `"-=0.05"`.

All deltas are processed in order. A motion runs before the automatic binding pass for its delta. After all deltas are processed, a zero-duration timeline resolves immediately; otherwise the timeline plays and resolves on completion.

Timing comes from animator options, never from a presentation theme:

| Timing   | Default        | Used by                                                  |
| -------- | -------------- | -------------------------------------------------------- |
| `move`   | `0.1`          | Position and bound-property tweens.                      |
| `spawn`  | `0.18`         | Spawn fade-in.                                           |
| `remove` | `0.12`         | Despawn fade-out.                                        |
| `ease`   | `"power1.out"` | Movement, bindings, and spawn; removal uses `power1.in`. |

## Cancellation and failure behavior

- `cancel()` kills the active GSAP timeline and resolves the pending `play` promise.
- The runtime calls `cancel()` when undo/reset supersedes a busy transition, when quit/unmount begins, and on teardown.
- The runtime generation check decides whether a superseded transition may finalize or run hooks. Animator cancellation just ensures the awaited promise wakes up.
- If `animator.play` rejects, the runtime catches it, logs `rigidity: animator failed`, and continues cleanup when the generation matches. Non-GSAP work started in a custom motion is not cancellable by the default animator; use a custom animator for that.
- When a timeline has zero duration, the default animator advances it to its end before completing so target values (for example zero-duration moves or tint changes) are applied.

## Cleanup and end-state ownership

Cleanup after animation does not call `visual.update` and does not snap surviving hosts. It:

1. destroys removed hosts/visuals;
2. re-sorts entity hosts;
3. updates custom layers with `(after, undefined)`.

The animator owns visual end state. Built-in tweens end at their declared targets; a custom motion that changes a visual-owned property or host must leave that property where the next turn expects it. If a visual needs a complete appearance replacement that cannot be expressed as a tween, call its optional `visual.update(...)` from that custom motion.

## When the default animator is enough

Use it with data and registered motions for:

- icons/sprites moving between cells: `transition` delta `{ pos }`;
- state-driven numeric visuals: `tween` bindings plus any delta naming the entity;
- entity creation/removal: `spawn` / `despawn` deltas;
- special entity effects: custom delta plus `animator.register`;
- board-wide timed effects: custom delta (optionally no entity `id`) plus a registered motion.

Replace with a custom animator when you need non-GSAP async work, full scheduling control, or different cancellation/promise semantics. See [chapter 10](./10-custom-animation.md).

## Common pitfalls

- **Expecting a property to change without a delta, binding, or motion.** The runtime never calls `visual.update` after mount, so only declared tween bindings and registered motions change visuals during turns.
- **Replacing a built-in motion without preserving its work.** Registering `"transition"`, `"spawn"`, or `"despawn"` replaces that motion for the default animator.
- **Adding a manual tween and an automatic binding for the same property.** Exclude one side or expect two concurrent tweens.
- **Relying on unresolved play promises.** The default animator resolves on completion and cancellation; custom movers must do the same.
- **Leaving a visual changed after a motion.** The runtime does not run a final `update` pass; a custom motion must restore transient transforms or end at the desired value.

## Summary

- `createDefaultAnimator` returns a callable factory with timing options and a motion registry.
- Built-in motions move hosts through the projection, tween declared bindings, and fade hosts for spawn/despawn.
- `animator.register(type, motion)` adds or replaces motion behavior; motions share the default timeline and cancellation.
- Mount calls `layout`; movements, fades, tint changes, and other turn visuals are owned by the animator through deltas, tween bindings, and registered motions.

Next, [chapter 10](./10-custom-animation.md) covers registered motions and custom animators in depth.
