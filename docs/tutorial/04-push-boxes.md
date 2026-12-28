# 4. Push boxes

Walking into a box should push it one cell farther, as long as nothing blocks it. Replace `src/rules.ts` with:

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

The order of checks matters. First the player checks the cell in front. If a box is there, the cell behind the box is checked as well. A wall or a second box returns `null`, which rejects the whole move before changing anything—no half-completed push.

Once everything is clear, both positions move in the draft. The deltas list forms an animation script: first the player's slide, then the box's push. Changing that order would make the box appear to move before the player pushes it.

Try this: create a one-row level `#@$$GG#`. Walking right should do nothing, because the first box has another box behind it.
