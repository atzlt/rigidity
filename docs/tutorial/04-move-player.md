# 4. Move the player

Time to make the puzzle move. In this chapter you will use the typed action `Direction`, check the target cell, mutate the draft, and return a `transition` delta. You will also use typed `Session.dispatch` directly in tests.

## Write the first `step`

Open `src/rules.ts`, add the needed helpers to the import list, and replace the `step` stub with the following:

```ts
import { entityById, isWalkable, stepPos } from "rigidity/core";

// src/rules.ts already imports defineRules and Direction and declares:
// export const pushRules = defineRules<PushState, Direction>({ ...step, isSolved })

  step(draft, action) {
    const player = entityById(draft, draft.playerId);
    if (!player) return null;

    const target = stepPos(player.pos, action);
    if (!isWalkable(draft.map, target)) return null;

    player.pos = target;
    return [{ type: "transition", id: player.id, to: { pos: target } }];
  },
```

Read the function from top to bottom as three phases:

1. **Validate.** The action is already typed as `Direction` (`"up" | "down" | "left" | "right"`) by `Rules<PushState, Direction>`, so there is no runtime action-shape guard. The player must exist, and the cell one step away must be walkable. Returning `null` at any point discards the draft.
2. **Mutate.** Once the move is known to be accepted, `player.pos = target` updates the draft.
3. **Describe.** The returned array contains one delta. `{ type: "transition", id, to: { pos } }` is the conventional delta the default animator knows how to move.

Notice that `target` is a fresh `Point` from `stepPos`, so assigning it to `player.pos` does not mutate a shared parsed point.

## Test movement without graphics

Update `src/rules.test.ts` with tests for an accepted move and two kinds of rejection:

```ts
describe("moving the player", () => {
  it("updates the state and emits a transition delta", () => {
    const session = freshSession();
    const playerId = session.state.playerId;

    const transition = session.dispatch("right");

    expect(transition).not.toBeNull();
    expect(transition?.kind).toBe("step");
    expect(transition?.deltas).toHaveLength(1);
    expect(transition?.deltas[0]).toMatchObject({
      type: "transition",
      id: playerId,
      to: { pos: { x: 3, y: 1 } },
    });
    expect(entityById(session.state, playerId)?.pos).toMatchObject({ x: 3, y: 1 });
    expect(session.canUndo).toBe(true);
    expect(session.historyLength).toBe(1);
  });

  it("rejects moves into walls without changing history", () => {
    const session = freshSession();

    expect(session.dispatch("up")).toBeNull();
    expect(entityById(session.state, session.state.playerId)?.pos).toMatchObject({
      x: 2,
      y: 1,
    });
    expect(session.historyLength).toBe(0);
  });

  it("records only accepted actions in history", () => {
    const session = freshSession();
    session.dispatch("right");
    expect(session.historyLength).toBe(1);
  });
});
```

`Session.dispatch` is doing several things for you:

- It clones the current state into a draft before calling `step`.
- If `step` returns `null`, it throws the draft away, so the rejected move leaves no trace.
- If `step` returns deltas, it pushes the previous state onto the undo stack, stores the new state, computes `isSolved`, and returns the transition.

`session.state` is the after state. `session.historyLength` counts stored states on the undo stack; `session.canUndo` is true whenever that stack is non-empty.

## Try it yourself

Add an assertion that `transition.before` still has the player at `(2, 1)` while `transition.after` has it at `(3, 1)`. That pair of snapshots is what makes state-diffed undo and reset possible later.

At the moment the player is allowed to walk onto the box at `(3, 1)` because `step` does not know about boxes yet. That is fine while we build up one rule at a time; the next chapter adds the push.

## Checkpoint

- [ ] `npm test` passes the initial-state, movement, and rejection tests.
- [ ] You can explain why a rejected action returns `null` instead of an empty delta array.
- [ ] The accepted move emits a delta with the player's stable `id` and the target cell in `to.pos`.

Next, make boxes part of the move.
