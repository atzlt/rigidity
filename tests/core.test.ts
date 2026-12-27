import { Point } from "pixi.js";
import { describe, expect, it } from "vitest";
import {
  add,
  addEntity,
  bfs,
  createSession,
  defineRules,
  diffEntities,
  DIRECTION_VECTOR,
  entitiesAt,
  entitiesOfType,
  entityById,
  findEntities,
  findEntity,
  gridHeight,
  gridWidth,
  isDirection,
  isWalkable,
  maskToPoints,
  removeEntity,
  samePos,
  stepPos,
  toVec,
  type Entity,
  type GameState,
} from "../src/core";

function pointEntity(id: number, x: number, y: number, extra: Record<string, unknown> = {}) {
  return { id, type: "thing", pos: new Point(x, y), ...extra };
}

describe("geometry", () => {
  it("provides direction vectors and fresh points", () => {
    expect(DIRECTION_VECTOR.up).toMatchObject({ x: 0, y: -1 });
    expect(toVec("right")).toMatchObject({ x: 1, y: 0 });
    expect(toVec("right")).not.toBe(DIRECTION_VECTOR.right);
    expect(isDirection("up")).toBe(true);
    expect(isDirection("north")).toBe(false);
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

describe("diffEntities", () => {
  it("reports added, removed, moved, and updated entities", () => {
    const before = [
      pointEntity(1, 0, 0),
      pointEntity(2, 0, 0, { open: false }),
      pointEntity(3, 1, 1, { open: false }),
      pointEntity(4, 2, 2),
    ];
    const after = [
      pointEntity(1, 0, 0),
      pointEntity(2, 1, 0, { open: true }),
      pointEntity(3, 1, 1, { open: true }),
    ];
    const diff = diffEntities(before, after);
    expect(diff.added).toEqual([]);
    expect(diff.removed.map((e) => e.id)).toEqual([4]);
    expect(diff.moved.map(({ before, after }) => [before.id, after.pos.x, after.pos.y])).toEqual([
      [2, 1, 0],
    ]);
    expect(diff.updated.map((e) => e.id)).toEqual([2, 3]);
  });

  it("reports a moved entity as moved only when no other field changed", () => {
    const diff = diffEntities([pointEntity(1, 0, 0)], [pointEntity(1, 0, 1)]);
    expect(diff.moved).toHaveLength(1);
    expect(diff.updated).toHaveLength(0);
  });

  it("reports spawns and despawns", () => {
    const diff = diffEntities([], [pointEntity(1, 0, 0)]);
    expect(diff.added.map((e) => e.id)).toEqual([1]);
    expect(diff.removed).toEqual([]);
  });
});

interface WalkerLevel {
  map: boolean[][];
  start: Point;
  target: Point;
}

type WalkerState = GameState & { playerId: number };

const walkerRules = defineRules<WalkerLevel, WalkerState>({
  setup(level) {
    const player = addEntity(
      { map: level.map, entities: [] as Entity[] },
      { type: "player", pos: level.start.clone() },
    );
    return { map: level.map, entities: [player], playerId: player.id };
  },
  step(draft, action) {
    if (!isDirection(action)) return null;
    const player = entityById(draft, draft.playerId)!;
    const next = stepPos(player.pos, action);
    if (!isWalkable(draft.map, next)) return null;
    player.pos = next;
    return [{ type: "moved", id: player.id, to: next.clone() }];
  },
  isSolved(state) {
    const player = entityById(state, state.playerId)!;
    return player.pos.x === 2 && player.pos.y === 0;
  },
});

function walkerLevel(): WalkerLevel {
  return {
    map: [
      [true, true, true],
      [true, false, true],
    ],
    start: new Point(0, 0),
    target: new Point(2, 0),
  };
}

describe("Session", () => {
  it("dispatches accepted and rejected actions without corrupting state", () => {
    const session = createSession(walkerRules, walkerLevel());
    expect(session.status).toBe("unsolved");
    expect(session.state).not.toBe(session.initial);
    expect(session.state.entities[0].pos).toBeInstanceOf(Point);

    expect(session.dispatch("left")).toBeNull();
    expect(session.canUndo).toBe(false);
    expect(session.historyLength).toBe(0);

    const transition = session.dispatch("right")!;
    expect(transition.kind).toBe("step");
    expect(transition.action).toBe("right");
    expect(transition.events).toEqual([{ type: "moved", id: 1, to: new Point(1, 0) }]);
    expect(transition.diff.moved).toHaveLength(1);
    expect(transition.before.entities[0].pos).toMatchObject({ x: 0, y: 0 });
    expect(transition.after.entities[0].pos).toMatchObject({ x: 1, y: 0 });
    expect(transition.after.entities[0].pos).toBeInstanceOf(Point);
    expect(session.historyLength).toBe(1);
    expect(session.state).toBe(transition.after);
  });

  it("detects solved state and blocks further dispatches", () => {
    const session = createSession(walkerRules, walkerLevel());
    session.dispatch("right");
    const finishing = session.dispatch("right")!;
    expect(session.status).toBe("solved");
    expect(finishing.after.entities[0].pos).toMatchObject({ x: 2, y: 0 });
    expect(session.dispatch("left")).toBeNull();
    expect(session.historyLength).toBe(2);
  });

  it("undoes and re-evaluates solved status", () => {
    const session = createSession(walkerRules, walkerLevel());
    session.dispatch("right");
    session.dispatch("right");
    expect(session.status).toBe("solved");

    const undone = session.undo()!;
    expect(undone.kind).toBe("undo");
    expect(undone.events).toEqual([]);
    expect(session.status).toBe("unsolved");
    expect(session.state.entities[0].pos).toMatchObject({ x: 1, y: 0 });
    expect(undone.diff.moved).toHaveLength(1);
    // The snapshot handed back still has live Point instances.
    expect(session.state.entities[0].pos).toBeInstanceOf(Point);
    expect(session.undo()).not.toBeNull();
    expect(session.undo()).toBeNull();
  });

  it("resets to initial state and clears history by default", () => {
    const session = createSession(walkerRules, walkerLevel());
    session.dispatch("right");
    const reset = session.reset()!;
    expect(reset.kind).toBe("reset");
    expect(reset.before.entities[0].pos).toMatchObject({ x: 1, y: 0 });
    expect(reset.after.entities[0].pos).toMatchObject({ x: 0, y: 0 });
    expect(session.canUndo).toBe(false);
    expect(session.state).not.toBe(session.initial);
    expect(session.state.entities[0].pos).not.toBe(session.initial.entities[0].pos);
    expect(session.state.entities[0].pos).toBeInstanceOf(Point);
  });

  it("can keep history across resets and cap history length", () => {
    const keep = createSession(walkerRules, walkerLevel(), {
      clearHistoryOnReset: false,
    });
    keep.dispatch("right");
    keep.dispatch("left");
    keep.reset();
    expect(keep.canUndo).toBe(true);
    // First undo reverses the reset; the next reaches back into pre-reset history.
    expect(keep.undo()!.after.entities[0].pos).toMatchObject({ x: 0, y: 0 });
    expect(keep.undo()!.after.entities[0].pos).toMatchObject({ x: 1, y: 0 });

    const capped = createSession(walkerRules, walkerLevel(), { maxHistory: 2 });
    capped.dispatch("right");
    capped.dispatch("left");
    capped.dispatch("right");
    expect(capped.historyLength).toBe(2);
    capped.undo();
    capped.undo();
    expect(capped.undo()).toBeNull();
  });

  it("makes reset undoable when history is kept across resets", () => {
    const session = createSession(walkerRules, walkerLevel(), {
      clearHistoryOnReset: false,
    });
    session.dispatch("right");
    expect(session.state.entities[0].pos).toMatchObject({ x: 1, y: 0 });
    session.reset();
    expect(session.state.entities[0].pos).toMatchObject({ x: 0, y: 0 });
    const undo = session.undo();
    expect(undo).not.toBeNull();
    expect(undo!.after.entities[0].pos).toMatchObject({ x: 1, y: 0 });
    expect(session.state.entities[0].pos).toMatchObject({ x: 1, y: 0 });
  });

  it("supports disabling history and custom clone implementations", () => {
    const noHistory = createSession(walkerRules, walkerLevel(), {
      history: false,
    });
    expect(noHistory.dispatch("right")).not.toBeNull();
    expect(noHistory.canUndo).toBe(false);
    expect(noHistory.undo()).toBeNull();

    let clones = 0;
    const custom = {
      ...walkerRules,
      clone: (state: WalkerState) => (clones++, structuredClone(state)),
    };
    const session = createSession(custom, walkerLevel());
    expect(clones).toBe(1);
    session.dispatch("right");
    expect(clones).toBe(2);
    session.undo();
    expect(clones).toBe(2);
    expect(session.reset()).not.toBeNull();
    expect(clones).toBe(3);
  });

  it("reports solved immediately when the initial level is already solved", () => {
    const level = walkerLevel();
    level.start = new Point(2, 0);
    const session = createSession(walkerRules, level);
    expect(session.status).toBe("solved");
    expect(session.dispatch("left")).toBeNull();
  });

  it("does not mutate states captured in earlier transitions", () => {
    const session = createSession(walkerRules, walkerLevel());
    const first = session.dispatch("right")!;
    const firstSnapshot = JSON.stringify(first.after);
    session.dispatch("right");
    session.dispatch("left");
    expect(JSON.stringify(first.after)).toBe(firstSnapshot);
    expect(first.after.entities[0].pos).toMatchObject({ x: 1, y: 0 });
  });
});
