# 5. Win when every box reaches a goal

We need one more question answered by our rules: when is the puzzle finished? For this game, a level is complete when every box is standing on a goal. Let’s add `samePos` to the `rigidity/core` imports in `src/rules.ts`, then replace `isSolved`:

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

We can read the last line as a sentence: every box has some goal in the same cell. First, though, we check that the level actually contains at least one box and one goal. Without that guard, an empty board would satisfy “every box is on a goal” automatically, and an empty level would count as solved. That is not a puzzle we want to celebrate.

Rigidity asks `isSolved` after every accepted action and after undo or reset. Once the answer is true, further move actions are refused, because the level is finished.

At this point we might wonder where our undo and reset code is. It turns out we do not need to write any! Rigidity already remembers the state after each accepted turn. When we ask for `undo`, it returns to the previous state; because it has both the old and new state, it can work out the movement and property changes and animate the game backwards. `reset` returns to the starting state in the same way, and even the reset itself can be undone. Our rules only had to describe single legal moves and completion; history comes for free from keeping states around.

Let’s check the whole rule set together: solve the starter level with the moves `right`, `left`, `down`, `right`. The first move pushes the top box onto its goal, and the last move pushes the bottom box onto the other goal.
