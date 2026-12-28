# 4. Push boxes

A box occupies a cell like the player. Moving into a box is legal only when the cell behind it is free; both entities then move in the same turn. Validate every condition before mutating so rejection stays clean.

Replace `src/rules.ts` with the push version:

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

The target cell is validated first. If a box is there, its destination is validated too: walls and a second box both reject the whole move with `null`. Only then are box and player mutated.

Delta order is animation order: player moves first, pushed box moves second.

Try a single-row map `#@$$GG#`. Pushing right cannot move because two boxes cannot stack.
