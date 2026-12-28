# 4. Push boxes

Suppose the player walks into a box. If our rule simply moved the player, the player and the box would end up in the same cell, which is clearly wrong. What should happen instead? The box should move one cell farther ahead, but only if there is room for it. Let’s teach the rule that idea by replacing `src/rules.ts` with this version:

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

Let’s think through the questions this rule asks before anything moves. First, is the cell in front of the player a wall? If yes, the move cannot happen. Next, is there a box in that cell? If there is no box, the player can simply walk. If there is a box, one more question matters: is the cell behind the box free? A wall or a second box makes the push impossible.

Only when every check passes do we change the state. We move the box first in our code, then the player. The order of those two assignments does not matter for the final result, because both happen inside the same draft and we return only after deciding the whole push is legal.

The order of **deltas**, however, does matter. Deltas are the animation script. We describe the player’s slide first and the pushed box’s slide second, so when the move plays, the player leads and the box follows. If we reversed them, the box would seem to slide away before the player touched it.

There is also a reason we validate before mutating. If a push is blocked, returning `null` tells Rigidity to throw the draft away, so no half-finished push can leak into the real state. Even though the draft would protect us, checking first keeps the rule easy to read: we decide whether the move is legal, then we carry it out.

Let’s test this reasoning with a narrow level: `#@$$GG#`. If the player walks right, the first box has another box immediately behind it, so the push must be refused. Nothing should move.
