// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Direction } from "../src/core";
import { pushFormat, starterLevelText } from "../examples/minimal/level";
import { pushPresentation } from "../examples/minimal/presentation";
import { pushRules } from "../examples/minimal/rules";
import type { PushState } from "../examples/minimal/level";
import type { Game } from "../src/pixi";
import { mountWorkbench, type WorkbenchHandle } from "../src/editor";

const mock = vi.hoisted(() => ({
  playCalls: [] as { game: unknown; initialState: unknown; options: any }[],
  hooks: null as any,
  ctx: null as any,
  session: null as any,
  game: null as any,
  quitCalls: 0,
  destroyCalls: 0,
  hookErrors: [] as unknown[],
  playGate: null as Promise<void> | null,
}));

vi.mock("../src/pixi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/pixi")>();
  const { createSession } = await import("../src/core");
  return {
    ...actual,
    play: async (game: any, initialState: any, options: any = {}) => {
      const session = createSession(game.rules, initialState);
      const hooks = options.hooks ?? {};
      let runtime: { quit: ReturnType<typeof vi.fn> };
      const ctx = {
        session,
        get runtime() {
          return runtime;
        },
      };
      runtime = {
        quit: vi.fn(async () => {
          mock.quitCalls++;
          try {
            await hooks.quit?.(ctx);
          } catch (error) {
            mock.hookErrors.push(error);
          }
          await hooks.closed?.(ctx);
        }),
      };
      mock.playCalls.push({ game, initialState, options });
      mock.hooks = hooks;
      mock.ctx = ctx;
      mock.session = session;
      mock.game = game;
      await hooks.start?.(ctx);
      if (mock.playGate) await mock.playGate;
      return {
        session,
        runtime,
        destroy: vi.fn(async () => {
          mock.destroyCalls++;
          await hooks.closed?.(ctx);
        }),
      };
    },
  };
});

let handles: WorkbenchHandle[] = [];

function testGame(overrides: Partial<Game<PushState, Direction>> = {}): Game<PushState, Direction> {
  return {
    rules: pushRules,
    presentation: pushPresentation,
    ...overrides,
  };
}

function mount(
  initialText: string,
  extra: Partial<Parameters<typeof mountWorkbench<PushState, Direction>>[0]> = {},
) {
  const handle = mountWorkbench({
    game: testGame(),
    format: pushFormat,
    initialText,
    ...extra,
  });
  handles.push(handle);
  return handle;
}

async function clickBack(root: HTMLElement): Promise<void> {
  root.querySelector<HTMLButtonElement>(".rigidity-workbench__back")!.click();
  await vi.waitFor(() => {
    expect(root.querySelector<HTMLElement>(".rigidity-workbench__editor")!.hidden).toBe(false);
  });
}

beforeEach(() => {
  localStorage.clear();
  mock.playCalls = [];
  mock.hooks = null;
  mock.ctx = null;
  mock.session = null;
  mock.game = null;
  mock.quitCalls = 0;
  mock.destroyCalls = 0;
  mock.hookErrors = [];
  mock.playGate = null;
});

afterEach(async () => {
  for (const handle of handles) await handle.destroy();
  handles = [];
  document.body.replaceChildren();
});

describe("mountWorkbench", () => {
  it("shows parse errors in the status bar without leaving the editor", async () => {
    const handle = mount("@$G\n#X#");
    const root = handle.element;
    const status = root.querySelector<HTMLElement>(".rigidity-workbench__status")!;
    const playHost = root.querySelector<HTMLElement>(".rigidity-workbench__play-host")!;
    const editorPane = root.querySelector<HTMLElement>(".rigidity-workbench__editor")!;

    expect(handle.getText()).toBe("@$G\n#X#");
    expect(editorPane.hidden).toBe(false);
    expect(playHost.hidden).toBe(true);

    await handle.run();
    expect(mock.playCalls).toHaveLength(0);
    expect(status.dataset.kind).toBe("error");
    expect(status.textContent).toContain('Unknown tile "X" at 1,1');
    expect(editorPane.hidden).toBe(false);
    expect(playHost.hidden).toBe(true);
    expect(root.isConnected).toBe(true);
  });

  it("parses, mounts the game, reports solved, and returns to the editor on quit", async () => {
    const game = testGame();
    const handle = mount(starterLevelText, { game });
    const root = handle.element;
    const status = root.querySelector<HTMLElement>(".rigidity-workbench__status")!;
    const playHost = root.querySelector<HTMLElement>(".rigidity-workbench__play-host")!;
    const editorPane = root.querySelector<HTMLElement>(".rigidity-workbench__editor")!;
    const playButton = root.querySelector<HTMLButtonElement>(".rigidity-workbench__play")!;
    const backButton = root.querySelector<HTMLButtonElement>(".rigidity-workbench__back")!;

    await handle.run();

    expect(mock.playCalls).toHaveLength(1);
    const call = mock.playCalls[0];
    expect(call.game).toBe(game);
    expect(call.initialState).toEqual(pushFormat.parse(starterLevelText));
    expect(call.options.keyboard).toBe(true);
    expect(call.options.container).toBe(playHost);
    expect(call.options.resizeTo).toBe(playHost);
    expect(call.options.hooks).toBeDefined();
    expect(editorPane.hidden).toBe(true);
    expect(playHost.hidden).toBe(false);
    expect(backButton.hidden).toBe(false);
    expect(playButton.disabled).toBe(true);
    expect(status.textContent).toBe("");
    expect("stop" in handle).toBe(false);

    const session = mock.session;
    const step = (action: Direction) => {
      const transition = session.dispatch(action);
      if (!transition) throw new Error(`unexpected rejection: ${action}`);
      return transition;
    };

    step("right");
    expect(status.textContent).toBe("");

    step("left");
    step("down");
    const final = step("right");
    await mock.hooks.solved(final, mock.ctx);
    expect(status.textContent).toBe("Solved.");
    expect(status.dataset.kind).toBe("ok");

    await clickBack(root);
    expect(mock.quitCalls).toBe(1);
    expect(editorPane.hidden).toBe(false);
    expect(playHost.hidden).toBe(true);
    expect(backButton.hidden).toBe(true);
    expect(playButton.disabled).toBe(false);
    expect(handle.getText()).toBe(starterLevelText);
    expect(status.textContent).toBe("Ready — Ctrl-/ to play");
    expect(status.dataset.kind).toBe("info");
  });

  it("reports session creation errors in place", async () => {
    const failingRules = {
      ...pushRules,
      isSolved(): boolean {
        throw new Error("state exploded");
      },
    };
    const handle = mount(starterLevelText, {
      game: testGame({ rules: failingRules }),
    });

    await handle.run();
    expect(mock.playCalls).toHaveLength(0);
    const status = handle.element.querySelector<HTMLElement>(".rigidity-workbench__status")!;
    expect(status.dataset.kind).toBe("error");
    expect(status.textContent).toBe("state exploded");
    expect(
      handle.element.querySelector<HTMLElement>(".rigidity-workbench__play-host")!.hidden,
    ).toBe(true);
  });

  it("returns to the editor when Back is clicked while the game is still starting", async () => {
    let release!: () => void;
    mock.playGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const handle = mount(starterLevelText);
    const root = handle.element;
    const editorPane = root.querySelector<HTMLElement>(".rigidity-workbench__editor")!;
    const playHost = root.querySelector<HTMLElement>(".rigidity-workbench__play-host")!;

    const running = handle.run();
    await vi.waitFor(() => expect(mock.playCalls).toHaveLength(1));
    expect(playHost.hidden).toBe(false);

    root.querySelector<HTMLButtonElement>(".rigidity-workbench__back")!.click();
    release();
    await running;

    await vi.waitFor(() => expect(mock.quitCalls).toBe(1));
    await vi.waitFor(() => expect(editorPane.hidden).toBe(false));
    expect(playHost.hidden).toBe(true);
  });

  it("persists drafts per storageKey and tolerates storage failures", async () => {
    localStorage.setItem("rigidity:test", "stored draft");
    const first = mount(starterLevelText, { storageKey: "rigidity:test" });
    expect(first.getText()).toBe("stored draft");

    first.setText("new draft");
    expect(first.getText()).toBe("new draft");
    expect(localStorage.getItem("rigidity:test")).toBe("new draft");
    await first.destroy();

    const second = mount(starterLevelText, { storageKey: "rigidity:test" });
    expect(second.getText()).toBe("new draft");
    await second.destroy();

    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    const noStorage = mount(starterLevelText, { storageKey: "rigidity:test" });
    expect(noStorage.getText()).toBe(starterLevelText);
    noStorage.setText("still editable");
    expect(noStorage.getText()).toBe("still editable");
    getItem.mockRestore();
    setItem.mockRestore();
  });

  it("emits host-styled semantic DOM without injecting styles or a title", async () => {
    const handle = mount(starterLevelText);
    const root = handle.element;
    expect(root.querySelector(".rigidity-workbench__title")).toBeNull();
    expect(document.getElementById("rigidity-workbench-style")).toBeNull();
    const injectedText = [...document.querySelectorAll("style")]
      .map((style) => style.textContent ?? "")
      .join("\n");
    expect(injectedText).not.toContain("rigidity-workbench");
    expect(root.querySelector(".rigidity-workbench__status")?.getAttribute("role")).toBe("status");
    expect(root.querySelector(".rigidity-workbench__play")?.textContent).toBe("Play");
  });

  it("calls the underlying handle destroy when the workbench is destroyed", async () => {
    const handle = mount(starterLevelText);
    await handle.run();
    await handle.destroy();
    expect(mock.destroyCalls).toBe(1);
    expect(handle.element.isConnected).toBe(false);
    expect(document.getElementById("rigidity-workbench-style")).toBeNull();
    await handle.destroy();
    expect(mock.destroyCalls).toBe(1);
  });
});
