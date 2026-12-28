// @vitest-environment jsdom
import { Container } from "pixi.js";
import { describe, expect, it } from "vitest";
import { GameRuntime, type Presentation } from "../src/pixi";
import { game } from "../examples/advanced/game";
import { createLevelState, type AdvancedAction, type LevelState } from "../examples/advanced/level";
import { advancedPresentation } from "../examples/advanced/presentation";

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("advanced example presentation", () => {
  it("mounts custom layers and reports a portal delta", async () => {
    const stage = new Container();
    const presentation: Presentation<LevelState, AdvancedAction> = {
      ...advancedPresentation,
      layers: advancedPresentation.layers,
      animator: () => ({ play: async () => undefined }),
      lifecycle: undefined,
    };
    const runtime = new GameRuntime<LevelState, AdvancedAction>({
      game: { ...game, presentation },
      initialState: createLevelState(0),
      stage,
      viewport: { x: 0, y: 0, width: 420, height: 320 },
    });

    await runtime.mount();
    expect(runtime.inputEnabled).toBe(true);
    expect(stage.children).toHaveLength(1);
    const transition = runtime.dispatch("right")!;
    expect(transition.deltas.some((delta) => delta.type === "portal")).toBe(true);
    await flush();

    await runtime.unmount();
    expect(stage.children).toHaveLength(0);
  });
});
