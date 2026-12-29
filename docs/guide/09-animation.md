# 9. The default animator

A transition describes a state change and its deltas. The default animator turns those deltas into one GSAP timeline. It moves entity hosts, animates numeric visual properties, and fades hosts when entities appear or disappear. Register a motion to handle a game-specific delta or replace one of the built-in behaviors.

## Animator responsibilities and contract

```ts
interface Animator<S extends GameState, A> {
  play(transition: Transition<S, A>): Promise<void>;
  cancel?(): void;
}

type AnimatorFactory<S extends GameState, A> = (ctx: AnimatorContext<S, A>) => Animator<S, A>;
```

An animator plays one transition and leaves surviving visuals and hosts ready for the next turn. The runtime creates and removes hosts, but it does not reset surviving visuals to match the after-state when animation ends. Each motion must finish at its intended value and restore temporary transforms before `play()` resolves.

The animator's other obligations are:

- `play(transition)` must resolve when animation finishes or is cancelled. Before it resolves, surviving hosts and visuals must have the values the next turn expects. The runtime waits for `play` before running hooks and keeps actions locked while it is pending.
- `cancel()` must stop in-flight work and resolve the pending `play` promise. The runtime calls it when a superseding undo or reset starts, when `quit()` or `unmount()` begins, when `setViewport()` interrupts an active animation, and on teardown.
- Errors thrown or rejected from `play` are caught by the runtime, logged as `rigidity: animator failed`, and cleanup still runs when the transition is current. Do not use exceptions as normal cancellation.

When the runtime builds the scene, it calls `presentation.animator` or uses `createDefaultAnimator<S, A>()`. The factory runs once per mounted runtime and receives:

```ts
interface AnimatorContext<S extends GameState, A> {
  readonly projection: Projection;
  readonly shared: Map<unknown, unknown>;
  entity(id: number): EntityHandle<S, A> | undefined;
  texture(ref: TextureRef): Texture;
}
```

`entity(id)` returns the handle `{ id, host, visual }` for a mounted entity. A removed entity stays available until its animation ends. `host` is the container the runtime positions; `visual` is the entity's [`EntityVisual`](/reference/pixi/visual/EntityVisual). The context also provides the current projection, a per-runtime shared-object map, and a texture resolver.

## Creating and extending the default animator

`createDefaultAnimator` returns an animator factory with a `register` method. A factory creates an animator for each runtime mount:

```ts
const animator = createDefaultAnimator<MyState, MyAction>({
  timing: { move: 0.12, spawn: 0.18, remove: 0.12, ease: "power1.out" },
});

animator.register("bump", (delta, api) => {
  // add tweens to api.timeline
});

const presentation: Presentation<MyState, MyAction> = { animator };
```

The `timing` option sets built-in animation durations in seconds and a GSAP easing name. `motions` provides the initial delta-to-motion table. `register(type, motion)` adds a handler or replaces the handler for that delta type; it returns the factory so calls can be chained.

Options:

- `timing`: partial override of `move`, `spawn`, `remove`, and `ease`; durations are in seconds, while `ease` is a GSAP ease name.
- `motions`: optional initial map of delta type to motion; entries override built-ins for the same type.
- `register(type, motion)`: adds a new delta type or replaces a built-in motion for that type, returning the same factory for chaining.

A motion runs synchronously while the timeline is paused. It receives a delta and a `MotionContext`, which provides the timeline, transition snapshots, entity lookup, projection, and timing:

```ts
type Motion<S, A> = (delta: Delta, ctx: MotionContext<S, A>) => void;

interface MotionContext<S, A> {
  readonly timeline: gsap.core.Timeline;
  readonly transition: Transition<S, A>;
  readonly projection: Projection;
  readonly timing: AnimatorTiming;
  texture(ref: TextureRef): Texture;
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

A motion's responsibility is to add timeline work for its delta; it must not call `play()`, `kill()`, or `await`. The animator plays the timeline after processing all deltas.

## What `play` does

```text
create a paused GSAP timeline with onComplete = finish
map before/after entities by `id`
create a MotionContext and one claimed-tween set
for each delta in transition.deltas:
  motion = motions.get(delta.type)
  if motion exists: call motion(delta, motionContext)
  run automatic changed-binding pass for delta with numeric id (first wins)
if timeline.duration() === 0:
  advance timeline to its end, kill it, resolve immediately
else:
  play timeline; resolve onComplete
```

Built-in motions are exported as `transitionMotion`, `spawnMotion`, and `despawnMotion`. The automatic changed-binding pass runs after every delta with a numeric `id`, including unknown or custom deltas.

## Built-in motions

### `transition`

`transitionMotion` handles `{ type: "transition", id, to }`:

- If `to.pos` is a point-like object with numeric `x` and `y`, it moves `handle.host` to `cellRect(projection, to.pos.x, to.pos.y)`'s top-left pixel position using `timing.move` and `timing.ease`.
- Any other numeric `to` key is looked up in `handle.visual.tween`. If a binding exists, it tweens that binding from the before entity property (or `0` when absent) to the target. `binding.map` applies to both endpoints; keys without a binding and non-numeric targets are ignored.
- Movement and property tweens are added at timeline position `"<"`, so built-in tweens start together.

Positions are always computed through the projection using helpers such as `cellRect`; animators do not calculate cell pixels by hand.

### `spawn` and `despawn`

- `spawn`: sets `handle.host.alpha = 0` and tweens it to `1` at timeline position `0` using `timing.spawn` and `timing.ease`.
- `despawn`: tweens `handle.host.alpha` to `0` at timeline position `0` using `timing.remove` and `"power1.in"`.

These fade the **runtime host**, not the visual's own alpha. A visual can manage its own alpha and scale without interference. Spawn fades end with the host at alpha `1`; removed hosts are destroyed during cleanup after the timeline settles.

### Unknown deltas

A delta type with no registered motion contributes no custom timeline work. Its automatic binding pass still runs if it names an entity's `id`. That allows a custom delta to animate changed `tween` properties without a registration.

## Automatic tween bindings

For each delta with a numeric `id`:

1. Find `handle = ctx.entity(id)` and the `before` and `after` entity snapshots.
2. For each `[property, binding]` in `handle.visual.tween`, check that both before and after values are numbers and differ.
3. Tween the binding target's numeric property from `binding.map(before)` to `binding.map(after)`, using `timing.move` and `timing.ease`.
4. Claim `${id}:${property}` in the per-transition set; the first tween for that property wins.

Details:

- Before and after snapshots must both exist. New entities (`spawn`) and removed entities (`despawn`) have no matching pair, so automatic binding tweening does not run for them.
- Only numeric values participate. Derive a numeric state property if we want a tween.
- `Object.is(before, after)` skips unchanged values.
- The mapped start value is written before adding the tween, so paused timeline construction leaves the target at its before visual state.
- Explicit `transition.to` keys claim their property before the automatic pass. A property declared both as `to.glow` and as a binding is tweened once, using the explicit value.

A visual initializes a bound visual property in its factory from the initial entity so mount shows the right value; after that, the animator owns the property when it tweens through the binding. Bindings target whatever display object the visual owns (for example `visual.root` or a sprite), while runtime host fades are separate.

## Timeline positions and timing

Built-in movement and property tweens use `"<"`; spawn and despawn fades use `0`. Custom motions receive the paused timeline and can add tweens with any GSAP position parameter: numeric absolute times, `"<"`, `">"`, or relative offsets like `"-=0.05"`.

All deltas are processed in order. A motion runs before the automatic binding pass for its delta. After all deltas are processed, a zero-duration timeline advances to its end (applying target values) and resolves immediately; otherwise the timeline plays and resolves on completion.

Timing comes from animator options, never from a presentation theme:

| Timing   | Default        | Used by                                                    |
| -------- | -------------- | ---------------------------------------------------------- |
| `move`   | `0.1`          | Position and bound-property tweens.                        |
| `spawn`  | `0.18`         | Spawn fade-in.                                             |
| `remove` | `0.12`         | Despawn fade-out.                                          |
| `ease`   | `"power1.out"` | Movement, bindings, and spawn; removal uses `"power1.in"`. |

## Cancellation and failure behavior

- `cancel()` kills the active GSAP timeline and resolves the pending `play` promise.
- The runtime calls `cancel()` when undo or reset supersedes a busy transition, when `setViewport()` interrupts an active transition, and when quit or unmount begins.
- The runtime generation check prevents a superseded transition from finalizing or running hooks. `cancel()` must also resolve the pending `play()` promise; that lets the old pipeline wake up, notice it is stale, and stop.
- If `animator.play` rejects, the runtime catches it, logs `rigidity: animator failed`, and continues cleanup when the generation still matches. Non-GSAP work started in a custom motion is not cancellable by the default animator; use a custom animator for that.
- When a timeline has zero duration, the default animator advances it to its end before completing so target values (for example zero-duration moves or tint changes) are applied.

## Cleanup and end-state ownership

After `play()` resolves, the runtime:

1. destroys removed hosts and visuals;
2. re-sorts entity hosts;
3. updates custom layers with `(after, undefined)`.

Built-in tweens end at their declared targets. A custom motion that changes a visual-owned property or host must leave it at the value the next turn expects. For a discrete state-derived change such as a texture swap, register a motion that calls `visual.update(afterEntity, afterState, transition)`. Use a tween binding for numeric properties that should interpolate.

## When the default animator is enough

Use it with data and registered motions for:

- icons and sprites moving between cells: `transition` delta `{ pos }`;
- state-driven numeric visuals: `tween` bindings plus any delta naming the entity;
- entity creation and removal: `spawn` / `despawn` deltas;
- special entity effects: custom delta plus `animator.register`;
- board-wide timed effects: custom delta (optionally no entity `id`) plus a registered motion.

Replace it with a custom animator when non-GSAP async work, full scheduling control, or different cancellation and promise semantics are needed.

## Things to watch for

- **Expecting a visual callback to refresh itself.** If appearance is derived from state, implement `visual.update` and call it from the motion that handles the change; use a tween binding for numeric values that should interpolate.
- **Replacing a built-in motion without preserving its work.** Registering `"transition"`, `"spawn"`, or `"despawn"` replaces that motion for the default animator.
- **Adding a manual tween and an automatic binding for the same property.** Exclude one side or expect two concurrent tweens.
- **Relying on unresolved play promises.** The default animator resolves on completion and cancellation; custom animators must do the same.
- **Leaving a visual changed after a motion.** The runtime does not run a final `update` pass or snap survivors; a custom motion must restore transient transforms or end at the desired value.
