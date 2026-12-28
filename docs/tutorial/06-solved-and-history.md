# 6. Detect completion and test history

Every box on a goal means the level is solved. In this chapter you will implement `isSolved`, test the solved gate, and use undo and reset to see how session history behaves.

## Implement `isSolved`

Replace the `isSolved` stub in `src/rules.ts`:

```ts
  isSolved(state) {
    const goals = entitiesOfType(state, "goal");
    const boxes = entitiesOfType(state, "box");
    if (boxes.length === 0 || goals.length === 0) return false;
    return boxes.every((box) => goals.some((goal) => samePos(box.pos, goal.pos)));
  },
```

The guard avoids the vacuously-true result for a level with no boxes or no goals. With at least one of each, every box must share a cell with some goal.

For the starter level, the shortest solve is four accepted moves:

```text
right   player (2,1) → (3,1), box at (3,1) → (4,1) goal
left    player (3,1) → (2,1)
down    player (2,1) → (2,2)
right   player (2,2) → (3,2), box at (3,2) → (4,2) goal → solved
```

## Test completion, dispatch locking, undo, and reset

Add a new `describe` block to `src/rules.test.ts`:

```ts
describe("completion and history", () => {
  function solveStarterLevel() {
    const session = freshSession();
    for (const action of ["right", "left", "down", "right"] as const) {
      expect(session.dispatch(action)).not.toBeNull();
    }
    return session;
  }

  it("becomes solved only after all boxes are on goals", () => {
    const session = freshSession();
    expect(session.status).toBe("unsolved");

    session.dispatch("right");
    expect(session.status).toBe("unsolved");

    session.dispatch("left");
    session.dispatch("down");
    session.dispatch("right");
    expect(session.status).toBe("solved");
  });

  it("refuses new actions once solved", () => {
    const session = solveStarterLevel();

    expect(session.dispatch("left")).toBeNull();
    expect(session.historyLength).toBe(4);
  });

  it("undoes the solved move and allows play again", () => {
    const session = solveStarterLevel();

    const undone = session.undo();

    expect(undone?.kind).toBe("undo");
    expect(session.status).toBe("unsolved");
    expect(session.historyLength).toBe(3);
    expect(session.dispatch("left")).not.toBeNull();
  });

  it("derives deltas when resetting and lets undo reverse the reset", () => {
    const session = freshSession();
    session.dispatch("right");

    const reset = session.reset();

    expect(reset?.kind).toBe("reset");
    expect(reset?.deltas.some((delta) => delta.type === "transition")).toBe(true);
    expect(entityById(session.state, session.state.playerId)?.pos).toMatchObject({
      x: 2,
      y: 1,
    });
    expect(session.historyLength).toBe(2);

    const undoReset = session.undo();
    expect(undoReset?.kind).toBe("undo");
    expect(entityById(session.state, session.state.playerId)?.pos).toMatchObject({
      x: 3,
      y: 1,
    });
  });
});
```

A few details are worth pausing on:

- **Solved gates `dispatch`.** `Session.dispatch` returns `null` when `status` is `"solved"`. Undo and reset still work; undo can restore an unsolved state, after which `dispatch` accepts actions again.
- **Undo pops history.** `undo()` returns the previous state and recomputes status from `isSolved(previous)`.
- **Reset is part of history.** `reset()` clones `initial`, pushes the pre-reset state onto the undo stack, and returns the reset transition. It does **not** clear history, so the next `undo()` reverses the reset. In this test, `historyLength` goes from `1` to `2`.
- **Deltas for undo/reset are derived from state.** There is no `step` call for them, so the session diffs `before` and `after` into `spawn`, `despawn`, `transition`, and `update` deltas. Here the player move back to `(2, 1)` is recovered as a `transition` delta.

Run `npm test` and check that everything passes.

## Try it yourself

Write a test that resets from a solved state, verifies `status` becomes `"unsolved"`, and then undoes the reset to become `"solved"` again. What happens to `canUndo` after two resets? Predict it from the rule "reset pushes the current state onto history" before running the test.

## Checkpoint

- [ ] All tests pass.
- [ ] The starter level can be solved in four accepted moves.
- [ ] `dispatch` is refused while solved, but undo/reset still work.
- [ ] Reset does not clear the undo stack; undo can reverse it.
- [ ] You can explain where undo/reset deltas come from.

The logic is complete and tested. Now let's put a board on screen.
