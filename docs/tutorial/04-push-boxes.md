# 4. Push boxes

We want the box to move ahead when the player walks into it, as long as there is room. Let's replace `src/rules.ts` with:

```ts
import {
  defineRules,
  entitiesOfType,
  entityById,
  isWalkable,
  samePos,
  stepPos,
  type Delta,
  type Direction,
} from "rigidity/core";
import type { PushState } from "./level";

export const pushRules = defineRules<PushState, Direction>({
  step(draft, direction) {
    const player = entityById(draft, draft.playerId);
    if (!player) return null;

    const target = stepPos(player.pos, direction);
    if (!isWalkable(draft.map, target)) return null;

    const boxes = entitiesOfType(draft, "box");
    const box = boxes.find((entity) => samePos(entity.pos, target));
    const deltas: Delta[] = [{ type: "transition", id: player.id, to: { pos: target } }];

    if (box) {
      const beyond = stepPos(target, direction);
      if (!isWalkable(draft.map, beyond)) return null;
      if (boxes.some((entity) => samePos(entity.pos, beyond))) return null;

      box.pos = beyond;
      deltas.push({ type: "transition", id: box.id, to: { pos: beyond } });
    }

    player.pos = target;
    return deltas;
  },

  isSolved() {
    return false;
  },
});
```

We need to answer two questions before anything changes:

1. Is the cell in front of the player a wall? If so, we reject the move.
2. If there is a box there, is the cell behind that box free? A wall or another box means we cannot push, so we reject the move.

When we reject a move, we return `null`, which tells Rigidity to throw away the whole draft. The player does not move, the box does not move, and no animation plays. Only after every check passes do we change the box and player positions.

Rigidity plays the deltas in order. We return the player's move first and the box's move second, so the animation shows the player leading the push and the box moving ahead. Reversing that order would make the box seem to slide before the player reaches it.

Let's try a one-row level like `#@$$GG#`. Walking right is refused because the first box has a second box behind it.
