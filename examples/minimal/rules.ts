import type { Delta, Entity, GameState } from "../../src/core";
import {
  defineRules,
  entitiesOfType,
  entityById,
  isDirection,
  isWalkable,
  samePos,
  stepPos,
} from "../../src/core";

export interface PushState extends GameState {
  entities: Entity[];
  playerId: number;
}

/**
 * Push puzzle: every action moves the player one cell; walking into a box
 * pushes it one cell further when the cell behind it is free. Solved when
 * every box sits on a goal.
 */
export const pushRules = defineRules<PushState>({
  step(draft, action) {
    if (!isDirection(action)) return null;
    const player = entityById(draft, draft.playerId);
    if (!player) return null;

    const target = stepPos(player.pos, action);
    if (!isWalkable(draft.map, target)) return null;

    const boxes = entitiesOfType(draft, "box");
    const box = boxes.find((entity) => samePos(entity.pos, target));
    const deltas: Delta[] = [{ type: "transition", id: player.id, to: { pos: target } }];
    if (box) {
      const beyond = stepPos(target, action);
      if (!isWalkable(draft.map, beyond)) return null;
      if (boxes.some((entity) => samePos(entity.pos, beyond))) return null;
      box.pos = beyond;
      deltas.push({ type: "transition", id: box.id, to: { pos: beyond } });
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
