# 4. Sessions, transitions, and history

`Session<S, A>` stores one level's state history. It accepts or rejects actions, checks whether the level is solved, and returns a transition for each accepted step, undo, or reset. A session does not draw or animate; `GameRuntime` uses its transitions to update the presentation.

The history is an array of state snapshots. Its first entry is the initial state, its last is the current state, and earlier entries are available to undo. A host can save a copy of this array and restore the session later.

## Creating and restoring a session

```ts
import { createSession, restoreSession, type SessionHistory } from "@atzlt/rigidity/core";

const session = createSession(rules, initialState);
```

`createSession` takes rules and an initial game state, clones the state, and returns a fresh `Session<S, A>`, inferring both state and action types from `rules`. The history begins with that single snapshot. Prefer it over `new Session(rules, initialState)` as the typed entry point.

`SessionHistory<S>` is the ordered array of snapshots from initial to current. The last entry is the current state, and earlier entries form the undo stack; reset entries are ordinary entries. A host that has saved a history can rebuild a session from the same rules and that history:

```ts
const savedHistory: SessionHistory<MyState> = cloneDeep(session.history);
const restored = restoreSession(rules, savedHistory);
```

`restoreSession` clones every snapshot, keeps the last as the current state, keeps earlier entries as the undo stack, and recomputes status with `rules.isSolved`. The history must contain at least one state; an empty array throws. The rules object is not cloned or stored inside the history, so the same rules definition serves every restored session.

Construction errors propagate to the caller. Parse and validate the level before calling `createSession`; if `rules.clone` or `rules.isSolved` throws during construction, no session is returned. `GameRuntime` and the workbench catch session-creation errors and report them to the host or status bar.

The session keeps one non-empty array of state snapshots, exposed as `history`, plus a solved flag recomputed after every accepted change:

- the first entry is `initial`;
- the last entry is `state`;
- earlier entries form the undo stack;
- `status` is `"solved"` when `rules.isSolved(state)` is true, otherwise `"unsolved"`.

Rules never receive a session-owned snapshot as a mutable draft. They receive a clone, and transitions expose snapshots.

## Inspecting state

Each member reports one part of the session's state and is read-only:

| Member          | Meaning                                                                      |
| --------------- | ---------------------------------------------------------------------------- |
| `state`         | Current state; the last entry of `history`. Treat it as read-only.           |
| `initial`       | Initial state snapshot; the first entry of `history`. Treat it as read-only. |
| `history`       | Full snapshot sequence from initial to current. Treat it as read-only.       |
| `status`        | `"unsolved"` or `"solved"`.                                                  |
| `canUndo`       | Whether `history` has more than one entry, i.e. whether `undo()` succeeds.   |
| `historyLength` | Number of previous snapshots available to undo (`history.length - 1`).       |

`status` is not a separate game state; it is a projection of `isSolved(state)`. `canUndo` and `historyLength` describe the undo stack only. A reset appends a state, so it increases `historyLength` and `canUndo` remains true, even when the reset restored the initial state.

A fresh session has `history.length === 1`, so `state` and `initial` are the same snapshot and `canUndo` is false. After any accepted step or reset, `state` is a later entry in `history`.

## Dispatching an action

`dispatch(action)` clones the current state before giving it to `rules.step`. This protects stored history from rejected or partially applied actions:

```text
if solved: return null
before = state (last entry of history)
draft = clone(before)
deltas = rules.step(draft, action)
if deltas === null: return null
history.push(draft)
solved = rules.isSolved(draft)
return Transition { kind: "step", action, before, after: draft, deltas }
```

The ordering gives us the core invariants:

- **Solved is checked first.** Once a level is solved, no further game action is accepted. Undo and reset are still available; undo or reset may make the session unsolved again, and dispatch becomes available again.
- **The draft is a clone.** `rules.step` never receives a session-owned snapshot as its mutable argument. It can mutate nested arrays and points in the draft without corrupting `before`, `initial`, or any state stored in history.
- **Rejected actions do not touch history.** If `step` returns `null`, nothing is appended, `state` is unchanged, and no status is recomputed. The draft is discarded.
- **Accepted actions are recorded before status is computed.** Even if the new state is solved, it is appended to history, so undo can take us back out of a solved state.
- **Deltas are kept verbatim.** The session does not sort, merge, or filter the rule's delta array. It stores it on the returned transition.

A dispatch does not run animations, hooks, or visuals. It returns either `null` or a `Transition` object and updates the session history synchronously.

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

- `kind` identifies what caused the change. For `step`, `action` is the dispatched typed action `A`; undo and reset omit it.
- `before` and `after` are full state snapshots. The session does not mutate them after creating the transition.
- `deltas` is the ordered effect list. For a step they are rule-emitted; for undo and reset they are derived by diffing the two state snapshots.

The same type serves as a state record, an animation request, a hook argument, and the return value of runtime control methods. Consumers inspect `kind` only when they care about the origin; reconciling and cleanup are identical for all kinds.

## Undo and reset

`undo()` reverts one history entry:

- If `history` has only one entry, it returns `null` and changes nothing.
- It removes the last entry (the current state) from `history`.
- It uses the removed state as `before` and the new last entry as `after`.
- It recomputes `solved = rules.isSolved(after)`.
- It derives delta by diffing `before` against `after` and returns a transition with `kind: "undo"`.

`reset()` returns the level to its initial state:

- It keeps a clone of `initial` as the after state.
- It appends that clone to `history`, making the reset undoable.
- It recomputes status and returns a transition with `kind: "reset"` and diff-derived deltas.

Reset is part of history. It does not clear the undo stack or destroy older states. If we play, reset, then undo, we return to the state before the reset; a second undo returns to the pre-reset play history. Each reset appends another state, so repeated resets grow history without a cap.

Calling `reset()` when the current state already equals `initial` still returns a transition (with empty deltas) and appends a fresh clone of `initial` to history. Nothing in the framework special-cases a no-op reset.

History is unbounded per session. There is no cap or opt-out on the core `Session`. A game-wide undo across levels belongs in host code around multiple histories; a session history is the history of one level.

## Saving and restoring history

`session.history` is the complete sequence from initial to current, so it is everything needed to restore that session later, apart from the rules. The returned array is the session's live array, so a host that wants an independent checkpoint clones it before storing it, for example with `cloneDeep(session.history)`. The snapshot states themselves are treated as immutable once they enter history.

To resume a level with its undo stack intact, pass the saved history to the runtime instead of a fresh initial state:

```ts
const handle = await play(game, history[0], { history, container });
```

`GameRuntimeOptions.history` accepts a `SessionHistory<S>` and makes the runtime call `restoreSession(game.rules, history)`. Without it, the runtime calls `createSession(game.rules, initialState)`. `initialState` remains required by the option type but is ignored when `history` is supplied, and `PlayOptions` inherits the same option. This lets a host checkpoint one level before switching away and later restore it with undo still available. Only the state array is saved and supplied on restore; the rules object stays separate.

## Deltas for undo and reset

Undo and reset have no rule action to call, so the session constructs deltas by diffing the two state snapshots:

1. Iterate entities in `after.entities` in their `after` order.
   - If the entity's `id` did not exist in `before`, emit `{ type: "spawn", id }`.
   - Otherwise:
     - If `pos` differs in `x` or `y`, emit `{ type: "transition", id, to: { pos } }`.
     - Compute changed fields other than `id` and `pos` (comparing keys present on either entity object with deep equality). If any changed, emit `{ type: "update", id, changes }`, where `changes` maps each changed field to `{ before, after }`.
2. Iterate entities in `before.entities` in their `before` order.
   - For each entity whose `id` is not present in `after`, emit `{ type: "despawn", id }`.

Some consequences:

- **Every changed non-position property is included** in an `update` delta's `changes`: added fields, removed fields, nested values, booleans, counters. The diff compares the full entity object except `id` and `pos`.
- **Only entities are diffed into deltas.** Non-entity state fields (turn counters, global flags) appear in `before` and `after`, but not in a synthesized delta. Custom layers receive the full after-state in `update`, and animator motions and lifecycle callbacks can read `transition` or session state. Entity visuals are only repainted through tween bindings, motions, or a manual `visual.update`, so derive a numeric entity field when we want automatic tweening.
- **A single entity can contribute two deltas:** a `transition` for `pos` and then an `update` for other fields.
- **Ordering is deterministic:** after-entity order for spawns, survivor transitions, and updates; before-entity order for despawns.
- **Deletion and recreation are distinct.** If an entity is removed and a structurally identical entity is added with a new `id` in the same state change, the diff emits a `despawn` for the old `id` and a `spawn` for the new `id`; there is no update delta tying them together.
- **The diff is purely state-based.** Two different step actions that reach the same before/after pair produce the same undo deltas, even if the original rule actions had different deltas. Undo animates the reverse state change, not the inverse of the original effect script.

A worked example: if `before` has a player at `(3,1)` and a box at `(4,1)`, and `after` (undoing the push) has the player back at `(2,1)` and the box at `(3,1)`, then in after-entity order the box and player each emit a `transition` delta back to their previous cells. The default animator slides both back; an `update` delta is also emitted for any changed extra fields on those entities.

## Testing sessions

Session tests are pure logic and fast. Assert these properties:

- Rejected dispatch returns `null`, leaves `state` unchanged (compare snapshots or structured equality), and leaves `historyLength` unchanged.
- Every accepted dispatch returns `kind: "step"`, preserves the typed action `A`, has `after === session.state`, and records history.
- `undo()` from an empty stack returns `null`; otherwise it restores the previous state, adjusts `canUndo`/`historyLength`, and recomputes status.
- `reset()` from any state restores a state equal to `initial`, appends to history, and its next undo returns the pre-reset state.
- `restoreSession(rules, savedHistory)` restores the saved current state, undo stack, and recomputed status.
- When solved, `dispatch` returns `null` but `undo`/`reset` remain usable.
- Derived undo/reset deltas contain `spawn`, `despawn`, `transition`, and `update` entries according to the state diff, including property additions and removals.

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

To test snapshot isolation, keep a reference to `const before = session.state` before a dispatch and assert that `before` still has the old positions after the step. Because `Session` clones drafts and treats snapshots as immutable, a rule's mutation of the draft must not leak into `before`.

## Common misunderstandings

- **"Reset clears history."** It does not. Reset appends a clone of the initial state to history, and `undo()` reverses a reset. If a host wants a "new game" that discards history after confirmation, create a new session instead of calling `reset()`.
- **"Undo always makes a solved level unsolved."** Undo recomputes status from the restored state. If the restored state is unsolved, dispatch accepts actions again; if the restored state is itself solved, status stays solved and dispatch remains locked. The solved presentation also does not fire for undo or reset.
- **"Session dispatches only game actions."** Undo and reset also update the session state synchronously and return transitions; they just do not call `rules.step`.
- **"The session knows about visuals or animation."** No. It returns transitions; `GameRuntime` consumes them. Headless usage can ignore deltas entirely or replay them in a test.
- **"History is global."** Each session history belongs to one level. A host can save and restore several histories to coordinate multiple levels.
