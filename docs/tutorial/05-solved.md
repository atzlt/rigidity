# 5. Win when every box reaches a goal

State alone decides completion. Add `samePos` to the `rigidity/core` imports in `src/rules.ts` and replace `isSolved`:

```ts
  isSolved(state) {
    const goals = entitiesOfType(state, "goal");
    const boxes = entitiesOfType(state, "box");
    if (boxes.length === 0 || goals.length === 0) return false;
    return boxes.every((box) =>
      goals.some((goal) => samePos(box.pos, goal.pos)),
    );
  },
```

`isSolved` is evaluated when a session is created, after every accepted action, and after undo/reset. A solved session refuses further move actions.

History comes from state snapshots:

- Each accepted action pushes the previous state onto the undo stack.
- `undo()` restores the previous state; its deltas are derived by diffing before and after, so movement and property changes animate backwards without rule code.
- `reset()` clones the initial state and pushes the pre-reset state, making reset itself undoable.

No separate win or undo rules are needed. Solve the starter level with `right`, `left`, `down`, `right`.
