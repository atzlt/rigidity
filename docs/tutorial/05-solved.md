# 5. Win when every box reaches a goal

We finish a level when every box stands on a goal. Let's add `samePos` to the `rigidity/core` imports in `src/rules.ts` and replace `isSolved`:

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

`isSolved` looks only at the state and answers one yes/no question. First we make sure the level has at least one box and one goal; otherwise an empty board would look solved. Then we check that every box shares a cell with some goal.

Rigidity asks this question after every accepted move and after undo or reset. When our answer is yes, the level is solved and Rigidity refuses further moves.

Rigidity gives us undo and reset without any rule code. After each accepted move, it keeps the previous state. `undo()` brings that state back and animates the change backwards; `reset()` returns to the starting state, and we can even undo that reset. Rigidity does this by comparing the old and new states.

Let's solve the starter level with `right`, `left`, `down`, `right`.
