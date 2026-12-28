// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameState } from "../src/core";

vi.mock("pixi.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("pixi.js")>();
  class FakeApplication {
    stage = new actual.Container();
    canvas = document.createElement("canvas");
    screen = { width: 800, height: 600 };
    async init() {}
    destroy() {}
  }
  return { ...actual, Application: FakeApplication };
});

import { createSession, defineRules } from "../src/core";
import { GameRuntime, play, type Game } from "../src/pixi";

interface CountState extends GameState {
  count: number;
}

const rules = defineRules<CountState, "inc">({
  step(draft) {
    draft.count += 1;
    return [];
  },
  isSolved: () => false,
});

const game: Game<CountState, "inc"> = { rules, presentation: {} };

function initialState(): CountState {
  return { map: [[true]], entities: [], count: 0 };
}

describe("play", () => {
  beforeEach(() => {
    vi.spyOn(GameRuntime.prototype, "mount").mockResolvedValue();
    vi.spyOn(GameRuntime.prototype, "unmount").mockResolvedValue();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("restores a session from supplied history", async () => {
    const original = createSession(rules, initialState());
    original.dispatch("inc");
    original.dispatch("inc");
    const saved = [...original.history];

    const handle = await play(game, saved[0], {
      history: saved,
      container: document.createElement("div"),
    });

    expect(handle.session.history).toEqual(saved);
    expect(handle.session.state.count).toBe(2);
    expect(handle.session.historyLength).toBe(2);
    expect(handle.session.canUndo).toBe(true);
    expect(handle.runtime.state).toBe(handle.session.state);

    handle.session.undo();
    expect(handle.session.state.count).toBe(1);
    await handle.destroy();
  });
});
