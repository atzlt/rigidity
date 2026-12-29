# 5. Deltas in depth

Deltas describe effects for the presentation. A rule changes its draft state and returns an ordered list of deltas. The session keeps that list on a step transition. For undo and reset, the session compares the before and after states to create deltas.

## What a delta is, and is not

A delta is an object with a string `type` that names the effect:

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

The animator uses the ordered deltas to build visual changes. Hooks can inspect them; other code can ignore them.

Because deltas are separate from state mutation, a rule can:

- describe effects in a deliberate order (player transition before box transition);
- emit custom tags that mean something only to a custom animator (for example `bump`, `flash`, `shake`);
- emit no deltas at all for an accepted logic-only action;
- choose different presentation for two actions that happen to reach the same state.

That flexibility is why deltas are explicit. If all animation were derived from state diffs, two different actions with the same end state could not animate differently, and custom effects would have no place in rules without state fields that exist only for visuals.

## Payload fields are unknown

The base `Delta` index signature makes every custom field `unknown` to consumers. When we handle a delta, we narrow what we need:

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

Use these guards rather than casts when consuming potentially malformed or game-defined deltas. For our own delta types, define a type predicate or a small helper:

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

Rigidity's default animator and session understand these shapes.

### `transition`

```ts
{ type: "transition", id: number, to: Record<string, unknown> }
```

A `transition` delta targets the entity with the given `id` and asks presentation to move or change it toward the values in `to`:

- `to.pos` is a cell position `{ x, y }`. The default animator moves the entity's host to that cell's top-left pixel, calculated by `cellRect(projection, x, y)`, over the configured `move` duration.
- Any other numeric key in `to` names an entity property. If the entity's visual declares a `tween` binding — a declaration that a numeric entity property drives a writable numeric display property on the visual — the default animator tweens that display property to the supplied target. Keys without a matching binding and non-numeric targets are ignored.

A `transition` delta without `pos` is valid when only properties change. Bindings are declared as part of the visual definition; the presentation decides how a delta becomes motion.

When a surviving entity changes position, emit a `transition` delta or register a motion that moves its host. The animator owns that movement; cleanup preserves the host's final position. Registering a motion for `"transition"` replaces the built-in handling, so the custom motion must implement any movement and property behavior the game needs.

### `spawn` and `despawn`

```ts
{ type: "spawn", id: number }
{ type: "despawn", id: number }
```

The runtime creates a visual for an entity absent from `before` and destroys a removed entity's visual during cleanup regardless of deltas. The deltas specifically ask the default animator to fade the runtime-owned host: `spawn` fades the host alpha from `0` to `1` using timing `spawn`, and `despawn` fades it to `0` using timing `remove` before cleanup.

For `step` transitions, rules decide when to emit these deltas. For undo and reset, the session always emits them based on the state diff. The host alpha is separate from the visual's own alpha and scale, so a visual may manage its own alpha freely; the default spawn fade ends with the host at alpha `1`.

### `update`

```ts
{
  type: "update",
  id: number,
  changes: Record<string, { before: unknown; after: unknown }>
}
```

`update` records changed non-position entity fields. Undo and reset diffing produces it for every changed property other than `id` and `pos`. It is also a reasonable conventional shape for rules reporting state changes not covered by `transition`, though rules are free to invent a different tag.

The default animator uses an `update` delta to tween changed numeric properties that have matching visual `tween` bindings. For another change, such as a texture swap, register a motion that calls `visual.update(afterEntity, afterState, transition)` or redraws the visual itself. A custom layer can instead read the full after-state in its `update` callback. The delta alone does not refresh a visual's non-numeric appearance.

## Ordering

Deltas are processed strictly in array order, both by the default animator and by any custom animator that follows the contract. Order matters in three places:

- **Presentation work.** A rule that emits `[player transition, box transition]` is describing an order. Built-in movement tweens start together at the timeline's start, but custom motions can use ordering to sequence effects or offset positions from earlier tweens.
- **Automatic binding claims.** Within a transition, the first delta that claims a given `(id, property)` binding pair wins; later claims are ignored. An explicit `transition.to` key is processed before the automatic pass for that delta, so it claims the property first.
- **Hooks, tests, and undo/reset determinism.** `transition.deltas` preserves order. Derived undo/reset diffs have a deterministic order (after entities for spawn/transition/update, then before-only entities for despawn), which can differ from the order the original rule used.

Keep ordering meaningful in rules and be explicit with timeline positions in motions when timing matters.

## Special case: spawn/despawn and rule-emitted movement

If rules add or remove an entity in a step, they often emit `spawn`/`despawn` themselves so the default animator fades the entity's host. The runtime creates and destroys visuals from the before and after states regardless. For a chain of boxes, emit a `transition` for every moved box; the default animator positions each host at its projected after-state cell. A custom transition motion must provide this movement itself. Emitting a `transition` for an entity that did not change position still targets its current projected position, and explicit numeric `to` keys still participate in binding tweening.

Undo and reset derive deltas from state, so they do not reproduce custom effects the original rule emitted. They animate positions and properties that actually differ between before and after. If undo or reset should trigger a custom visual effect, a custom animator can inspect `transition.kind` and add it alongside the diff-driven tweens.

## Writing custom deltas well

There is no registry of delta types; convention is local to the game. A few practices make custom deltas easier to maintain:

1. **Give them stable, descriptive tags.** `bump`, `flash`, `open-gate`, and `push-chain` are clearer than `effect1`.
2. **Include `id` when the effect targets one entity**, both for entity-handle lookup and for automatic binding tweening by the default animator.
3. **Keep payload minimal and typed in game code.** Add a game-local interface and guard rather than sprinkling casts.
4. **Do not put functions, display objects, or state snapshots in deltas.** Hooks and tests may inspect them, so they should stay plain data.
5. **Document which deltas rules can emit** and which motions the presentation registers. A missing motion means the default animator ignores the tag apart from the automatic binding pass; that is acceptable for metadata deltas hooks consume.

Examples of sensible custom deltas:

```ts
{ type: "bump", id: box.id }
{ type: "flash", id: targetId, color: 0xffffff, duration: 0.1 }
{ type: "camera-shake", amplitude: 3, duration: 0.2 }
{ type: "message", text: "A gate opened somewhere." }
```

The camera-shake and message deltas have no entity `id` and can be handled by a registered motion, a custom animator, or a `transition` hook. The flash and bump name an entity and can be handled by registered motions.

## Deltas in tests

Because delta arrays are plain data and deterministic, assert on them directly:

```ts
expect(transition?.deltas.map((d) => d.type)).toEqual(["transition", "bump"]);
expect(transition?.deltas[0]).toMatchObject({
  type: "transition",
  id: playerId,
  to: { pos: { x: 3, y: 1 } },
});
expect(transition?.deltas[1]).toMatchObject({ type: "bump", id: playerId });
```

When we add a delta to a rule, update the tests that pin its order and shape. Those tests are the contract with the animator; a change in delta order can change animation timing even when state results are identical. Test rejected actions leave no deltas because no transition is returned.

## Deltas in hooks

Hooks receive the whole transition, including `deltas`. A `transition` hook can inspect tags without animating them, for example logging analytics, showing a host toast for a `message` delta, or updating a HUD from custom payloads. Hooks run after animation and cleanup, so they should not use deltas to drive per-frame display objects; entity visuals, layers, and registered motions own board animation. Hooks are for host-side reactions outside the board.

## Things to watch for

- **Assuming `to.pos` exists on every transition delta.** The conventional shape allows any property keys in `to`; movement is optional. Check for the `pos` object before using it in custom code.
- **Relying on unknown payload fields without narrowing.** Treat all delta fields as `unknown`; write guards for our own types.
- **Expecting `update` deltas to be the only way properties animate.** The default animator's binding pass triggers on any delta with an entity `id`, using before and after state.
- **Emitting duplicate transitions for one entity in one action.** The first binding claim wins and timeline positions can stack; if we intend a multi-stage dance, use a custom delta or motion, or sequence timeline positions deliberately.
- **Forgetting that delta order matters to motions.** Even when state is unchanged after reordering deltas, animation can differ.
- **Relying on undo/reset to emit custom rule deltas.** They only emit state-diff deltas (`spawn`, `despawn`, `transition`, `update`); custom effects must be recreated from `transition.kind` or state if desired.
- **Mutating a delta array after returning it.** Treat deltas as immutable values; the session stores the same array on the transition and hooks may read it.
