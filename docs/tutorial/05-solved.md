# 5. Win when every box reaches a goal

The puzzle is finished when every box sits on a goal. Add `samePos` to the `rigidity/core` imports in `src/rules.ts` and replace `isSolved`:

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

`boxes.every(...)` asks whether every box has at least one goal in the same cell. The guard prevents an empty level from counting as solved by accident.

The session checks `isSolved` after every accepted action, undo, and reset. Once true, new move actions are rejected.

Undo and reset are already available without rule code. Every accepted action saves a snapshot before changing state. `undo()` restores the previous snapshot; because it knows the before and after states, it can derive movement and property deltas to animate the change backwards. `reset()` returns to the initial snapshot and records that reset in history too.

Try solving the starter level with `right`, `left`, `down`, `right`.
