// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pushFormat, starterLevelText } from "../examples/minimal/level";
import { pushPresentation } from "../examples/minimal/presentation";
import { pushRules, type PushState } from "../examples/minimal/rules";
import type { GameHooks } from "../src/pixi";
import { mountWorkbench, type WorkbenchHandle } from "../src/editor";

const mock = vi.hoisted(() => ({
  playCalls: [] as { session: unknown; options: any }[],
  hooks: null as any,
  ctx: null as any,
  session: null as any,
  quitCalls: 0,
  destroyCalls: 0,
  hookErrors: [] as unknown[],
  playGate: null as Promise<void> | null,
}));

vi.mock("../src/pixi", () => ({
  play: async (session: unknown, options: any = {}) => {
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
        // Mirrors GameRuntime.quit: quit-hook errors are isolated and teardown still runs.
        try {
          await hooks.quit?.(ctx);
        } catch (error) {
          mock.hookErrors.push(error);
        }
        await hooks.closed?.(ctx);
      }),
    };
    mock.playCalls.push({ session, options });
    mock.hooks = hooks;
    mock.ctx = ctx;
    mock.session = session;
    await hooks.start?.(ctx);
    if (mock.playGate) await mock.playGate;
    return {
      session,
      runtime,
      destroy: vi.fn(async () => {
        mock.destroyCalls++;
      }),
    };
  },
}));

let handles: WorkbenchHandle[] = [];

function mount(
  initialText: string,
  extra: Partial<Parameters<typeof mountWorkbench<never, PushState>>[0]> = {},
) {
  const handle = mountWorkbench({
    rules: pushRules,
    format: pushFormat,
    initialText,
    presentation: pushPresentation,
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
    expect(status.textContent).toContain('Line 2, column 2: unknown tile "X"');
    expect(editorPane.hidden).toBe(false);
    expect(playHost.hidden).toBe(true);
    expect(root.isConnected).toBe(true);
  });

  it("parses, runs gameplay, reports solved, and returns to the editor on quit", async () => {
    const events: string[] = [];
    const userHooks: GameHooks<PushState> = {
      start: () => {
        events.push("start");
      },
      transition: () => {
        events.push("transition");
      },
      solved: () => {
        events.push("solved");
      },
      quit: () => {
        events.push("quit");
      },
      closed: () => {
        events.push("closed");
      },
    };

    const handle = mount(starterLevelText, { hooks: userHooks });
    const root = handle.element;
    const status = root.querySelector<HTMLElement>(".rigidity-workbench__status")!;
    const playHost = root.querySelector<HTMLElement>(".rigidity-workbench__play-host")!;
    const editorPane = root.querySelector<HTMLElement>(".rigidity-workbench__editor")!;
    const playButton = root.querySelector<HTMLButtonElement>(".rigidity-workbench__play")!;
    const backButton = root.querySelector<HTMLButtonElement>(".rigidity-workbench__back")!;

    await handle.run();

    expect(mock.playCalls).toHaveLength(1);
    const call = mock.playCalls[0];
    expect(call.session).toBe(mock.session);
    expect(call.options.keyboard).toBe(true);
    expect(call.options.container).toBe(playHost);
    expect(call.options.resizeTo).toBe(playHost);
    expect(call.options.presentation).toBe(pushPresentation);
    expect(events).toEqual(["start"]);
    expect(editorPane.hidden).toBe(true);
    expect(playHost.hidden).toBe(false);
    expect(backButton.hidden).toBe(false);
    expect(playButton.disabled).toBe(true);
    expect(status.textContent).toBe("");
    expect("stop" in handle).toBe(false);

    const session = mock.session;
    const step = (action: string) => {
      const transition = session.dispatch(action);
      if (!transition) throw new Error(`unexpected rejection: ${action}`);
      return transition;
    };

    await mock.hooks.transition(step("right"), mock.ctx);
    expect(status.textContent).toBe("");
    expect(status.dataset.kind).toBe("info");

    step("left");
    step("down");
    const final = step("right");
    await mock.hooks.transition(final, mock.ctx);
    await mock.hooks.solved(final, mock.ctx);
    expect(status.textContent).toBe("Solved.");
    expect(status.dataset.kind).toBe("ok");
    expect(events).toEqual(["start", "transition", "transition", "solved"]);

    await clickBack(root);
    expect(mock.quitCalls).toBe(1);
    expect(events).toEqual(["start", "transition", "transition", "solved", "quit", "closed"]);
    expect(editorPane.hidden).toBe(false);
    expect(playHost.hidden).toBe(true);
    expect(backButton.hidden).toBe(true);
    expect(playButton.disabled).toBe(false);
    expect(handle.getText()).toBe(starterLevelText);
    expect(status.textContent).toBe("Ready — Ctrl-/ to play");
    expect(status.dataset.kind).toBe("info");
  });

  it("reports session setup errors in place", async () => {
    const failingRules = {
      ...pushRules,
      setup(): PushState {
        throw new Error("setup exploded");
      },
    };
    const handle = mountWorkbench({
      rules: failingRules,
      format: pushFormat,
      initialText: starterLevelText,
      presentation: pushPresentation,
    });
    handles.push(handle);

    await handle.run();
    expect(mock.playCalls).toHaveLength(0);
    const status = handle.element.querySelector<HTMLElement>(".rigidity-workbench__status")!;
    expect(status.dataset.kind).toBe("error");
    expect(status.textContent).toBe("setup exploded");
    expect(
      handle.element.querySelector<HTMLElement>(".rigidity-workbench__play-host")!.hidden,
    ).toBe(true);
  });

  it("forwards hooks and returns to the editor even when a game quit hook fails", async () => {
    const events: string[] = [];
    const handle = mount(starterLevelText, {
      hooks: {
        start: () => {
          events.push("start");
        },
        quit: () => {
          events.push("quit");
          throw new Error("quit hook failed");
        },
        closed: () => {
          events.push("closed");
        },
      },
    });

    await handle.run();
    expect(events).toEqual(["start"]);
    await clickBack(handle.element);
    expect(events).toEqual(["start", "quit", "closed"]);
    expect(mock.hookErrors).toHaveLength(1);
    expect(handle.element.querySelector<HTMLElement>(".rigidity-workbench__editor")!.hidden).toBe(
      false,
    );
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

  it("calls the underlying handle destroy when the workbench is destroyed", async () => {
    const handle = mount(starterLevelText);
    await handle.run();
    await handle.destroy();
    expect(mock.destroyCalls).toBe(1);
    expect(handle.element.isConnected).toBe(false);
    expect(document.getElementById("rigidity-workbench-style")).toBeNull();
    // Idempotent destroy.
    await handle.destroy();
    expect(mock.destroyCalls).toBe(1);
  });
});
