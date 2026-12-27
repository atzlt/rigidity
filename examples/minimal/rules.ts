import type { Delta, Entity, GameState } from "../../src/core";
import {
  addEntity,
  defineRules,
  entitiesOfType,
  entityById,
  isDirection,
  isWalkable,
  samePos,
  stepPos,
} from "../../src/core";
import type { PushLevel } from "./level";

export interface PushState extends GameState {
  entities: Entity[];
  playerId: number;
}

/**
 * Push puzzle: every action moves the player one cell; walking into a box
 * pushes it one cell further when the cell behind it is free. Solved when
 * every box sits on a goal.
 */
export const pushRules = defineRules<PushLevel, PushState>({
  setup(level) {
    const state: PushState = {
      map: level.map.map((row) => [...row]),
      entities: [],
      playerId: 0,
    };
    for (const goal of level.goals) {
      addEntity(state, { type: "goal", pos: goal.clone() });
    }
    for (const box of level.boxes) {
      addEntity(state, { type: "box", pos: box.clone() });
    }
    const player = addEntity(state, {
      type: "player",
      pos: level.player.clone(),
    });
    state.playerId = player.id;
    return state;
  },

  step(draft, action) {
    if (!isDirection(action)) return null;
    const player = entityById(draft, draft.playerId);
    if (!player) return null;

    const target = stepPos(player.pos, action);
    if (!isWalkable(draft.map, target)) return null;

    const boxes = entitiesOfType(draft, "box");
    const box = boxes.find((entity) => samePos(entity.pos, target));
    const deltas: Delta[] = [{ type: "move", id: player.id, to: target }];
    if (box) {
      const beyond = stepPos(target, action);
      if (!isWalkable(draft.map, beyond)) return null;
      if (boxes.some((entity) => samePos(entity.pos, beyond))) return null;
      box.pos = beyond;
      deltas.push({ type: "move", id: box.id, to: beyond });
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
