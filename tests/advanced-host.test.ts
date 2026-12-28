// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSession, restoreSession } from "../src/core";
import type { Game, GameHandle, GameRuntime, PlayOptions } from "../src/pixi";

vi.mock("../src/pixi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/pixi")>();
  return { ...actual, play: vi.fn() };
});

import { play } from "../src/pixi";
import { AdvancedGame } from "../examples/advanced/game";
import type { AdvancedAction, LevelState } from "../examples/advanced/level";

interface FakeMount {
  state: LevelState;
  animated: boolean;
  handle: GameHandle<LevelState, AdvancedAction>;
}

const mounts: FakeMount[] = [];
const events: string[] = [];

function playerPos(state: LevelState): { x: number; y: number } {
  const player = state.entities.find((entity) => entity.type === "player")!;
  return { x: player.pos.x, y: player.pos.y };
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 20));
}

beforeEach(() => {
  mounts.length = 0;
  events.length = 0;
  vi.mocked(play).mockReset();
  const fakePlay = async (
    definition: Game<LevelState, AdvancedAction>,
    initialState: LevelState,
    options?: PlayOptions<LevelState, AdvancedAction>,
  ): Promise<GameHandle<LevelState, AdvancedAction>> => {
    const session = options?.history
      ? restoreSession(definition.rules, options.history)
      : createSession(definition.rules, initialState);
    const handle = {
      app: {} as GameHandle<LevelState, AdvancedAction>["app"],
      session,
      runtime: null as unknown as GameRuntime<LevelState, AdvancedAction>,
      async destroy() {
        events.push("destroy");
      },
    } as GameHandle<LevelState, AdvancedAction>;
    const announce = (transition: ReturnType<typeof session.dispatch>) => {
      if (transition) {
        setTimeout(() => {
          void options?.hooks?.transition?.(transition, { session, runtime });
        }, 0);
      }
    };
    const runtime = {
      dispatch(action: AdvancedAction) {
        const transition = session.dispatch(action);
        if (transition) {
          setTimeout(() => {
            void options?.hooks?.transition?.(transition, { session, runtime });
          }, 0);
        }
        return transition;
      },
      undo() {
        const transition = session.undo();
        announce(transition);
        return transition;
      },
      reset() {
        const transition = session.reset();
        announce(transition);
        return transition;
      },
      async quit() {
        events.push("quit");
      },
    } as unknown as GameRuntime<LevelState, AdvancedAction>;
    handle.runtime = runtime;
    events.push("mount");
    mounts.push({
      state: initialState,
      animated: definition.presentation.lifecycle !== undefined,
      handle,
    });
    return handle;
  };
  vi.mocked(play).mockImplementation(fakePlay as never);
});

describe("advanced game host", () => {
  it("preserves each level's local history across portal checkpoints", async () => {
    const levels: number[] = [];
    const host = new AdvancedGame({
      container: document.createElement("div"),
      onLevel: (levelId) => levels.push(levelId),
    });

    await host.start();
    expect(levels).toEqual([0]);
    const l1 = mounts[0].handle.session;
    expect(playerPos(l1.state)).toEqual({ x: 3, y: 3 });
    expect(mounts[0].animated).toBe(true);

    host.move("up");
    await settle();
    expect(playerPos(l1.state)).toEqual({ x: 3, y: 2 });
    host.move("down");
    await settle();
    expect(playerPos(l1.state)).toEqual({ x: 3, y: 3 });
    expect(l1.historyLength).toBe(2);

    host.move("right");
    // Controls issued immediately after the portal step belong to no level:
    // the crossing is already committed and must not be interrupted.
    host.reset();
    host.undo();
    host.move("left");
    expect(playerPos(l1.state)).toEqual({ x: 4, y: 3 });
    expect(l1.historyLength).toBe(3);

    await settle();
    expect(levels).toEqual([0, 1]);
    expect(playerPos(l1.state)).toEqual({ x: 4, y: 3 });
    expect(mounts[1].animated).toBe(true);
    expect(events).toEqual(["mount", "destroy", "mount"]);

    const l2 = mounts[1].handle.session;
    expect(playerPos(l2.state)).toEqual({ x: 1, y: 1 });
    host.move("down");
    await settle();
    expect(playerPos(l2.state)).toEqual({ x: 1, y: 2 });

    host.reset();
    await settle();
    expect(playerPos(l2.state)).toEqual({ x: 1, y: 1 });
    expect(l2.canUndo).toBe(true);
    expect(mounts).toHaveLength(2);

    host.undo();
    await settle();
    expect(playerPos(l2.state)).toEqual({ x: 1, y: 2 });

    host.undo();
    await settle();
    expect(playerPos(l2.state)).toEqual({ x: 1, y: 1 });
    expect(l2.canUndo).toBe(false);
    expect(mounts).toHaveLength(2);

    host.undo();
    await settle();
    expect(levels).toEqual([0, 1, 0]);
    expect(mounts).toHaveLength(3);
    expect(mounts[2].animated).toBe(true);
    expect(events).toEqual(["mount", "destroy", "mount", "destroy", "mount"]);

    const restored = mounts[2].handle.session;
    expect(playerPos(restored.state)).toEqual({ x: 3, y: 3 });
    expect(playerPos(restored.initial)).toEqual({ x: 3, y: 3 });
    expect(restored.historyLength).toBe(2);
    expect(restored.canUndo).toBe(true);

    host.reset();
    await settle();
    expect(playerPos(restored.state)).toEqual({ x: 3, y: 3 });
    expect(restored.historyLength).toBe(3);
    expect(mounts).toHaveLength(3);

    host.undo();
    await settle();
    expect(playerPos(restored.state)).toEqual({ x: 3, y: 3 });
    expect(restored.historyLength).toBe(2);
    host.undo();
    await settle();
    expect(playerPos(restored.state)).toEqual({ x: 3, y: 2 });
    expect(restored.historyLength).toBe(1);
    host.undo();
    await settle();
    expect(playerPos(restored.state)).toEqual({ x: 3, y: 3 });
    expect(restored.canUndo).toBe(false);
    expect(mounts).toHaveLength(3);

    await host.quit();
    expect(events.at(-1)).toBe("quit");
  });

  it("undoes and resets within the active level without remounting", async () => {
    const host = new AdvancedGame({ container: document.createElement("div") });
    await host.start();
    const active = mounts[0];

    host.move("up");
    await settle();
    expect(playerPos(active.handle.session.state)).toEqual({ x: 3, y: 2 });

    host.undo();
    await settle();
    expect(playerPos(active.handle.session.state)).toEqual({ x: 3, y: 3 });
    expect(mounts).toHaveLength(1);
    expect(events).toEqual(["mount"]);

    host.move("up");
    host.move("up");
    await settle();
    expect(playerPos(active.handle.session.state)).toEqual({ x: 3, y: 1 });

    host.reset();
    await settle();
    expect(playerPos(active.handle.session.state)).toEqual({ x: 3, y: 3 });
    expect(mounts).toHaveLength(1);

    host.undo();
    await settle();
    expect(playerPos(active.handle.session.state)).toEqual({ x: 3, y: 1 });
    expect(mounts).toHaveLength(1);
    expect(events).toEqual(["mount"]);
  });
});
