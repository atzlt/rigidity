import type { Delta, Direction } from "../../src/core";
import {
  defineRules,
  entitiesOfType,
  entityById,
  isWalkable,
  samePos,
  stepPos,
} from "../../src/core";
import type { PushState } from "./level";

export const pushRules = defineRules<PushState, Direction>({
  step(draft, direction) {
    const player = entityById(draft, draft.playerId);
    if (!player) return null;

    const target = stepPos(player.pos, direction);
    if (!isWalkable(draft.map, target)) return null;

    const boxes = entitiesOfType(draft, "box");
    const box = boxes.find((entity) => samePos(entity.pos, target));
    const deltas: Delta[] = [
      { type: "transition", id: player.id, to: { pos: target } },
      { type: "bump", id: player.id },
    ];

    if (box) {
      const beyond = stepPos(target, direction);
      if (!isWalkable(draft.map, beyond)) return null;
      if (boxes.some((entity) => samePos(entity.pos, beyond))) return null;

      box.pos = beyond;
      deltas.push({ type: "transition", id: box.id, to: { pos: beyond } });
      deltas.push({ type: "bump", id: box.id });
    }

    player.pos = target;
    return deltas;
  },

  isSolved(state) {
    const goals = entitiesOfType(state, "goal");
    const boxes = entitiesOfType(state, "box");
    if (boxes.length === 0 || goals.length === 0) return false;
    return boxes.every((box) => goals.some((goal) => samePos(box.pos, goal.pos)));
  },
});
