// @vitest-environment jsdom
import { Container, Graphics, Sprite, Texture } from "pixi.js";
import { Point } from "pixi.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addEntity,
  createSession,
  defineRules,
  entityById,
  isTransitionDelta,
  isWalkable,
  removeEntity,
  stepPos,
  type Direction,
  type Entity,
  type GameState,
  type Transition,
} from "../src/core";
import {
  GameRuntime,
  createDefaultAnimator,
  viewVisual,
  type AnimatorContext,
  type GameHooks,
  type Presentation,
} from "../src/pixi";

interface TestEntity extends Entity {
  charge: number;
}

interface TestState extends GameState {
  entities: TestEntity[];
  playerId: number;
  solved: boolean;
}

type TestAction =
  Direction | "charge" | "spawn" | "despawn" | "solve" | "retype" | "blink" | "transition";

const testRules = defineRules<TestState, TestAction>({
  step(draft, action) {
    const player = entityById(draft, draft.playerId)!;
    switch (action) {
      case "up":
      case "down":
      case "left":
      case "right": {
        const target = stepPos(player.pos, action);
        if (!isWalkable(draft.map, target)) return null;
        player.pos = target;
        return [{ type: "transition", id: player.id, to: { pos: target } }];
      }
      case "charge": {
        player.charge += 1;
        return [{ type: "charged", id: player.id }];
      }
      case "spawn": {
        const token = addEntity(draft, {
          type: "token",
          pos: new Point(0, 0),
          charge: 0,
        });
        return [{ type: "spawn", id: token.id }];
      }
      case "despawn": {
        const token = draft.entities.find((entity) => entity.type === "token");
        if (!token) return null;
        removeEntity(draft, token.id);
        return [{ type: "despawn", id: token.id }];
      }
      case "solve": {
        draft.solved = true;
        return [{ type: "solved" }];
      }
      case "retype": {
        player.type = "token";
        return [];
      }
      case "blink": {
        player.pos = new Point(2, 2);
        return [{ type: "blink", id: player.id }];
      }
      case "transition": {
        player.pos = new Point(2, 2);
        player.charge = 0;
        return [
          {
            type: "transition",
            id: player.id,
            to: { pos: player.pos, charge: player.charge },
          },
        ];
      }
      default:
        return null;
    }
  },
  isSolved(state) {
    return state.solved;
  },
});

function testState(): TestState {
  return {
    map: [
      [true, true, true, true],
      [true, true, true, true],
      [true, true, true, true],
    ],
    entities: [
      {
        id: 1,
        type: "player",
        pos: new Point(1, 1),
        charge: 0,
      },
    ],
    playerId: 1,
    solved: false,
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function waitUntilIdle(runtime: GameRuntime<TestState>): Promise<void> {
  await vi.waitFor(() => expect(runtime.inputEnabled).toBe(true), {
    timeout: 2000,
  });
}

let activeRuntimes: GameRuntime<TestState>[] = [];

function track(runtime: GameRuntime<TestState>): GameRuntime<TestState> {
  activeRuntimes.push(runtime);
  return runtime;
}

afterEach(async () => {
  for (const runtime of activeRuntimes) {
    await runtime.unmount();
  }
  activeRuntimes = [];
  document.body.replaceChildren();
});

function press(
  key: string,
  options: { target?: EventTarget; repeat?: boolean; ctrlKey?: boolean } = {},
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    repeat: options.repeat ?? false,
    ctrlKey: options.ctrlKey ?? false,
  });
  (options.target ?? window).dispatchEvent(event);
  return event;
}

const fixedTheme = {
  cellWidth: 10,
  fit: false,
  backgroundAlpha: 0,
  timing: { move: 0, spawn: 0, remove: 0, ease: "none" },
} as const;

function baseRuntime(
  options: {
    presentation?: Presentation<TestState>;
    hooks?: GameHooks<TestState>;
    keyboard?: boolean;
    keyboardTarget?: EventTarget;
    stage?: Container;
  } = {},
): {
  runtime: GameRuntime<TestState>;
  stage: Container;
  session: ReturnType<typeof createSession<TestState>>;
} {
  const session = createSession(testRules, testState());
  const stage = options.stage ?? new Container();
  const runtime = track(
    new GameRuntime<TestState>({
      session,
      stage,
      presentation: {
        theme: fixedTheme,
        fallback: "none",
        ...options.presentation,
      },
      viewport: { x: 0, y: 0, width: 100, height: 100 },
      hooks: options.hooks,
      keyboard: options.keyboard,
      keyboardTarget: options.keyboardTarget,
    }),
  );
  return { runtime, stage, session };
}

describe("GameRuntime", () => {
  it("mounts, renders sprite views, handles keyboard input, and runs hooks in order", async () => {
    const log: string[] = [];
    const seenTransitions: Transition<TestState>[] = [];
    const stage = new Container();

    const presentation: Presentation<TestState> = {
      views: {
        player: {
          texture: Texture.WHITE,
          size: 0.5,
          tint: (entity) => ((entity as TestEntity).charge > 0 ? 0xff0000 : 0xffffff),
          zBias: 7,
        },
      },
      animator: () => ({
        play: async (transition) => {
          seenTransitions.push(transition);
          log.push(`play:${transition.kind}:${transition.action ?? ""}`);
        },
      }),
    };

    const hooks: GameHooks<TestState> = {
      start: (ctx) => {
        log.push("start");
        expect(ctx.runtime).toBe(runtime);
      },
      transition: (transition) => {
        log.push(`transition:${transition.kind}:${transition.action ?? ""}`);
      },
      solved: () => {
        log.push("solved");
      },
      quit: () => {
        log.push("quit");
      },
      closed: () => {
        log.push("closed");
      },
    };

    const { runtime, session } = baseRuntime({
      presentation,
      hooks,
      stage,
    });
    expect(runtime.inputEnabled).toBe(false);
    expect(runtime.dispatch("right")).toBeNull();

    await runtime.mount();
    expect(log).toEqual(["start"]);
    expect(runtime.inputEnabled).toBe(true);

    // Sprite view placement: container at cell origin, sprite centered in the cell.
    const view = runtime.viewOf(1)!;
    expect(view.container).toBeInstanceOf(Container);
    expect(view.container.position).toMatchObject({ x: 10, y: 10 });
    expect(view.container.zIndex).toBe(1007);
    const sprite = view.container.children[0] as Sprite;
    expect(sprite).toBeInstanceOf(Sprite);
    expect(view.visual).toBe(sprite);
    expect(viewVisual(view)).toBe(sprite);
    expect(sprite.anchor).toMatchObject({ x: 0.5, y: 0.5 });
    expect(sprite.position).toMatchObject({ x: 5, y: 5 });
    expect(sprite.scale.x).toBeCloseTo(5);
    expect(sprite.tint).toBe(0xffffff);
    expect(sprite.texture).toBe(Texture.WHITE);

    // Keyboard action moves the player and locks input while animating.
    press("ArrowRight");
    expect(session.state.entities[0].pos).toMatchObject({ x: 2, y: 1 });
    expect(runtime.inputEnabled).toBe(false);
    expect(runtime.dispatch("right")).toBeNull();
    expect(session.state.entities[0].pos).toMatchObject({ x: 2, y: 1 });
    await flush();
    expect(runtime.inputEnabled).toBe(true);
    expect(log).toEqual(["start", "play:step:right", "transition:step:right"]);

    // Undo via 'z', reset via 'r'.
    press("z");
    await flush();
    expect(session.state.entities[0].pos).toMatchObject({ x: 1, y: 1 });
    press("r");
    await flush();
    expect(session.state.entities[0].pos).toMatchObject({ x: 1, y: 1 });
    expect(seenTransitions.map((t) => t.kind)).toEqual(["step", "undo", "reset"]);

    // Modifier combinations and editable targets are ignored.
    press("ArrowRight", { ctrlKey: true });
    expect(session.state.entities[0].pos).toMatchObject({ x: 1, y: 1 });
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    const editableEvent = press("ArrowRight", { target: input });
    expect(editableEvent.defaultPrevented).toBe(false);
    expect(session.state.entities[0].pos).toMatchObject({ x: 1, y: 1 });
    input.remove();

    // Accepted action with entity field update; sprite tint reflects state.
    expect(runtime.dispatch("charge")?.deltas).toEqual([{ type: "charged", id: 1 }]);
    await flush();
    expect((runtime.viewOf(1)!.container.children[0] as Sprite).tint).toBe(0xff0000);

    // Solving fires `solved` once and locks further dispatch and keyboard input.
    expect(runtime.dispatch("solve")).not.toBeNull();
    await flush();
    expect(session.status).toBe("solved");
    expect(log).toEqual([
      "start",
      "play:step:right",
      "transition:step:right",
      "play:undo:",
      "transition:undo:",
      "play:reset:",
      "transition:reset:",
      "play:step:charge",
      "transition:step:charge",
      "play:step:solve",
      "transition:step:solve",
      "solved",
    ]);
    expect(runtime.inputEnabled).toBe(false);
    expect(runtime.dispatch("right")).toBeNull();
    press("ArrowRight");
    expect(session.state.entities[0].pos).toMatchObject({ x: 1, y: 1 });

    // Teardown is idempotent and runs `closed` once.
    await runtime.unmount();
    await runtime.unmount();
    expect(log.at(-1)).toBe("closed");
    expect(log.filter((entry) => entry === "closed")).toHaveLength(1);
    expect(stage.children).toHaveLength(0);
    expect(view.container.destroyed).toBe(true);
  });

  it("preserves alpha for custom views that manage their own container alpha", async () => {
    const presentation: Presentation<TestState> = {
      views: {
        player: { texture: Texture.WHITE },
        token: {
          create(_ctx) {
            const container = new Container();
            const visual = new Sprite(Texture.WHITE);
            container.addChild(visual);
            container.alpha = 0.4;
            return {
              container,
              visual,
              preserveAlpha: true,
              update() {
                container.alpha = 0.4;
              },
            };
          },
        },
      },
      animator: () => ({ play: async () => undefined }),
    };
    const { runtime, session } = baseRuntime({ presentation });
    await runtime.mount();
    const player = runtime.viewOf(1)!;
    expect(player.visual).toBe(player.container.children[0]);
    expect(player.container.alpha).toBe(1);

    runtime.dispatch("spawn");
    await waitUntilIdle(runtime);
    const token = session.state.entities.find((entity) => entity.type === "token")!;
    const tokenView = runtime.viewOf(token.id)!;
    expect(tokenView.container.alpha).toBeCloseTo(0.4);
    expect(viewVisual(tokenView)).toBe(tokenView.visual);

    runtime.dispatch("charge");
    await waitUntilIdle(runtime);
    expect(tokenView.container.alpha).toBeCloseTo(0.4);
  });

  it("shares one scratch map per runtime across layers, views, and animators", async () => {
    const seen: Map<unknown, unknown>[] = [];
    const presentation: Presentation<TestState> = {
      views: {
        player: {
          create(ctx) {
            seen.push(ctx.shared);
            return { container: new Container() };
          },
        },
      },
      layers: [
        {
          create(ctx) {
            seen.push(ctx.shared);
            return { container: new Container() };
          },
        },
      ],
      animator: (ctx) => {
        seen.push(ctx.context.shared);
        return { play: async () => undefined };
      },
    };
    const { runtime } = baseRuntime({ presentation });
    await runtime.mount();
    expect(seen).toHaveLength(3);
    expect(seen[0]).toBeInstanceOf(Map);
    expect(new Set(seen).size).toBe(1);

    const second = baseRuntime({ presentation });
    await second.runtime.mount();
    expect(seen).toHaveLength(6);
    expect(seen[3]).not.toBe(seen[0]);
    await second.runtime.unmount();
  });

  it("uses fixed input filtering and handled-key defaults", async () => {
    const log: string[] = [];
    const presentation: Presentation<TestState> = {
      animator: () => ({ play: async () => undefined }),
    };
    const hooks: GameHooks<TestState> = {
      quit: () => {
        log.push("quit");
      },
      closed: () => {
        log.push("closed");
      },
    };
    const { runtime, session } = baseRuntime({ presentation, hooks });
    await runtime.mount();

    // Handled keys prevent the browser default and key repeat is accepted.
    const right = press("ArrowRight");
    expect(right.defaultPrevented).toBe(true);
    expect(session.state.entities[0].pos).toMatchObject({ x: 2, y: 1 });
    await waitUntilIdle(runtime);

    press("ArrowRight", { repeat: true });
    expect(session.state.entities[0].pos).toMatchObject({ x: 3, y: 1 });
    await waitUntilIdle(runtime);

    // Modified chords and editable targets are ignored.
    const modified = press("ArrowRight", { ctrlKey: true });
    expect(modified.defaultPrevented).toBe(false);
    expect(session.state.entities[0].pos).toMatchObject({ x: 3, y: 1 });

    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    const editable = press("ArrowRight", { target: input });
    expect(editable.defaultPrevented).toBe(false);
    expect(session.state.entities[0].pos).toMatchObject({ x: 3, y: 1 });
    input.remove();

    press("q");
    await flush();
    expect(log).toEqual(["quit", "closed"]);
  });

  it("reconciles added, moved, removed, and updated views around the animator", async () => {
    const observed: Record<string, unknown>[] = [];
    const factoryLog: string[] = [];
    const layerLog: string[] = [];
    const layerContainer = new Container();
    let tokenContainer: Container | null = null;

    const presentation: Presentation<TestState> = {
      views: {
        player: {
          texture: Texture.WHITE,
          size: 0.8,
          tint: (entity) => ((entity as TestEntity).charge > 0 ? 0xff0000 : 0x00ff00),
        },
        token: {
          create(_ctx, entity) {
            factoryLog.push(`create:${entity.id}`);
            const container = new Container();
            container.addChild(new Graphics());
            tokenContainer = container;
            return {
              container,
              zBias: () => 3,
              update(_entity, _state, transition) {
                factoryLog.push(`update:${entity.id}:${transition?.kind ?? "init"}`);
              },
              destroy() {
                factoryLog.push(`destroy:${entity.id}`);
              },
            };
          },
        },
      },
      layers: [
        {
          zIndex: 1500,
          create() {
            layerLog.push("create");
            return {
              container: layerContainer,
              update(_state, transition) {
                layerLog.push(`update:${transition?.kind ?? "init"}`);
              },
              destroy() {
                layerLog.push("destroy");
              },
            };
          },
        },
      ],
      overlays: [
        {
          zIndex: 2500,
          mask: (state) => state.map.map((row) => row.map(() => true)),
          color: 0x000000,
          alpha: 0.5,
        },
      ],
      animator: (ctx: AnimatorContext<TestState>) => ({
        play: async (transition) => {
          const record: Record<string, unknown> = {
            kind: transition.kind,
            action: transition.action ?? null,
            deltas: transition.deltas.map((delta) => delta.type),
          };
          for (const delta of transition.deltas) {
            const id = typeof delta.id === "number" ? delta.id : null;
            if (id === null) continue;
            const view = ctx.views.get(id);
            const position = view
              ? { x: view.container.position.x, y: view.container.position.y }
              : null;
            if (isTransitionDelta(delta)) record[`moved:${id}`] = position;
            if (delta.type === "spawn") record[`spawned:${id}`] = position;
            if (delta.type === "despawn") record[`despawned:${id}`] = position;
          }
          observed.push(record);
        },
      }),
    };

    const { runtime, stage, session } = baseRuntime({ presentation });
    await runtime.mount();

    const root = stage.children[0] as Container;
    const board = root.children[1] as Container;
    expect(layerLog).toEqual(["create", "update:init"]);
    expect(layerContainer.parent).toBe(board);
    expect(layerContainer.zIndex).toBe(1500);
    const overlayContainer = board.children.find((child) => child.zIndex === 2500);
    expect(overlayContainer).toBeDefined();
    expect(overlayContainer).toBeInstanceOf(Graphics);
    expect(board.sortableChildren).toBe(true);
    expect(factoryLog).toEqual([]);

    // Field update reaches the sprite view.
    runtime.dispatch("charge");
    await flush();
    expect(observed[0].deltas).toEqual(["charged"]);
    expect((runtime.viewOf(1)!.container.children[0] as Sprite).tint).toBe(0xff0000);

    // Moved view stays at its before position while the animator runs.
    runtime.dispatch("right");
    expect(observed[1]["moved:1"]).toEqual({ x: 10, y: 10 });
    expect(session.state.entities[0].pos).toMatchObject({ x: 2, y: 1 });
    await flush();
    expect(runtime.viewOf(1)!.container.position).toMatchObject({
      x: 20,
      y: 10,
    });
    expect(runtime.viewOf(1)!.container.zIndex).toBe(1000);
    expect(layerLog).toEqual([
      "create",
      "update:init",
      "update:step",
      "update:init",
      "update:step",
      "update:init",
    ]);

    // Added view exists before the animator and is positioned at its cell.
    runtime.dispatch("spawn");
    const token = session.state.entities.find((entity) => entity.type === "token")!;
    expect(observed[2].deltas).toEqual(["spawn"]);
    expect(observed[2][`spawned:${token.id}`]).toEqual({ x: 0, y: 0 });
    expect(factoryLog).toEqual([`create:${token.id}`, `update:${token.id}:step`]);
    await flush();
    expect(runtime.viewOf(token.id)).toBeDefined();
    expect(runtime.viewOf(token.id)!.container.position).toMatchObject({
      x: 0,
      y: 0,
    });
    expect(runtime.viewOf(token.id)!.container.zIndex).toBe(3);
    expect(tokenContainer).not.toBeNull();

    // Removed view survives until the animator finishes, then is destroyed.
    runtime.dispatch("despawn");
    expect(observed[3].deltas).toEqual(["despawn"]);
    expect(observed[3][`despawned:${token.id}`]).toEqual({ x: 0, y: 0 });
    expect(runtime.viewOf(token.id)).toBeDefined();
    await flush();
    expect(runtime.viewOf(token.id)).toBeUndefined();
    expect(factoryLog).toContain(`destroy:${token.id}`);
    expect(tokenContainer!.destroyed).toBe(true);

    await runtime.unmount();
    expect(layerLog.at(-1)).toBe("destroy");
    expect(layerContainer.destroyed).toBe(true);
    expect(board.destroyed).toBe(true);
  });

  it("cancels in-flight animation immediately on quit and runs quit before closed", async () => {
    const log: string[] = [];
    let cancelAnimation: (() => void) | null = null;

    const presentation: Presentation<TestState> = {
      animator: () => ({
        play: () => {
          log.push("play");
          return new Promise<void>((resolve) => {
            cancelAnimation = resolve;
          });
        },
        cancel: () => {
          log.push("cancel");
          cancelAnimation?.();
        },
      }),
    };

    const hooks: GameHooks<TestState> = {
      start: () => {
        log.push("start");
      },
      transition: () => {
        log.push("transition");
      },
      quit: async () => {
        log.push("quit:begin");
        await Promise.resolve();
        log.push("quit:end");
      },
      closed: () => {
        log.push("closed");
      },
    };

    const { runtime, stage } = baseRuntime({ presentation, hooks });
    await runtime.mount();

    expect(runtime.dispatch("right")).not.toBeNull();
    expect(log).toEqual(["start", "play"]);

    const quitting = runtime.quit();
    expect(log).toEqual(["start", "play", "cancel", "quit:begin"]);
    expect(runtime.dispatch("left")).toBeNull();
    expect(runtime.quit()).toBe(quitting);

    await quitting;
    expect(log).toEqual(["start", "play", "cancel", "quit:begin", "quit:end", "closed"]);
    expect(stage.children).toHaveLength(0);
    expect(runtime.inputEnabled).toBe(false);

    await flush();
    expect(log).not.toContain("transition");

    await runtime.unmount();
    await runtime.quit();
    expect(log.filter((entry) => entry === "closed")).toHaveLength(1);
  });

  it("lays out the board inside the viewport and relays out on setViewport", async () => {
    const presentation: Presentation<TestState> = {
      theme: { cellWidth: 10, fit: true, maxScale: 2, backgroundAlpha: 0 },
      views: { player: { texture: Texture.WHITE } },
      animator: () => ({ play: async () => undefined }),
    };
    const { runtime, stage } = baseRuntime({ presentation });
    await runtime.mount();

    const root = stage.children[0] as Container;
    const board = root.children[1] as Container;
    // 4x3 cells at 10px = 40x30; viewport 100x100 caps at maxScale 2.
    expect(board.scale.x).toBe(2);
    expect(board.position).toMatchObject({ x: 10, y: 20 });

    runtime.setViewport({ x: 5, y: 7, width: 200, height: 100 });
    expect(board.scale.x).toBe(2);
    expect(board.position).toMatchObject({ x: 65, y: 27 });
    expect(runtime.currentViewport).toEqual({
      x: 5,
      y: 7,
      width: 200,
      height: 100,
    });

    await runtime.unmount();
  });

  it("animates step transitions from emitted deltas only", async () => {
    const seen: { action?: string; deltas: string[]; x: number; y: number }[] = [];
    const presentation: Presentation<TestState> = {
      animator: (ctx) => ({
        play: async (transition) => {
          const view = ctx.views.get(1)!;
          seen.push({
            action: transition.action,
            deltas: transition.deltas.map((delta) => delta.type),
            x: view.container.position.x,
            y: view.container.position.y,
          });
        },
      }),
    };
    const { runtime } = baseRuntime({ presentation });
    await runtime.mount();

    runtime.dispatch("blink");
    expect(seen[0]).toEqual({ action: "blink", deltas: ["blink"], x: 10, y: 10 });
    await flush();
    expect(runtime.viewOf(1)!.container.position).toMatchObject({ x: 20, y: 20 });
  });

  it("passes session-diffed update deltas to the animator on undo and reset", async () => {
    const seen: Transition<TestState>[] = [];
    const presentation: Presentation<TestState> = {
      views: {
        player: {
          texture: Texture.WHITE,
          tint: (entity) => ((entity as TestEntity).charge > 0 ? 0xff0000 : 0xffffff),
        },
      },
      animator: () => ({
        play: async (transition) => {
          seen.push(transition);
        },
      }),
    };
    const { runtime } = baseRuntime({ presentation });
    await runtime.mount();

    runtime.dispatch("charge");
    await waitUntilIdle(runtime);
    expect((runtime.viewOf(1)!.container.children[0] as Sprite).tint).toBe(0xff0000);

    const undone = runtime.undo()!;
    const update = {
      type: "update",
      id: 1,
      changes: { charge: { before: 1, after: 0 } },
    };
    expect(undone.deltas).toEqual([update]);
    await waitUntilIdle(runtime);
    expect(seen.at(-1)?.deltas).toEqual([update]);
    expect((runtime.viewOf(1)!.container.children[0] as Sprite).tint).toBe(0xffffff);

    runtime.dispatch("charge");
    await waitUntilIdle(runtime);
    const reset = runtime.reset()!;
    expect(reset.deltas).toEqual([update]);
    await waitUntilIdle(runtime);
    expect(seen.at(-1)?.deltas).toEqual([update]);
  });

  it("tweens transition deltas and view-declared properties with the default animator", async () => {
    const alphaForCharge = (value: number) => 0.25 + 0.75 * value;
    const presentation: Presentation<TestState> = {
      theme: {
        cellWidth: 10,
        fit: false,
        backgroundAlpha: 0,
        timing: { move: 0.02, spawn: 0.02, remove: 0.02, ease: "none" },
      },
      views: {
        player: {
          create() {
            const container = new Container();
            const visual = new Sprite(Texture.WHITE);
            container.addChild(visual);
            return {
              container,
              visual,
              tween: {
                charge: {
                  target: container,
                  property: "alpha",
                  map: alphaForCharge,
                },
              },
              update(entity) {
                container.alpha = alphaForCharge((entity as TestEntity).charge);
              },
            };
          },
        },
      },
      fallback: "none",
    };
    const { runtime } = baseRuntime({ presentation });
    await runtime.mount();
    expect(runtime.viewOf(1)!.container.alpha).toBeCloseTo(0.25);

    // A delta naming the entity auto-tweens its changed view bindings.
    runtime.dispatch("charge");
    expect(runtime.viewOf(1)!.container.alpha).toBeCloseTo(0.25);
    await waitUntilIdle(runtime);
    expect(runtime.viewOf(1)!.container.alpha).toBeCloseTo(1);

    // A generic transition delta tweens both pos and declared properties.
    const slide = runtime.dispatch("transition")!;
    expect(slide.deltas.some((delta) => isTransitionDelta(delta))).toBe(true);
    expect(runtime.viewOf(1)!.container.position).toMatchObject({ x: 10, y: 10 });
    expect(runtime.viewOf(1)!.container.alpha).toBeCloseTo(1);
    await waitUntilIdle(runtime);
    expect(runtime.viewOf(1)!.container.position).toMatchObject({ x: 20, y: 20 });
    expect(runtime.viewOf(1)!.container.alpha).toBeCloseTo(0.25);
  });

  it("runs custom delta handlers on the default animator's shared timeline", async () => {
    const seen: string[] = [];
    const presentation: Presentation<TestState> = {
      animator: (ctx) =>
        createDefaultAnimator(ctx, {
          deltas: {
            charged(delta, api) {
              seen.push(`${delta.type}:${String(delta.id)}`);
              const view = api.view(1)!;
              view.container.alpha = 0.5;
              api.timeline.to(view.container, { alpha: 0.25, duration: 0.02, ease: "none" }, 0);
            },
          },
        }),
    };
    const { runtime } = baseRuntime({ presentation });
    await runtime.mount();

    runtime.dispatch("charge");
    expect(seen).toEqual(["charged:1"]);
    expect(runtime.viewOf(1)!.container.alpha).toBe(0.5);
    await waitUntilIdle(runtime);
    // Finalize snap restores view state after the composed timeline finishes.
    expect(runtime.viewOf(1)!.container.alpha).toBe(1);
  });

  it("tweens moves and fades spawns/removals with the default animator", async () => {
    const presentation: Presentation<TestState> = {
      theme: {
        cellWidth: 10,
        fit: false,
        backgroundAlpha: 0,
        timing: { move: 0.02, spawn: 0.02, remove: 0.02, ease: "none" },
      },
      views: { player: { texture: Texture.WHITE } },
      fallback: "none",
    };
    const { runtime, session } = baseRuntime({ presentation });
    await runtime.mount();

    runtime.dispatch("right");
    await waitUntilIdle(runtime);
    expect(runtime.viewOf(1)!.container.position).toMatchObject({
      x: 20,
      y: 10,
    });
    expect(runtime.viewOf(1)!.container.alpha).toBe(1);

    runtime.dispatch("spawn");
    await waitUntilIdle(runtime);
    const token = session.state.entities.find((entity) => entity.type === "token")!;
    expect(runtime.viewOf(token.id)).toBeDefined();
    expect(runtime.viewOf(token.id)!.container.alpha).toBe(1);

    runtime.dispatch("despawn");
    await waitUntilIdle(runtime);
    expect(runtime.viewOf(token.id)).toBeUndefined();
  });

  it("supports remapped keys and disabling the keyboard", async () => {
    const log: string[] = [];
    const presentation: Presentation<TestState> = {
      keymap: { actions: { k: "right" }, undo: ["u"], quit: ["x"] },
      animator: () => ({ play: async () => undefined }),
    };
    const hooks: GameHooks<TestState> = {
      quit: () => {
        log.push("quit");
      },
      closed: () => {
        log.push("closed");
      },
    };
    const { runtime, session } = baseRuntime({ presentation, hooks });
    await runtime.mount();

    // Remapping merges over defaults, so arrows still work and 'q' is replaced by 'x'.
    press("q");
    expect(log).toEqual([]);
    press("ArrowRight");
    expect(session.state.entities[0].pos).toMatchObject({ x: 2, y: 1 });
    await flush();

    press("k");
    expect(session.state.entities[0].pos).toMatchObject({ x: 3, y: 1 });
    await flush();
    press("u");
    await flush();
    expect(session.state.entities[0].pos).toMatchObject({ x: 2, y: 1 });

    press("x");
    await flush();
    expect(log).toEqual(["quit", "closed"]);

    const disabled = baseRuntime({ presentation, keyboard: false });
    await disabled.runtime.mount();
    press("k");
    expect(disabled.session.state.entities[0].pos).toMatchObject({
      x: 1,
      y: 1,
    });
    await disabled.runtime.unmount();
  });

  it("isolates transition hook failures and still runs solved afterwards", async () => {
    const log: string[] = [];
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const presentation: Presentation<TestState> = {
      animator: () => ({ play: async () => undefined }),
    };
    const hooks: GameHooks<TestState> = {
      transition: () => {
        log.push("transition");
        throw new Error("transition boom");
      },
      solved: () => {
        log.push("solved");
      },
    };
    const { runtime } = baseRuntime({ presentation, hooks });
    await runtime.mount();

    runtime.dispatch("solve");
    await vi.waitFor(() => expect(log).toEqual(["transition", "solved"]));
    expect(errorSpy).toHaveBeenCalledWith("rigidity: transition hook failed", expect.any(Error));
    errorSpy.mockRestore();
  });

  it("keeps quit and closed serial when unmount is requested during quit", async () => {
    const log: string[] = [];
    let finishQuit!: () => void;
    const quitGate = new Promise<void>((resolve) => {
      finishQuit = resolve;
    });
    const presentation: Presentation<TestState> = {
      animator: () => ({ play: async () => undefined }),
    };
    const hooks: GameHooks<TestState> = {
      quit: async () => {
        log.push("quit:start");
        await quitGate;
        log.push("quit:end");
      },
      closed: () => {
        log.push("closed");
      },
    };
    const { runtime } = baseRuntime({ presentation, hooks });
    await runtime.mount();

    const quitting = runtime.quit();
    const unmounting = runtime.unmount();
    await Promise.resolve();
    expect(log).toEqual(["quit:start"]);

    finishQuit();
    await Promise.all([quitting, unmounting]);
    expect(log).toEqual(["quit:start", "quit:end", "closed"]);
  });

  it("recreates a view when an entity changes type under the same id", async () => {
    const created: string[] = [];
    const presentation: Presentation<TestState> = {
      views: {
        player: { texture: Texture.WHITE, size: 0.5 },
        token: {
          create() {
            created.push("token");
            return { container: new Container() };
          },
        },
      },
      animator: () => ({ play: async () => undefined }),
    };
    const { runtime } = baseRuntime({ presentation });
    await runtime.mount();
    expect(runtime.viewOf(1)!.container.children.length).toBe(1);

    runtime.dispatch("retype");
    await flush();
    expect(created).toEqual(["token"]);
    expect(runtime.viewOf(1)!.container.children.length).toBe(0);
  });

  it("attaches keyboard listeners to a custom target", async () => {
    const target = new EventTarget();
    const presentation: Presentation<TestState> = {
      animator: () => ({ play: async () => undefined }),
    };
    const { runtime, session } = baseRuntime({ presentation, keyboardTarget: target });
    await runtime.mount();

    press("ArrowRight");
    expect(session.state.entities[0].pos).toMatchObject({ x: 1, y: 1 });

    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
    );
    expect(session.state.entities[0].pos).toMatchObject({ x: 2, y: 1 });
    await flush();
  });

  it("uses the placeholder fallback only when enabled", async () => {
    const withoutFallback = baseRuntime({
      presentation: {
        views: {},
        fallback: "none",
        animator: () => ({ play: async () => undefined }),
      },
    });
    await withoutFallback.runtime.mount();
    const emptyView = withoutFallback.runtime.viewOf(1)!;
    expect(emptyView.container.children).toHaveLength(0);
    await withoutFallback.runtime.unmount();

    const withFallback = baseRuntime({
      presentation: {
        views: {},
        fallback: "placeholder",
        animator: () => ({ play: async () => undefined }),
      },
    });
    await withFallback.runtime.mount();
    const placeholderView = withFallback.runtime.viewOf(1)!;
    expect(placeholderView.container.children.length).toBeGreaterThan(0);
    await withFallback.runtime.unmount();
  });
});
