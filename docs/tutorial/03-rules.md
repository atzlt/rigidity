# 3. Move the player

Rules are a pure two-function object: `step(draft, action)` decides what one action changes, and `isSolved(state)` decides whether the level is complete. Rules never touch Pixi.

`step` receives a mutable clone of current state. Returning `null` rejects the action and discards the draft. Returning an array of deltas commits the draft; the deltas describe how the state changed so presentation can animate it.

Create `src/rules.ts`:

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

`defineRules<PushState, Direction>` fixes two types: state is `PushState`, action is `Direction` (`"up" | "down" | "left" | "right"`). `step` receives a checked direction; there is no runtime direction guard.

The `transition` delta carries the entity id and new cell. The runtime can animate that movement, but the rule itself only updates state.

Reject upward moves with `if (direction === "up") return null;` and remove it after testing.
