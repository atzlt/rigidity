import { Point } from "pixi.js";
import { describe, expect, it } from "vitest";
import { createSession, entitiesOfType, entityById, samePos } from "../src/core";
import {
  parsePushLevel,
  pushFormat,
  starterLevelText,
  stringifyPushLevel,
} from "../examples/minimal/level";
import { pushRules } from "../examples/minimal/rules";

describe("minimal level format", () => {
  it("parses the starter level", () => {
    const level = pushFormat.parse(starterLevelText);
    expect(level.map).toHaveLength(4);
    expect(level.map[0]).toEqual([false, false, false, false, false, false]);
    expect(level.map[1]).toEqual([false, true, true, true, true, false]);
    expect(level.player).toMatchObject({ x: 2, y: 1 });
    expect(level.boxes.map((p) => [p.x, p.y])).toEqual([
      [3, 1],
      [3, 2],
    ]);
    expect(level.goals.map((p) => [p.x, p.y])).toEqual([
      [4, 1],
      [4, 2],
    ]);
  });

  it("parses combined tiles (+, *) and ragged maps", () => {
    const level = parsePushLevel("+*\nG ");
    expect(level.player).toMatchObject({ x: 0, y: 0 });
    expect(level.boxes).toHaveLength(1);
    expect(level.boxes[0]).toMatchObject({ x: 1, y: 0 });
    expect(level.goals.map((g) => [g.x, g.y])).toEqual([
      [0, 0],
      [1, 0],
      [0, 1],
    ]);
    expect(level.map).toEqual([
      [true, true],
      [true, true],
    ]);
    // Missing characters beyond a short row are outside the map, not floor.
    const ragged = parsePushLevel("@$G\n###");
    expect(ragged.map[0]).toEqual([true, true, true]);
    expect(parsePushLevel("####\n@$G\n###").map).toEqual([
      [false, false, false, false],
      [true, true, true],
      [false, false, false],
    ]);
  });

  it("round-trips through stringify", () => {
    const level = parsePushLevel(starterLevelText);
    const text = stringifyPushLevel(level);
    expect(parsePushLevel(text)).toEqual(level);
    expect(text).toBe(starterLevelText);
  });

  it("reports parse errors with useful messages", () => {
    expect(() => parsePushLevel("")).toThrow("Level is empty");
    expect(() => parsePushLevel("  \n\n")).toThrow("Level is empty");
    expect(() => parsePushLevel("@$G\n#X#")).toThrow('unknown tile "X"');
    expect(() => parsePushLevel("$G")).toThrow("exactly one player");
    expect(() => parsePushLevel("@$G@")).toThrow("exactly one player");
    expect(() => parsePushLevel("@GG")).toThrow("at least one box");
    expect(() => parsePushLevel("@$")).toThrow("at least one goal");
  });
});

describe("minimal push rules", () => {
  function setup(text = starterLevelText) {
    return pushRules.setup(pushFormat.parse(text));
  }

  it("builds state with goals, boxes, and one player", () => {
    const state = setup();
    expect(state.entities.map((e) => e.type)).toEqual(["goal", "goal", "box", "box", "player"]);
    expect(new Set(state.entities.map((e) => e.id)).size).toBe(5);
    expect(entityById(state, state.playerId)?.type).toBe("player");
    expect(state.map).toEqual(setup().map);
    expect(state.map).not.toBe(setup().map);
  });

  it("moves the player, rejects walls and unknown actions", () => {
    const state = setup();
    const player = entityById(state, state.playerId)!;
    const start = player.pos.clone();

    expect(pushRules.step(state, "left")).toEqual([
      { type: "move", id: player.id, to: new Point(1, 1) },
    ]);
    expect(player.pos).toMatchObject({ x: 1, y: 1 });
    expect(player.pos).not.toBe(start);

    expect(pushRules.step(state, "jump")).toBeNull();
    expect(pushRules.step(state, "up")).toBeNull();
    expect(player.pos).toMatchObject({ x: 1, y: 1 });
  });

  it("pushes a box when the cell beyond is free and rejects blocked pushes", () => {
    const state = setup();
    const player = entityById(state, state.playerId)!;
    const boxes = entitiesOfType(state, "box");

    expect(pushRules.step(state, "right")).toEqual([
      { type: "move", id: player.id, to: new Point(3, 1) },
      { type: "move", id: boxes[0].id, to: new Point(4, 1) },
    ]);
    expect(player.pos).toMatchObject({ x: 3, y: 1 });
    expect(boxes[0].pos).toMatchObject({ x: 4, y: 1 });

    // The wall behind the goal blocks pushing the box further.
    expect(pushRules.step(state, "right")).toBeNull();
    expect(player.pos).toMatchObject({ x: 3, y: 1 });
    expect(boxes[0].pos).toMatchObject({ x: 4, y: 1 });
  });

  it("rejects pushing two boxes in a line", () => {
    const level = parsePushLevel("#######\n#@$$GG#\n#######");
    const state = pushRules.setup(level);
    expect(pushRules.step(state, "right")).toBeNull();
    expect(entityById(state, state.playerId)!.pos).toMatchObject({
      x: 1,
      y: 1,
    });
  });

  it("detects solved only when every box is on a goal", () => {
    const state = setup();
    expect(pushRules.isSolved(state)).toBe(false);
    for (const action of ["right", "left", "down", "right"]) {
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
    expect(last.deltas.map((delta) => delta.type)).toEqual(["move", "move"]);
    expect(last.deltas.map((delta) => delta.id).sort()).toEqual([4, 5]);
    expect(session.dispatch("left")).toBeNull();

    const undone = session.undo()!;
    expect(session.status).toBe("unsolved");
    expect(undone.deltas.map((delta) => delta.type)).toEqual(["move", "move"]);

    const reset = session.reset()!;
    expect(reset.after).toEqual(session.initial);
    expect(session.state).not.toBe(session.initial);
    expect(session.canUndo).toBe(true);
    expect(entityById(session.state, session.state.playerId)!.pos).toMatchObject({ x: 2, y: 1 });
  });
});
