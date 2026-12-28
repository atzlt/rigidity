# 3. Move the player

Our state tells us where the pieces are, but it does not decide what a key press means. Rules do that. Let's create `src/rules.ts`:

```ts
import { defineRules, entityById, isWalkable, stepPos, type Direction } from "rigidity/core";
import type { PushState } from "./level";

export const pushRules = defineRules<PushState, Direction>({
  step(draft, direction) {
    const player = entityById(draft, draft.playerId);
    if (!player) return null;

    const target = stepPos(player.pos, direction);
    if (!isWalkable(draft.map, target)) return null;

    player.pos = target;
    return [{ type: "transition", id: player.id, to: { pos: target } }];
  },

  isSolved() {
    return false;
  },
});
```

We describe the rules with two types:

- `PushState` is the kind of board these rules work with.
- `Direction` is the kind of action they accept: `"up" | "down" | "left" | "right"`.

Because our action type is `Direction`, TypeScript rejects a mistyped action such as `"diagonal"` before the game runs, and `step` can trust that `direction` is one of the four directions.

Whenever the player takes a turn, Rigidity calls our `step` function with:

- a working copy of the current state, called `draft`, which we may change;
- the action for that turn.

We can answer in two ways:

- Return `null` to reject the turn. Nothing changes, and Rigidity throws our draft away.
- Return a list of deltas to accept the turn. Our changed draft becomes the new state.

We find the player, work out which cell lies one step in `direction`, and reject the move if that cell is not walkable. Otherwise we move the player in the draft.

The item we return is a **delta**: a short note describing what visibly changed. `{ type: "transition", id: player.id, to: { pos: target } }` means “the entity with this id moved to this cell.” Rigidity reads deltas to animate the turn. Our rules only decide what happened; they do not need to know how a piece is drawn or how fast it slides.

For now we return `false` from `isSolved` because we have not written a winning condition yet.

Let's try putting `if (direction === "up") return null;` at the top of `step`. Moving up is now refused like a wall. Let's remove it afterward.
