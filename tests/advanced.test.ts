import { describe, expect, it } from "vitest";
import { createSession, entityById, stepPos } from "../src/core";
import {
  createLevelState,
  LEVELS,
  type AdvancedAction,
  type PortalEntity,
} from "../examples/advanced/level";
import { advancedRules, type PortalDelta } from "../examples/advanced/rules";

describe("advanced example", () => {
  it("creates separate, fresh initial states for each level", () => {
    const first = createLevelState(0);
    const second = createLevelState(1);
    expect(first).not.toBe(second);
    expect(first.colors[1][1]).not.toBe(0);
    expect(first.map[1][1]).toBe(true);
    expect(first.map[0][0]).toBe(false);
    expect(second.map[1][1]).toBe(true);

    first.map[1][1] = false;
    expect(createLevelState(0).map[1][1]).toBe(true);

    const portal0 = first.entities.find((entity) => entity.type === "portal") as PortalEntity;
    const portal1 = second.entities.find((entity) => entity.type === "portal") as PortalEntity;
    expect(portal0.toLevel).toBe(1);
    expect(portal1.toLevel).toBe(0);
    expect(LEVELS).toHaveLength(2);
  });

  it("moves the player and changes the current cell color", () => {
    const state = createLevelState(0);
    const player = entityById(state, state.playerId)!;
    const beforeColor = state.colors[player.pos.y][player.pos.x];
    expect(advancedRules.step(state, "up")).not.toBeNull();
    const target = stepPos(player.pos, "up");
    expect(advancedRules.step(state, "up")).toEqual([
      { type: "transition", id: player.id, to: { pos: target } },
    ]);
    expect(player.pos).toMatchObject(target);
    const afterColor = state.colors[player.pos.y][player.pos.x];
    expect(afterColor).not.toBe(beforeColor);
  });

  it("reports a portal crossing as a delta without changing another level", () => {
    const state = createLevelState(0);
    const other = createLevelState(1);
    const otherBefore = JSON.stringify(other);
    const player = entityById(state, state.playerId)!;
    const target = stepPos(player.pos, "right");

    const deltas = advancedRules.step(state, "right")!;
    expect(deltas[0]).toEqual({ type: "transition", id: player.id, to: { pos: target } });
    const portal = deltas.find((delta) => delta.type === "portal") as PortalDelta;
    expect(portal).toEqual({ type: "portal", id: player.id, toLevel: 1 });
    expect(player.pos).toMatchObject(target);
    expect(JSON.stringify(other)).toBe(otherBefore);
  });

  it("runs a level session with ordinary undo and accepted moves", () => {
    const session = createSession(advancedRules, createLevelState(0));
    const player = entityById(session.state, session.state.playerId)!;
    const start = player.pos.clone();
    session.dispatch("right");
    expect(session.state.entities.find((entity) => entity.type === "player")!.pos).toMatchObject(
      stepPos(start, "right"),
    );
    session.undo();
    expect(entityById(session.state, session.state.playerId)!.pos).toMatchObject(start);
    expect(session.dispatch("right" as AdvancedAction)).not.toBeNull();
  });
});
