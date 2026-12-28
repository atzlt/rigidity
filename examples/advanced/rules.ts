import type { Delta } from "../../src/core";
import {
  defineRules,
  entitiesOfType,
  entityById,
  isWalkable,
  samePos,
  stepPos,
} from "../../src/core";
import type { AdvancedAction, LevelState, PortalEntity } from "./level";

export interface PortalDelta extends Delta {
  type: "portal";
  id: number;
  toLevel: number;
}

export const advancedRules = defineRules<LevelState, AdvancedAction>({
  step(draft, action) {
    const player = entityById(draft, draft.playerId);
    if (!player) return null;

    const target = stepPos(player.pos, action);
    if (!isWalkable(draft.map, target)) return null;

    player.pos = target;
    const deltas: Delta[] = [{ type: "transition", id: player.id, to: { pos: target } }];

    const portal = (entitiesOfType(draft, "portal") as PortalEntity[]).find((entity) =>
      samePos(entity.pos, target),
    );
    if (portal) {
      const portalDelta: PortalDelta = { type: "portal", id: player.id, toLevel: portal.toLevel };
      deltas.push(portalDelta);
    }
    return deltas;
  },

  isSolved() {
    return false;
  },
});
