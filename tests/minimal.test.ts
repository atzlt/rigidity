import { Point } from "pixi.js";
import { describe, expect, it } from "vitest";
import { createSession, entitiesOfType, entityById, samePos, type Direction } from "../src/core";
import {
  parseLevel,
  pushFormat,
  starterLevelText,
  type PushState,
} from "../examples/minimal/level";
import { pushRules } from "../examples/minimal/rules";

function initialPushState(text = starterLevelText): PushState {
  return pushFormat.parse(text);
}

describe("minimal level format", () => {
  it("parses the starter level into an initial game state", () => {
    const state = initialPushState();
    expect(state.map).toHaveLength(4);
    expect(state.map[0]).toEqual([false, false, false, false, false, false]);
    expect(state.map[1]).toEqual([false, true, true, true, true, false]);
    expect(entityById(state, state.playerId)?.pos).toMatchObject({ x: 2, y: 1 });
    expect(entitiesOfType(state, "box").map((entity) => [entity.pos.x, entity.pos.y])).toEqual([
      [3, 1],
      [3, 2],
    ]);
    expect(entitiesOfType(state, "goal").map((entity) => [entity.pos.x, entity.pos.y])).toEqual([
      [4, 1],
      [4, 2],
    ]);
  });

  it("parses combined tiles (+, *) and ragged maps", () => {
    const state = parseLevel("+*\nG");
    expect(entityById(state, state.playerId)?.pos).toMatchObject({ x: 0, y: 0 });
    const boxes = entitiesOfType(state, "box");
    expect(boxes).toHaveLength(1);
    expect(boxes[0].pos).toMatchObject({ x: 1, y: 0 });
    expect(entitiesOfType(state, "goal").map((goal) => [goal.pos.x, goal.pos.y])).toEqual([
      [0, 0],
      [1, 0],
      [0, 1],
    ]);
    expect(state.map).toEqual([[true, true], [true]]);
    expect(parseLevel("####\n@$G\n###").map).toEqual([
      [false, false, false, false],
      [true, true, true],
      [false, false, false],
    ]);
  });

  it("reports parse errors with useful messages", () => {
    expect(() => parseLevel("")).toThrow("Level is empty");
    expect(() => parseLevel("  \n\n")).toThrow("Level is empty");
    expect(() => parseLevel("@$G\n#X#")).toThrow('Unknown tile "X" at 1,1');
    expect(() => parseLevel("$G")).toThrow("Level needs a player (@ or +)");
    expect(() => parseLevel("@$G@")).toThrow("Level has two players");
  });
});

describe("minimal push rules", () => {
  it("builds state with goals, boxes, and one player", () => {
    const state = initialPushState();
    expect(state.entities.map((entity) => entity.type)).toEqual([
      "player",
      "box",
      "goal",
      "box",
      "goal",
    ]);
    expect(new Set(state.entities.map((entity) => entity.id)).size).toBe(5);
    expect(entityById(state, state.playerId)?.type).toBe("player");
    expect(state.map).toEqual(initialPushState().map);
    expect(state.map).not.toBe(initialPushState().map);
  });

  it("moves the player and rejects walls", () => {
    const state = initialPushState();
    const player = entityById(state, state.playerId)!;
    const start = player.pos.clone();

    expect(pushRules.step(state, "left")).toEqual([
      { type: "transition", id: player.id, to: { pos: new Point(1, 1) } },
      { type: "bump", id: player.id },
    ]);
    expect(player.pos).toMatchObject({ x: 1, y: 1 });
    expect(player.pos).not.toBe(start);

    expect(pushRules.step(state, "up")).toBeNull();
    expect(player.pos).toMatchObject({ x: 1, y: 1 });
  });

  it("pushes a box when the cell beyond is free and rejects blocked pushes", () => {
    const state = initialPushState();
    const player = entityById(state, state.playerId)!;
    const boxes = entitiesOfType(state, "box");

    expect(pushRules.step(state, "right")).toEqual([
      { type: "transition", id: player.id, to: { pos: new Point(3, 1) } },
      { type: "bump", id: player.id },
      { type: "transition", id: boxes[0].id, to: { pos: new Point(4, 1) } },
      { type: "bump", id: boxes[0].id },
    ]);
    expect(player.pos).toMatchObject({ x: 3, y: 1 });
    expect(boxes[0].pos).toMatchObject({ x: 4, y: 1 });
    expect(boxes[0]).toMatchObject({ glow: 1 });

    // The wall behind the goal blocks pushing the box further.
    expect(pushRules.step(state, "right")).toBeNull();
    expect(player.pos).toMatchObject({ x: 3, y: 1 });
    expect(boxes[0].pos).toMatchObject({ x: 4, y: 1 });
  });

  it("rejects pushing two boxes in a line", () => {
    const state = parseLevel("#######\n#@$$GG#\n#######");
    expect(pushRules.step(state, "right")).toBeNull();
    expect(entityById(state, state.playerId)!.pos).toMatchObject({
      x: 1,
      y: 1,
    });
  });

  it("detects solved only when every box is on a goal", () => {
    const state = initialPushState();
    expect(pushRules.isSolved(state)).toBe(false);
    const actions: Direction[] = ["right", "left", "down", "right"];
    for (const action of actions) {
      expect(pushRules.step(state, action)).not.toBeNull();
    }
    const boxes = entitiesOfType(state, "box");
    const goals = entitiesOfType(state, "goal");
    for (const box of boxes) {
      expect(goals.some((goal) => samePos(goal.pos, box.pos))).toBe(true);
    }
    expect(pushRules.isSolved(state)).toBe(true);
  });

  it("runs a full solve through the session with undo and reset", () => {
    const session = createSession(pushRules, pushFormat.parse(starterLevelText));
    expect(session.dispatch("up")).toBeNull();
    expect(session.dispatch("right")).not.toBeNull();
    expect(session.dispatch("left")).not.toBeNull();
    expect(session.dispatch("down")).not.toBeNull();
    expect(session.status).toBe("unsolved");

    const last = session.dispatch("right")!;
    expect(session.status).toBe("solved");
    expect(last.deltas.map((delta) => delta.type)).toEqual([
      "transition",
      "bump",
      "transition",
      "bump",
    ]);
    expect(new Set(last.deltas.map((delta) => delta.id))).toEqual(
      new Set([session.state.playerId, entitiesOfType(session.state, "box")[1].id]),
    );
    expect(session.dispatch("left")).toBeNull();

    const undone = session.undo()!;
    expect(session.status).toBe("unsolved");
    expect(undone.deltas.map((delta) => delta.type)).toEqual([
      "transition",
      "transition",
      "update",
    ]);

    const reset = session.reset()!;
    expect(reset.after).toEqual(session.initial);
    expect(session.state).not.toBe(session.initial);
    expect(session.canUndo).toBe(true);
    expect(entityById(session.state, session.state.playerId)!.pos).toMatchObject({ x: 2, y: 1 });
  });
});
