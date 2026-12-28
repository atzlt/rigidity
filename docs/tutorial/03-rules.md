# 3. Move the player

An arrow key will ask the game to move the player one cell. Create `src/rules.ts` to describe that turn:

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

`defineRules<PushState, Direction>` labels the rules with their state type and action type. `Direction` is `"up" | "down" | "left" | "right"`, so `step` receives a checked direction—no string parsing is needed.

`step` receives a mutable copy of the current state. Returning `null` rejects the action, and the session throws the copy away: nothing changed, nothing animates. Returning an array accepts it. Here the rule moves the player in the draft, then returns a `transition` delta saying which entity moved and where. The delta lets the presentation animate the change; the rules themselves never touch Pixi.

`isSolved` returns `false` for now because there is no win rule yet.

Try this: add `if (direction === "up") return null;` as the first line of `step`. Moves upward are now rejected before the player moves. Remove the line afterward.
