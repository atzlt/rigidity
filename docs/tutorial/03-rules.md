# 3. Move the player

State tells us where every piece is, but it does not decide what a key press means. When a player presses an arrow key, something has to answer: “can the player move one cell in that direction?” That answer is a rule. Let’s write the first one in `src/rules.ts`:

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

We give `defineRules` two pieces of type information. `PushState` says what kind of state these rules understand, and `Direction` says what kind of actions they accept: up, down, left, or right. Because the action type is `Direction`, TypeScript will not let us dispatch `"diagonal"` by mistake. Inside `step`, we can trust that `direction` is one of the four directions without writing any checks for that.

When the player takes a turn, Rigidity calls `step` with a draft copy of the state and the action for that turn. Why a draft? Imagine a move is legal at first but turns out to be impossible halfway through. Rigidity needs a way to abandon the attempt without damaging the real state. So it hands us a copy:

- If we return `null`, the move is rejected. Rigidity throws the draft away, and nothing changes.
- If we return a list of deltas, the move is accepted. Our changed draft becomes the new state.

In this rule we find the player, look one cell ahead in the pressed direction, and reject the move if that cell is not walkable. If it is walkable, we update the player’s position in the draft.

The returned item is a **delta**. It is a short note describing what visibly happened: “the entity with this `id` moved to this new cell.” Why return a note as well as changing state? State tells us where everything is after the turn, but a delta tells the presentation what happened during the turn so it can animate the change. Our rule still knows nothing about Pixi or pixels; it just describes the move.

We return `false` from `isSolved` for the time being because we have not defined what winning means yet.

Let’s check our understanding with a tiny experiment. We can add `if (direction === "up") return null;` as the first line of `step`; moving up should then be refused just like moving into a wall. We remove the line afterward.
