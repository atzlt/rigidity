# 5. Deltas in depth

Deltas are the contract between rules and presentation. A session records state snapshots and wraps them in transitions, but the deltas are where a rule gets to say _what kind of effect_ happened and in what order. This chapter examines the protocol, the conventional delta shapes, ordering, and how custom deltas interact with the default animator.

## What a delta is, and is not

A delta is a plain object with a string tag:

```ts
interface Delta {
  type: string;
  [key: string]: unknown;
}
```

It is not:

- a JSON Patch against state;
- a prerequisite for changing state (rules mutate the draft directly; deltas are returned separately);
- a rendering instruction tied to Pixi;
- guaranteed to contain only fields the framework understands.

It is an ordered, machine-readable description of an accepted action's effects. The animator walks the list; hooks can inspect it; custom code can ignore it.

Because deltas are separate from state mutation, a rule can:

- describe effects in a deliberate order (player transition before box transition);
- emit custom tags that mean something only to a custom animator (for example `bump`, `flash`, `shake`);
- emit no deltas at all for an accepted logic-only action;
- choose different presentation for two actions that happen to reach the same state.

That flexibility is the reason deltas are explicit. If all animation were derived from state diffs, two different actions with the same end state could not animate differently, and custom effects would have no place in rules without state fields that exist only for visuals.

## Payload fields are unknown

The base `Delta` index signature makes every custom field `unknown` to consumers. When you handle a delta, narrow what you need:

```ts
function bumpEntityId(delta: Delta): number | null {
  return typeof delta.id === "number" ? delta.id : null;
}

const id = bumpEntityId(delta);
if (id === null) return;
```

The conventional types have helpers:

- `isTransitionDelta(delta)` checks for `type === "transition"`, a numeric `id`, and a non-null object `to`.
- `isUpdateDelta(delta)` checks for `type === "update"`, a numeric `id`, and a non-null object `changes`.

Use these guards rather than casts when consuming potentially malformed or game-defined deltas. For your own delta types, define your own type predicate or a small helper:

```ts
interface BumpDelta extends Delta {
  type: "bump";
  id: number;
  strength: number;
}

function isBumpDelta(delta: Delta): delta is BumpDelta {
  return (
    delta.type === "bump" && typeof delta.id === "number" && typeof delta.strength === "number"
  );
}
```

## Conventional delta types

Rigidity's default animator and session understand these shapes:

### `transition`

```ts
{ type: "transition", id: number, to: Record<string, unknown> }
```

The entity’s `id` is the target. `to` maps entity property names to target values:

- `to.pos` is a cell position `{ x, y }`; the default animator moves the entity's runtime host to the top-left of `cellRect(projection, x, y)` using animator `timing.move`. Placement always goes through the projection.
- Any other numeric key in `to` is looked up in the visual's `tween` bindings and tweened from the entity's before-state property (or `0` if absent) to the provided target. The binding's `map` function, if present, converts both endpoints. If the visual has no binding for that property, the entry is ignored.
- `isTransitionDelta` only verifies the surface shape; it does not ensure every key has a binding.

`transition` is the conventional delta for movement and per-entity property animation. Emitting it is optional; finalize will snap positions/properties without it. Registering a motion for `"transition"` replaces the built-in handling, so then movement/property behavior for that delta must be provided by your motion.

### `spawn` and `despawn`

```ts
{ type: "spawn", id: number }
{ type: "despawn", id: number }
```

`spawn` is emitted for entities absent from `before` and present in `after`; `despawn` is emitted for entities present in `before` and absent from `after`. For `step` transitions, rules decide when to emit them (the runtime creates/destroys visuals at reconcile regardless of whether you emitted a delta). For undo/reset, the session always emits them based on the diff.

The default animator:

- fades the runtime entity **host** alpha from `0` to `1` on `spawn` using animator timing `spawn`/`ease`;
- fades the host alpha to `0` on `despawn` using timing `remove`, then finalize destroys the host and its visual.

The host alpha is runtime-owned and separate from the visual's own alpha/scale, so there is no `preserveAlpha` flag. A visual may manage its own alpha freely; finalize restores host alpha to `1` for survivors.

### `update`

```ts
{
  type: "update",
  id: number,
  changes: Record<string, { before: unknown; after: unknown }>
}
```

`update` records changed non-position entity fields. It is what undo/reset diffing produces for every changed property other than `id` and `pos`. It is also a reasonable conventional shape for rules to use when reporting state changes not covered by `transition`, though rules are free to invent a different tag.

The default animator has no special declarative motion for `update` beyond the automatic binding pass described next: if a visual's `tween` declares a binding for a changed field whose before and after values are numeric, that binding tweens. Otherwise an `update` delta changes nothing by itself—the visual only changes if a registered motion (or an explicit call to its optional `update` method) handles that field. For example, a sprite `texture` function that changes with state needs a motion that assigns the new texture from the after entity; the runtime does not refresh visuals automatically during transitions.

## Automatic binding tweening: any delta with an `id`

Here is a rule that surprises many newcomers: the default animator runs a changed-binding pass for **every delta that has a numeric `id`**, not just `transition`, `update`, or `spawn`/`despawn`. That means:

- If a custom delta `{ type: "flash", id: box.id }` names an entity, and the box's visual has a `tween` binding for a state property whose before/after numeric values changed in this transition, the default animator adds a GSAP tween for that binding automatically.
- The delta's type does not have to be one the animator knows. Unknown tags are otherwise ignored, but their `id` still triggers the binding pass.
- Deltas without a numeric `id` (for example a global `{ type: "shake-board", amount: 4 }`) do not trigger binding tweening.
- The pass uses `transition.before` and `transition.after` to compare each declared binding key; a delta's own payload is not consulted for property values.

This makes custom deltas convenient: a rule can emit a custom tag for a special effect and still get state-property tweening for free, or omit custom payload entirely if only the changed entity property matters. It also means a custom effect naming an entity can unintentionally animate any changed binding on that visual; keep it in mind when designing bindings.

Each `(id, property)` pair is tweened at most once per transition. The first delta that triggers a binding for that pair determines the tween; later deltas for the same pair are ignored. Within a single `transition` delta, explicit `to` entries are processed before the automatic binding pass, so an explicit entry claims the pair first. This prevents duplicated tweens when a rule emits several effects for one entity.

## Ordering

Deltas are processed strictly in array order. Ordering matters for:

- **Motions on a shared timeline.** Built-in and custom tweens are added to one paused timeline in delta order; registered motions using GSAP position parameters (`"<"`, `">"`, `"-=0.05"`, numeric offsets) see the timeline state left by previous deltas.
- **First-wins binding tweening.** As above, the first delta that claims `(id, property)` in the loop wins.
- **Hooks and host inspection.** `transition.deltas` preserves order, so a hook or test can assert the sequence.
- **Undo/reset determinism.** Derived diffs have a deterministic order (after entities for spawn/transition/update, then before-only for despawn), which can differ from the order a rule used for the original action.

A rule that emits `[player transition, box transition]` is describing an order. The default animator starts both at the timeline's start (it adds movement tweens with position `"<"`), so they move together; a custom animator or registered motion could use the order to sequence one after another. If a rule emits a custom `bump` before its `transition`, a motion that appends to the timeline without explicit positions may start relative to a different previous tween. Make ordering explicit in rules and timeline positions explicit in motions when timing is important.

## Writing custom deltas well

There is no registry of delta types; convention is local to your game. A few practices make custom deltas easier to maintain:

1. **Give them stable, descriptive tags.** `bump`, `flash`, `open-gate`, `push-chain` are clearer than `effect1`.
2. **Include `id` when the effect targets one entity**, both for entity-handle lookup and automatic binding tweening.
3. **Keep payload minimal and typed in game code.** Add a game-local interface and guard as shown above rather than sprinkling casts.
4. **Do not put functions, display objects, or state snapshots in deltas.** They may be inspected by hooks/tests and should stay plain data.
5. **Document which deltas your rules can emit** and which motions your presentation registers. A missing motion means the default animator ignores the tag (apart from the automatic binding pass); that is acceptable for metadata deltas hooks consume.

Examples of sensible custom deltas:

```ts
{ type: "bump", id: box.id }
{ type: "flash", id: targetId, color: 0xffffff, duration: 0.1 }
{ type: "camera-shake", amplitude: 3, duration: 0.2 }
{ type: "message", text: "A gate opened somewhere." }
```

The camera shake/message deltas have no entity `id` and can be handled by a registered motion, a custom animator, or a `transition` hook; the flash/bump name an entity and can be handled by registered motions.

## Special case: spawn/despawn and rule-emitted movement

If rules add or remove an entity in a step, they often emit `spawn`/`despawn` themselves so the default animator fades the entity's host. A rule that moves a chain of boxes should emit a `transition` for each box in the desired order; if a box moves but no delta is emitted, its host keeps its before position during animation and snaps to the new projected cell at finalize. Conversely, emitting a transition delta for an entity that did not change position results in a tween to the same projected position (effectively no visible motion) and may still claim a binding tween slot if other properties changed.

Undo/reset derive deltas from state, so they will not reproduce custom effects the original rule emitted, and they animate positions/properties that actually differ between before and after. If a game needs undo/reset to trigger a custom visual effect, a custom animator can inspect `transition.kind` and add it alongside the default diff-driven tweens.

## Deltas in tests

Because delta arrays are plain data and deterministic, assert on them directly. Useful assertions:

```ts
expect(transition?.deltas.map((d) => d.type)).toEqual(["transition", "bump"]);
expect(transition?.deltas[0]).toMatchObject({
  type: "transition",
  id: playerId,
  to: { pos: { x: 3, y: 1 } },
});
expect(transition?.deltas[1]).toMatchObject({ type: "bump", id: playerId });
```

When you add a delta to a rule, update the tests that pin the order and shape. Those tests are your contract with the animator; a change in delta order can change animation timing even when state results are identical. Test rejected actions leave no deltas because no transition is returned.

## Deltas in hooks

Hooks receive the whole transition, including `deltas`. A `transition` hook can inspect tags without animating them, for example logging analytics, showing a host toast for a `message` delta, or updating a HUD based on custom payloads. Hooks run after animation and finalize, so they should not use deltas to drive per-frame display objects; use entity visuals/layers/registered motions for that. The hook is a good place for host-side reactions that are not part of the board.

## Common pitfalls

- **Assuming `to.pos` exists on every transition delta.** The conventional shape allows any property keys in `to`; movement is optional. Check for the `pos` object before using it in custom code.
- **Relying on unknown payload fields without narrowing.** Treat all delta fields as `unknown`; write guards for your own types.
- **Expecting `update` deltas to be the only way properties animate.** Automatic binding tweening triggers on any delta with an entity `id`, using before/after state.
- **Emitting duplicate transitions for one entity in one action.** The first binding claim wins and timeline positions can stack; if you intend a multi-stage dance, use a custom delta/motion or sequence timeline positions consciously.
- **Forgetting delta order matters to motions.** Even if state is unchanged after reordering deltas, animation can differ.
- **Relying on undo/reset to emit custom rule deltas.** They only emit state-diff deltas (`spawn`, `despawn`, `transition`, `update`); custom effects must be recreated from `transition.kind`/state if desired.
- **Mutating a delta array after returning it.** Treat deltas as immutable values; the session stores the same array on the transition and hooks may read it.

## Summary

- Deltas are ordered plain tagged objects describing accepted effects; they are not state patches.
- Conventional shapes are `transition`, `spawn`, `despawn`, and `update`, with guards `isTransitionDelta`/`isUpdateDelta`.
- The default animator also auto-tweens changed visual bindings for any delta naming an entity’s `id`.
- Ordering affects timeline composition, first-wins binding tweening, and hook/test observability.
- Custom deltas pair with registered animator motions (or a custom animator); undo/reset deltas are state diffs.

With the data side clear, the rest of the guide turns to presentation: [chapter 6](./06-presentation-and-theme.md) covers projection, layers, and the top-level presentation object.
