# 4. Sessions, transitions, and history

`Session<S, A>` is the headless state machine for one level. It owns the current state, the initial state, the undo stack, and the solved flag. Where `Rules` describes what a single action means, `Session` decides when actions are accepted, how runs of actions become history, and what changes undo and reset expose to the presentation layer.

In this chapter we will trace the session methods carefully, especially the reset-inclusive history and the delta list derived for undo/reset.

## Creating a session

```ts
import { createSession } from "rigidity/core";

const session = createSession(rules, initialState);
```

`createSession` takes rules and an initial game state and returns a `Session<S, A>`, inferring both state and action types from `rules`. Prefer it over `new Session(rules, initialState)` as the typed entry point. The initial state is copied for the session's snapshot, so the caller's object is not mutated by gameplay.

Construction failures propagate: parsing errors or failures while constructing the state happen before `createSession`; if `rules.clone` or `rules.isSolved` throws during session creation, no session exists. `play`/`GameRuntime` construct the session from the game and initial state; the workbench catches parse and session-creation failures and reports them in its status bar.

The session stores:

- `initial`: a clone of the initial state supplied to the constructor.
- `current`: a clone of `initial` that is mutated only by session methods.
- `past`: an array of previous state snapshots used by undo.
- `solved`: a boolean recomputed from `rules.isSolved(current)`.

The game never receives the session's internal objects directly; it receives copies through transitions and reads through getters.

## Inspecting state

| Member          | Meaning                                                                       |
| --------------- | ----------------------------------------------------------------------------- |
| `state`         | Current state. Treat it as read-only from outside the session.                |
| `initial`       | Initial state snapshot supplied to `createSession`.                           |
| `status`        | `"unsolved"` or `"solved"`.                                                   |
| `canUndo`       | Whether `past` is non-empty, i.e. whether `undo()` would return a transition. |
| `historyLength` | Number of snapshots on the undo stack.                                        |

`status` is not a separate game state; it is a projection of `isSolved(state)`. `canUndo` and `historyLength` describe the undo stack only. A reset pushes a state, so it increases `historyLength` and `canUndo` remains true (even if the reset restored the initial state).

## Dispatching an action

`dispatch(action)` implements the following algorithm:

```text
if solved: return null
before = current
draft = clone(before)
deltas = rules.step(draft, action)
if deltas === null: return null
past.push(before)
current = draft
solved = rules.isSolved(draft)
return Transition { kind: "step", action, before, after: draft, deltas }
```

Look closely at the ordering of each line, because the invariants follow from it:

- **Solved is checked first.** Once a level is solved, no further game action is accepted. Undo and reset are still available; undo or reset may make the session unsolved again, and dispatch becomes available again.
- **The draft is a clone.** `rules.step` never receives a session-owned snapshot as its mutable argument. It can mutate nested arrays and points in the draft without corrupting `before`, `initial`, or any state stored in history.
- **Rejected actions do not touch history.** If `step` returns `null`, nothing is pushed, `current` is unchanged, and no status is recomputed. The draft is garbage.
- **Accepted actions are recorded before status is computed.** Even if the new state is solved, it is pushed onto history, so undo can take you back out of a solved state.
- **Deltas are kept verbatim.** The session does not sort, merge, or filter the rule's delta array. It stores it on the returned transition.

A dispatch does not run animations, hooks, or visuals. It returns either `null` or a `Transition` object and updates the session state synchronously.

## Transitions

Every accepted change is described by a `Transition<S, A>`:

```ts
interface Transition<S extends GameState, A> {
  kind: "step" | "undo" | "reset";
  action?: A;
  before: S;
  after: S;
  deltas: Delta[];
}
```

- `kind` tells consumers what caused the change. For `step`, `action` is the dispatched typed action `A`; undo and reset omit it.
- `before` and `after` are full state snapshots. They are not mutated by the session after the transition is created.
- `deltas` is the ordered effect list. For a step they are rule-emitted; for undo/reset they are derived by diffing as described below.

The same type serves as a state record, an animation request, a hook argument, and the return value of runtime control methods. Callers should inspect `kind` only when they care about the origin; the runtime's reconcile/finalize logic is identical for all kinds.

## Undo and reset

`undo()`:

- Pops the most recent state from `past`. If empty, returns `null`.
- Uses the current state as `before` and the popped state as `after`.
- Sets `current = after` and recomputes `solved = rules.isSolved(after)`.
- Derives deltas by diffing `before` against `after` and returns a transition with `kind: "undo"`.

`reset()`:

- Keeps a clone of `initial` as the after state.
- Pushes the _current_ state onto `past` (so reset is undoable).
- Sets `current = after`, recomputes status, and returns a transition with `kind: "reset"` and diff-derived deltas.

Reset is deliberately part of history. It does not clear the undo stack and does not destroy older states. If you play, reset, then undo, you return to the state before the reset; a second undo returns to the pre-reset play history. If you reset repeatedly, each reset pushes another state; the stack grows without a cap.

If you call `reset()` when the current state already equals `initial`, it still returns a transition (with empty deltas). It still pushes the current state onto history. Nothing in the framework special-cases a no-op reset.

History is unbounded per session. There is no cap or opt-out on the core `Session`. If a game needs a game-wide undo across levels, that belongs in host state around multiple sessions; a session is the history of one level.

## Deltas for undo and reset

Undo and reset have no rule action to call, so the session constructs deltas by diffing the two state snapshots. This is the exact algorithm:

1. Iterate entities in `after.entities` in their `after` order.
   - If the entity's `id` did not exist in `before`, emit `{ type: "spawn", id }`.
   - Otherwise:
     - If `pos` differs in `x` or `y`, emit `{ type: "transition", id, to: { pos } }`.
     - Compute changed fields other than `id` and `pos` (comparing keys present on either entity object with deep equality). If any changed, emit `{ type: "update", id, changes }`, where `changes` maps each changed field to `{ before, after }`.
2. Iterate entities in `before.entities` in their `before` order.
   - For each entity whose `id` is not present in `after`, emit `{ type: "despawn", id }`.

Some consequences:

- **Every changed non-position property is included** in an `update` delta's `changes`: added fields, removed fields, nested values, booleans, counters. The diff compares the full entity object except `id` and `pos`.
- **Only entities are diffed into deltas.** Non-entity state fields (turn counters, global flags) appear in `before` and `after`, but not in a synthesized delta. Layers and visuals receive the full after-state, so presentation can read those fields directly at reconcile/finalize. If a custom animator needs to know about a non-entity state change, it can inspect `transition.before`/`after` itself.
- **A single entity can contribute two deltas:** a `transition` for `pos` and then an `update` for other fields.
- **Ordering is deterministic:** after-entity order for spawns, survivor transitions/updates; before-entity order for despawns. There is no delta for goals/non-entity ordering beyond that.
- **Deletion and recreation are distinct.** If an entity is removed and a structurally identical entity is added with a new `id` in the same state change, the diff emits a `despawn` for the old `id` and a `spawn` for the new `id`; there is no update delta tying them together.
- **The diff is purely state-based.** Two different step actions that reach the same before/after pair produce the same undo deltas, even if the original rule actions had different deltas. That is the tradeoff of not storing rule actions: undo animates the reverse state change, not the inverse of the original effect script.

A worked example: if `before` has a player at `(3,1)` and a box at `(4,1)`, and `after` (undoing the push) has the player back at `(2,1)` and the box at `(3,1)`, then in after-entity order the box and player each emit a `transition` delta back to their previous cells. The default animator makes both slide back; an `update` delta would also be emitted for any changed extra fields on those entities.

## Testing sessions

Session tests are pure logic and fast. A useful set of properties to assert:

- Rejected dispatch returns `null`, leaves `state` unchanged (compare snapshots or structured equality), and leaves `historyLength` unchanged.
- Every accepted dispatch returns `kind: "step"`, preserves the typed action `A`, has `after === session.state`, and records history.
- `undo()` from an empty stack returns `null`; otherwise it restores the previous state, adjusts `canUndo`/`historyLength`, and recomputes status.
- `reset()` from any state restores a state equal to `initial`, pushes the previous state, and its next undo returns the pre-reset state.
- When solved, `dispatch` returns `null` but `undo`/`reset` remain usable.
- Derived undo/reset deltas contain `spawn`, `despawn`, `transition`, and `update` entries according to the diff above, including property additions and removals.

```ts
const session = createSession(pushRules, initialState);
const initial = session.state;

session.dispatch("right");
session.dispatch("left");
expect(session.historyLength).toBe(2);

const reset = session.reset();
expect(reset?.kind).toBe("reset");
expect(session.state).toEqual(initial);
expect(session.historyLength).toBe(3);

const back = session.undo();
expect(back?.kind).toBe("undo");
expect(session.state).toEqual(reset?.before);
```

To test snapshot isolation, keep a reference to `const before = session.state` before a dispatch and assert that `before` still has the old positions after the step. Because `Session` clones drafts and treats snapshots as immutable, your rule's mutation of the draft must not leak into `before`.

## Common misunderstandings

- **"Reset clears history."** It does not. Reset pushes the current state, and `undo()` reverses a reset. If a host wants a "new game" that discards history after confirmation, create a new session instead of calling `reset()`.
- **"Undo always makes a solved level unsolved."** Undo recomputes status from the restored state. If the restored state is unsolved, dispatch accepts actions again; if the restored state is itself solved (for example, resetting from a solved state to another solved state and undoing that reset), status stays solved and dispatch remains locked.
- **"Session dispatches only game actions."** Undo and reset also update the session state synchronously and return transitions; they just don't call `rules.step`.
- **"The session knows about visuals or animation."** No. It returns transitions; `GameRuntime` consumes them. Headless usage can ignore deltas entirely or replay them in a test.
- **"History is global."** Each session has its own history. Creating a new session for another level starts fresh.

Next, [chapter 5](./05-deltas.md) takes a closer look at the delta protocol itself and how rules should shape delta lists for both custom and default animation.
