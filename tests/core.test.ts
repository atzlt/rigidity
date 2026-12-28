import { cloneDeep } from "lodash";
import { Point } from "pixi.js";
import { describe, expect, it } from "vitest";
import {
  add,
  addEntity,
  bfs,
  createSession,
  defineRules,
  DIRECTION_VECTOR,
  entitiesAt,
  entitiesOfType,
  entityById,
  findEntities,
  findEntity,
  gridHeight,
  gridWidth,
  isTransitionDelta,
  isUpdateDelta,
  isWalkable,
  maskToPoints,
  removeEntity,
  restoreSession,
  samePos,
  stepPos,
  toVec,
  type Direction,
  type Entity,
  type GameState,
} from "../src/core";

function pointEntity(id: number, x: number, y: number, extra: Record<string, unknown> = {}) {
  return { id, type: "thing", pos: new Point(x, y), ...extra };
}

describe("helpers", () => {
  it("provides direction vectors and fresh points", () => {
    expect(DIRECTION_VECTOR.up).toMatchObject({ x: 0, y: -1 });
    expect(toVec("right")).toMatchObject({ x: 1, y: 0 });
    expect(toVec("right")).not.toBe(DIRECTION_VECTOR.right);
    expect(DIRECTION_VECTOR.left).toMatchObject({ x: -1, y: 0 });
  });

  it("does basic point arithmetic and stepping", () => {
    const a = new Point(2, 3);
    expect(add(a, new Point(-1, 4))).toMatchObject({ x: 1, y: 7 });
    expect(stepPos(a, "left")).toMatchObject({ x: 1, y: 3 });
    expect(samePos(new Point(1, 1), new Point(1, 1))).toBe(true);
    expect(samePos(new Point(1, 1), new Point(1, 2))).toBe(false);
  });

  it("measures ragged grids and checks walkability", () => {
    const map = [[true, true, true], [true], [false, true]];
    expect(gridWidth(map)).toBe(3);
    expect(gridHeight(map)).toBe(3);
    expect(isWalkable(map, new Point(2, 0))).toBe(true);
    expect(isWalkable(map, new Point(1, 1))).toBe(false);
    expect(isWalkable(map, new Point(1, 2))).toBe(true);
    expect(isWalkable(map, new Point(-1, 0))).toBe(false);
    expect(isWalkable(map, new Point(0, 3))).toBe(false);
    expect(isWalkable(map, new Point(0.5, 0))).toBe(false);
  });

  it("converts masks to points", () => {
    const points = maskToPoints([
      [true, false],
      [false, true],
    ]);
    expect(points.map((p) => [p.x, p.y])).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it("finds shortest paths with bfs and honours filters", () => {
    const edges: Record<string, string[]> = {
      a: ["b", "c"],
      b: ["d"],
      c: ["d"],
      d: ["e"],
      e: [],
    };
    const result = bfs<string, string>({
      starts: ["a"],
      neighbours: (node) => edges[node],
      keyOf: (node) => node,
      filter: (node) => node !== "c",
    });
    expect(result.visited.get("e")).toBe("e");
    expect(result.found.has("c")).toBe(false);
    expect(result.path("e")).toEqual(["a", "b", "d", "e"]);
    expect(result.path("c")).toBeNull();
  });

  it("bfs earlyExit stops expansion but keeps found starts", () => {
    const result = bfs<number, number>({
      starts: [0],
      neighbours: (node) => [node + 1],
      keyOf: (node) => node,
      earlyExit: (node) => node === 2,
    });
    expect([...result.found.keys()].sort()).toEqual([0, 1, 2]);
    expect([...result.visited.keys()].sort()).toEqual([0, 1, 2]);
  });
});

describe("entities", () => {
  const state = {
    map: [[true]],
    entities: [
      pointEntity(1, 0, 0, { type: "box", heavy: true }),
      pointEntity(2, 1, 0, { type: "goal" }),
      pointEntity(3, 0, 1, { type: "box", heavy: false }),
    ] as Entity[],
  };

  it("queries by id, position, predicate, and type", () => {
    expect(entityById(state, 2)?.type).toBe("goal");
    expect(entitiesAt(state, new Point(0, 0)).map((e) => e.id)).toEqual([1]);
    expect(findEntity(state, (e) => e.type === "goal")?.id).toBe(2);
    expect(findEntities(state, (e) => e.type === "box").map((e) => e.id)).toEqual([1, 3]);
    const boxes = entitiesOfType(state, "box");
    expect(boxes.map((b) => b.id)).toEqual([1, 3]);
  });

  it("adds entities with fresh ids and removes by id", () => {
    const draft: GameState = {
      map: [[true]],
      entities: [pointEntity(5, 0, 0)],
    };
    const created = addEntity(draft, {
      type: "crate",
      pos: new Point(1, 1),
      weight: 3,
    });
    expect(created.id).toBe(6);
    expect(created.weight).toBe(3);
    expect(draft.entities).toHaveLength(2);
    const removed = removeEntity(draft, 5);
    expect(removed?.id).toBe(5);
    expect(removeEntity(draft, 99)).toBeUndefined();
    expect(draft.entities.map((e) => e.id)).toEqual([6]);
  });
});

type WalkerState = GameState & { playerId: number };

const walkerRules = defineRules<WalkerState, Direction>({
  step(draft, action) {
    const player = entityById(draft, draft.playerId)!;
    const next = stepPos(player.pos, action);
    if (!isWalkable(draft.map, next)) return null;
    player.pos = next;
    return [{ type: "transition", id: player.id, to: { pos: next.clone() } }];
  },
  isSolved(state) {
    const player = entityById(state, state.playerId)!;
    return player.pos.x === 2 && player.pos.y === 0;
  },
});

function walkerState(start = new Point(0, 0)): WalkerState {
  return {
    map: [
      [true, true, true],
      [true, false, true],
    ],
    entities: [{ id: 1, type: "player", pos: start.clone() }],
    playerId: 1,
  };
}

describe("Session", () => {
  it("dispatches accepted and rejected actions without corrupting state", () => {
    const session = createSession(walkerRules, walkerState());
    expect(session.status).toBe("unsolved");
    expect(session.state).toBe(session.initial);
    expect(session.history).toEqual([session.initial]);
    expect(session.state.entities[0].pos).toBeInstanceOf(Point);

    expect(session.dispatch("left")).toBeNull();
    expect(session.canUndo).toBe(false);
    expect(session.historyLength).toBe(0);

    const transition = session.dispatch("right")!;
    expect(transition.kind).toBe("step");
    expect(transition.action).toBe("right");
    expect(transition.deltas).toEqual([
      { type: "transition", id: 1, to: { pos: new Point(1, 0) } },
    ]);
    expect(transition.before.entities[0].pos).toMatchObject({ x: 0, y: 0 });
    expect(transition.after.entities[0].pos).toMatchObject({ x: 1, y: 0 });
    expect(transition.after.entities[0].pos).toBeInstanceOf(Point);
    expect(session.historyLength).toBe(1);
    expect(session.state).toBe(transition.after);
  });

  it("detects solved state and blocks further dispatches", () => {
    const session = createSession(walkerRules, walkerState());
    session.dispatch("right");
    const finishing = session.dispatch("right")!;
    expect(session.status).toBe("solved");
    expect(finishing.after.entities[0].pos).toMatchObject({ x: 2, y: 0 });
    expect(session.dispatch("left")).toBeNull();
    expect(session.historyLength).toBe(2);
  });

  it("undoes and re-evaluates solved status", () => {
    const session = createSession(walkerRules, walkerState());
    session.dispatch("right");
    session.dispatch("right");
    expect(session.status).toBe("solved");

    const undone = session.undo()!;
    expect(undone.kind).toBe("undo");
    expect(undone.deltas).toEqual([{ type: "transition", id: 1, to: { pos: new Point(1, 0) } }]);
    expect(isTransitionDelta(undone.deltas[0])).toBe(true);
    expect(session.status).toBe("unsolved");
    expect(session.state.entities[0].pos).toMatchObject({ x: 1, y: 0 });
    // The snapshot handed back still has live Point instances.
    expect(session.state.entities[0].pos).toBeInstanceOf(Point);
    expect(session.undo()).not.toBeNull();
    expect(session.undo()).toBeNull();
  });

  it("resets to initial state without clearing history", () => {
    const session = createSession(walkerRules, walkerState());
    session.dispatch("right");
    const reset = session.reset()!;
    expect(reset.kind).toBe("reset");
    expect(reset.before.entities[0].pos).toMatchObject({ x: 1, y: 0 });
    expect(reset.after.entities[0].pos).toMatchObject({ x: 0, y: 0 });
    expect(reset.deltas).toEqual([{ type: "transition", id: 1, to: { pos: new Point(0, 0) } }]);
    expect(session.canUndo).toBe(true);
    expect(session.state).not.toBe(session.initial);
    expect(session.state.entities[0].pos).not.toBe(session.initial.entities[0].pos);
    expect(session.state.entities[0].pos).toBeInstanceOf(Point);

    // The first undo reverses the reset; older history remains available.
    const undoReset = session.undo()!;
    expect(undoReset.after.entities[0].pos).toMatchObject({ x: 1, y: 0 });
    expect(undoReset.deltas).toEqual([{ type: "transition", id: 1, to: { pos: new Point(1, 0) } }]);
    expect(session.undo()!.after.entities[0].pos).toMatchObject({ x: 0, y: 0 });
    expect(session.undo()).toBeNull();
  });

  it("restores a saved history with its current state and undo stack", () => {
    const session = createSession(walkerRules, walkerState());
    session.dispatch("right");
    session.reset();
    const saved = cloneDeep(session.history);

    session.dispatch("right");
    session.dispatch("right");
    expect(session.status).toBe("solved");

    const restored = restoreSession(walkerRules, saved);
    expect(restored.state.entities[0].pos).toMatchObject({ x: 0, y: 0 });
    expect(restored.initial.entities[0].pos).toMatchObject({ x: 0, y: 0 });
    expect(restored.status).toBe("unsolved");
    expect(restored.historyLength).toBe(2);
    expect(restored.canUndo).toBe(true);

    restored.undo();
    expect(restored.state.entities[0].pos).toMatchObject({ x: 1, y: 0 });
    restored.undo();
    expect(restored.state.entities[0].pos).toMatchObject({ x: 0, y: 0 });
    expect(restored.canUndo).toBe(false);
    expect(saved).toHaveLength(3);
    expect(() => restoreSession(walkerRules, [])).toThrow("at least one state");
  });

  it("keeps unbounded history", () => {
    const session = createSession(walkerRules, walkerState());
    for (let i = 0; i < 600; i++) {
      expect(session.dispatch(i % 2 === 0 ? "right" : "left")).not.toBeNull();
    }
    expect(session.historyLength).toBe(600);
    for (let i = 0; i < 600; i++) expect(session.undo()).not.toBeNull();
    expect(session.undo()).toBeNull();
  });

  it("preserves rule-emitted deltas when different actions reach the same state", () => {
    const actionRules = defineRules<WalkerState, "walk" | "blink">({
      step(draft, action) {
        if (action !== "walk" && action !== "blink") return null;
        const player = entityById(draft, draft.playerId)!;
        player.pos = new Point(1, 0);
        return action === "walk"
          ? [{ type: "transition", id: player.id, to: { pos: player.pos } }]
          : [{ type: "blink", id: player.id }];
      },
      isSolved: () => false,
    });
    const initialState: WalkerState = {
      map: [[true, true]],
      entities: [{ id: 1, type: "player", pos: new Point(0, 0) }],
      playerId: 1,
    };
    const walking = createSession(actionRules, initialState);
    const blinking = createSession(actionRules, initialState);
    const walked = walking.dispatch("walk")!;
    const blinked = blinking.dispatch("blink")!;
    expect(walked.after).toEqual(blinked.after);
    expect(walked.deltas).toEqual([{ type: "transition", id: 1, to: { pos: new Point(1, 0) } }]);
    expect(blinked.deltas).toEqual([{ type: "blink", id: 1 }]);
    expect(isTransitionDelta(blinked.deltas[0])).toBe(false);
  });

  it("diffs all entity properties for undo and reset deltas", () => {
    interface PaintEntity extends Entity {
      opacity: number;
      color: number;
    }
    interface PaintState extends GameState {
      entities: PaintEntity[];
    }
    const paintRules = defineRules<PaintState, "dim">({
      step(draft, action) {
        if (action !== "dim") return null;
        const lamp = draft.entities[0];
        lamp.pos = new Point(1, 0);
        lamp.opacity = 0.4;
        lamp.color = 0x336699;
        draft.entities.push({
          id: 2,
          type: "haze",
          pos: new Point(0, 0),
          opacity: 0.8,
          color: 0x000000,
        });
        return [{ type: "fade", id: lamp.id, opacity: lamp.opacity }];
      },
      isSolved: () => false,
    });

    const expected = [
      { type: "transition", id: 1, to: { pos: new Point(0, 0) } },
      {
        type: "update",
        id: 1,
        changes: {
          opacity: { before: 0.4, after: 1 },
          color: { before: 0x336699, after: 0xffffff },
        },
      },
      { type: "despawn", id: 2 },
    ];

    const initialState: PaintState = {
      map: [[true]],
      entities: [{ id: 1, type: "lamp", pos: new Point(0, 0), opacity: 1, color: 0xffffff }],
    };
    const session = createSession(paintRules, initialState);
    session.dispatch("dim");
    const undone = session.undo()!;
    expect(undone.deltas).toEqual(expected);
    expect(isUpdateDelta(undone.deltas[1])).toBe(true);
    expect(isTransitionDelta(undone.deltas[1])).toBe(false);
    expect(session.state.entities).toHaveLength(1);
    expect(session.state.entities[0]).toMatchObject({
      pos: expect.objectContaining({ x: 0, y: 0 }),
      opacity: 1,
      color: 0xffffff,
    });

    session.dispatch("dim");
    const reset = session.reset()!;
    expect(reset.deltas).toEqual(expected);
    expect(session.state.entities).toHaveLength(1);
  });

  it("diffs entity additions and removals for undo and reset deltas", () => {
    const bagRules = defineRules<GameState, "summon" | "banish">({
      step(draft, action) {
        if (action === "summon") {
          draft.entities.push({ id: 2, type: "b", pos: new Point(0, 0) });
          return [{ type: "summon", id: 2 }];
        }
        if (action === "banish") {
          draft.entities = draft.entities.filter((entity) => entity.id !== 1);
          return [{ type: "banish", id: 1 }];
        }
        return null;
      },
      isSolved: () => false,
    });

    const initialState: GameState = {
      map: [[true]],
      entities: [{ id: 1, type: "a", pos: new Point(0, 0) }],
    };
    const session = createSession(bagRules, initialState);
    session.dispatch("summon");
    expect(session.undo()!.deltas).toEqual([{ type: "despawn", id: 2 }]);

    session.dispatch("banish");
    expect(session.undo()!.deltas).toEqual([{ type: "spawn", id: 1 }]);

    session.dispatch("banish");
    expect(session.reset()!.deltas).toEqual([{ type: "spawn", id: 1 }]);
  });

  it("diffs undo and reset even when step emits no deltas", () => {
    const bareRules = defineRules<WalkerState, "right">({
      step(draft, action) {
        if (action !== "right") return null;
        draft.entities[0].pos = new Point(1, 0);
        return [];
      },
      isSolved: () => false,
    });
    const initialState: WalkerState = {
      map: [[true, true]],
      entities: [{ id: 1, type: "player", pos: new Point(0, 0) }],
      playerId: 1,
    };
    const session = createSession(bareRules, initialState);
    session.dispatch("right");
    expect(session.undo()!.deltas).toEqual([
      { type: "transition", id: 1, to: { pos: new Point(0, 0) } },
    ]);
    session.dispatch("right");
    expect(session.reset()!.deltas).toEqual([
      { type: "transition", id: 1, to: { pos: new Point(0, 0) } },
    ]);
  });

  it("supports custom clone implementations", () => {
    let clones = 0;
    const custom = {
      ...walkerRules,
      clone: (state: WalkerState) => (clones++, structuredClone(state)),
    };
    const session = createSession(custom, walkerState());
    expect(clones).toBe(1);
    session.dispatch("right");
    expect(clones).toBe(2);
    session.undo();
    expect(clones).toBe(2);
    expect(session.reset()).not.toBeNull();
    expect(clones).toBe(3);
  });

  it("reports solved immediately when the initial state is already solved", () => {
    const session = createSession(walkerRules, walkerState(new Point(2, 0)));
    expect(session.status).toBe("solved");
    expect(session.dispatch("left")).toBeNull();
  });

  it("does not mutate states captured in earlier transitions", () => {
    const session = createSession(walkerRules, walkerState());
    const first = session.dispatch("right")!;
    const firstSnapshot = JSON.stringify(first.after);
    session.dispatch("right");
    session.dispatch("left");
    expect(JSON.stringify(first.after)).toBe(firstSnapshot);
    expect(first.after.entities[0].pos).toMatchObject({ x: 1, y: 0 });
  });
});
