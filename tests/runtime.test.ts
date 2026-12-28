// @vitest-environment jsdom
import { Container, Graphics, Sprite, Texture } from "pixi.js";
import { Point } from "pixi.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addEntity,
  createSession,
  defineRules,
  entityById,
  isWalkable,
  removeEntity,
  stepPos,
  type Direction,
  type Entity,
  type GameState,
  type SessionHistory,
  type Transition,
} from "../src/core";
import {
  cellRect,
  createDefaultAnimator,
  entityLayer,
  fixedProjection,
  fitProjection,
  GameRuntime,
  reflectProjection,
  scaleProjection,
  translateProjection,
  type AnimatorContext,
  type EntityVisual,
  type GameHooks,
  type Layer,
  type Presentation,
  type VisualContext,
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

const zeroTiming = { move: 0, spawn: 0, remove: 0, ease: "none" };

function fastAnimator() {
  return createDefaultAnimator<TestState, TestAction>({ timing: zeroTiming });
}

function defaultPresentation(
  overrides: Partial<Presentation<TestState, TestAction>> = {},
): Presentation<TestState, TestAction> {
  return {
    projection: fixedProjection({ cellSize: 10, x: 0, y: 0 }),
    entityVisuals: {
      player: {
        texture: Texture.WHITE,
        size: 0.5,
        tint: (entity) => ((entity as TestEntity).charge > 0 ? 0xff0000 : 0xffffff),
        order: 7,
      },
      token: {
        texture: Texture.WHITE,
        size: 0.5,
        tint: 0x00ff00,
        order: 2,
      },
    },
    animator: fastAnimator(),
    input: {
      actions: {
        ArrowRight: "right",
        ArrowLeft: "left",
        ArrowUp: "up",
        ArrowDown: "down",
        k: "right",
        c: "charge",
        s: "solve",
      },
      undo: ["z", "Z", "u"],
      reset: ["r", "R"],
      quit: ["x", "q", "Q"],
    },
    ...overrides,
  };
}

async function waitUntilIdle(runtime: GameRuntime<TestState, TestAction>): Promise<void> {
  await vi.waitFor(() => expect(runtime.inputEnabled).toBe(true), { timeout: 2000 });
}

let activeRuntimes: GameRuntime<TestState, TestAction>[] = [];

function track(runtime: GameRuntime<TestState, TestAction>): GameRuntime<TestState, TestAction> {
  activeRuntimes.push(runtime);
  return runtime;
}

afterEach(async () => {
  for (const runtime of activeRuntimes) await runtime.unmount();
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

function baseRuntime(
  options: {
    presentation?: Presentation<TestState, TestAction>;
    hooks?: GameHooks<TestState, TestAction>;
    keyboard?: boolean;
    keyboardTarget?: EventTarget;
    stage?: Container;
    initialState?: TestState;
    history?: SessionHistory<TestState>;
    viewport?: { x: number; y: number; width: number; height: number };
  } = {},
): {
  runtime: GameRuntime<TestState, TestAction>;
  stage: Container;
  session: ReturnType<typeof createSession<TestState, TestAction>>;
} {
  const stage = options.stage ?? new Container();
  const runtime = track(
    new GameRuntime<TestState, TestAction>({
      game: {
        rules: testRules,
        presentation: options.presentation ?? defaultPresentation(),
      },
      initialState: options.initialState ?? testState(),
      history: options.history,
      stage,
      viewport: options.viewport ?? { x: 0, y: 0, width: 100, height: 100 },
      hooks: options.hooks,
      keyboard: options.keyboard,
      keyboardTarget: options.keyboardTarget,
    }),
  );
  return { runtime, stage, session: runtime.session };
}

function gatedAnimator() {
  let nextGate: Promise<void> | null = null;
  let releases: (() => void)[] = [];
  let playing = 0;
  const seen: Transition<TestState, TestAction>[] = [];
  const releaseAll = () => {
    const pending = releases;
    releases = [];
    for (const release of pending) release();
  };
  return {
    factory: () => ({
      play: async (transition: Transition<TestState, TestAction>) => {
        seen.push(transition);
        playing++;
        const gate = nextGate;
        nextGate = null;
        if (gate) await gate;
        playing--;
      },
      cancel: () => {
        releaseAll();
      },
    }),
    block() {
      nextGate = new Promise<void>((resolve) => {
        releases.push(resolve);
      });
    },
    release() {
      nextGate = null;
      releaseAll();
    },
    seen,
    isPlaying: () => playing > 0,
  };
}

describe("Projection", () => {
  it("fits and centers the grid by default", () => {
    const projected = fitProjection()({
      viewport: { x: 0, y: 0, width: 100, height: 100 },
      columns: 4,
      rows: 2,
    });
    expect(cellRect(projected, 0, 0)).toEqual({ x: 0, y: 25, width: 25, height: 25 });
    expect(cellRect(projected, 3, 1)).toEqual({ x: 75, y: 50, width: 25, height: 25 });
  });

  it("supports fixed, translated, scaled, and reflected projections", () => {
    const layout = {
      viewport: { x: 0, y: 0, width: 100, height: 80 },
      columns: 2,
      rows: 2,
    };
    const fixedFactory = fixedProjection({ cellSize: 10 });
    const fixed = fixedFactory(layout);
    expect(cellRect(fixed, 0, 0)).toEqual({ x: 40, y: 30, width: 10, height: 10 });

    const origin = fixedProjection({ cellSize: 10, x: 0, y: 0 });
    expect(cellRect(translateProjection(origin, { x: 5, y: 6 })(layout), 0, 0)).toEqual({
      x: 5,
      y: 6,
      width: 10,
      height: 10,
    });
    expect(cellRect(scaleProjection(fixedFactory, 2)(layout), 0, 0)).toEqual({
      x: 30,
      y: 20,
      width: 20,
      height: 20,
    });
    expect(cellRect(reflectProjection(fixedFactory, "x")(layout), 0, 0)).toEqual({
      x: 50,
      y: 30,
      width: 10,
      height: 10,
    });
    expect(cellRect(reflectProjection(fixedFactory, "y")(layout), 0, 0)).toEqual({
      x: 40,
      y: 40,
      width: 10,
      height: 10,
    });
  });
});

describe("GameRuntime", () => {
  it("mounts default layers, renders sprite visuals, and runs lifecycle in order", async () => {
    const log: string[] = [];
    const seenTransitions: Transition<TestState, TestAction>[] = [];
    const presentation = defaultPresentation({
      animator: () => ({
        play: async (transition) => {
          seenTransitions.push(transition);
          log.push(`play:${transition.kind}:${transition.action ?? ""}`);
        },
      }),
      lifecycle: {
        enter: () => {
          log.push("enter");
        },
        solved: () => {
          log.push("solved-presentation");
        },
        leave: () => {
          log.push("leave");
        },
      },
    });
    const hooks: GameHooks<TestState, TestAction> = {
      start: () => {
        log.push("start");
      },
      transition: (transition) => {
        log.push(`transition:${transition.kind}:${transition.action ?? ""}`);
      },
      solved: () => {
        log.push("solved-hook");
      },
      quit: () => {
        log.push("quit");
      },
      closed: () => {
        log.push("closed");
      },
    };
    const { runtime, session, stage } = baseRuntime({ presentation, hooks });
    expect(runtime.inputEnabled).toBe(false);
    expect(runtime.dispatch("right")).toBeNull();

    await runtime.mount();
    expect(log).toEqual(["enter", "start"]);
    expect(runtime.inputEnabled).toBe(true);

    const handle = runtime.entity(1)!;
    expect(handle.host).toBeInstanceOf(Container);
    expect(handle.host.position).toMatchObject({ x: 10, y: 10 });
    const visualRoot = handle.visual.root;
    const sprite = visualRoot.children[0] as Sprite;
    expect(sprite).toBeInstanceOf(Sprite);
    expect(handle.visual.content).toBe(sprite);
    expect(sprite.anchor).toMatchObject({ x: 0.5, y: 0.5 });
    expect(sprite.position).toMatchObject({ x: 5, y: 5 });
    expect(sprite.scale.x).toBeCloseTo(5);
    expect(sprite.tint).toBe(0xffffff);

    // Handled keys prevent default and key repeat is accepted.
    const right = press("ArrowRight");
    expect(right.defaultPrevented).toBe(true);
    expect(session.state.entities[0].pos).toMatchObject({ x: 2, y: 1 });
    await flush();
    expect(runtime.inputEnabled).toBe(true);

    press("ArrowRight", { repeat: true });
    await flush();

    // Accepted action updates state; the visual only changes through deltas/tweens.
    runtime.dispatch("charge");
    await flush();
    expect(session.state.entities[0].charge).toBe(1);

    // Modifier combinations and editable targets are ignored.
    const before = session.state.entities[0].pos.clone();
    press("ArrowRight", { ctrlKey: true });
    expect(session.state.entities[0].pos).toMatchObject(before);
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    const editableEvent = press("ArrowRight", { target: input });
    expect(editableEvent.defaultPrevented).toBe(false);
    expect(session.state.entities[0].pos).toMatchObject(before);
    input.remove();

    // Solving runs transition hook, solved presentation, then solved hook.
    runtime.dispatch("solve");
    await flush();
    expect(session.status).toBe("solved");
    expect(log).toEqual([
      "enter",
      "start",
      "play:step:right",
      "transition:step:right",
      "play:step:right",
      "transition:step:right",
      "play:step:charge",
      "transition:step:charge",
      "play:step:solve",
      "transition:step:solve",
      "solved-presentation",
      "solved-hook",
    ]);
    expect(seenTransitions.map((transition) => transition.action)).toEqual([
      "right",
      "right",
      "charge",
      "solve",
    ]);
    expect(runtime.inputEnabled).toBe(false);

    await runtime.quit();
    expect(log.slice(-3)).toEqual(["quit", "leave", "closed"]);
    expect(stage.children).toHaveLength(0);
    expect(handle.host.destroyed).toBe(true);
  });

  it("has no implicit input bindings and respects explicit undo/reset/quit bindings", async () => {
    const log: string[] = [];
    const noInput = baseRuntime({
      presentation: defaultPresentation({ input: undefined }),
    });
    await noInput.runtime.mount();
    const ignored = press("ArrowRight");
    expect(ignored.defaultPrevented).toBe(false);
    expect(noInput.session.state.entities[0].pos).toMatchObject({ x: 1, y: 1 });
    await noInput.runtime.unmount();

    const presentation = defaultPresentation({
      animator: () => ({ play: async () => undefined }),
      input: {
        actions: { k: "right" },
        undo: ["u"],
        reset: ["R"],
        quit: ["x"],
      },
    });
    const hooks: GameHooks<TestState, TestAction> = {
      quit: () => {
        log.push("quit");
      },
      closed: () => {
        log.push("closed");
      },
    };
    const { runtime, session } = baseRuntime({ presentation, hooks });
    await runtime.mount();
    expect(press("k").defaultPrevented).toBe(true);
    expect(session.state.entities[0].pos).toMatchObject({ x: 2, y: 1 });
    await waitUntilIdle(runtime);

    press("u");
    await waitUntilIdle(runtime);
    expect(session.state.entities[0].pos).toMatchObject({ x: 1, y: 1 });
    press("R");
    await waitUntilIdle(runtime);
    expect(session.state.entities[0].pos).toMatchObject({ x: 1, y: 1 });

    press("x");
    await flush();
    expect(log).toEqual(["quit", "closed"]);

    const disabled = baseRuntime({
      presentation,
      keyboard: false,
      keyboardTarget: window,
    });
    await disabled.runtime.mount();
    press("k");
    expect(disabled.session.state.entities[0].pos).toMatchObject({ x: 1, y: 1 });
    await disabled.runtime.unmount();
  });

  it("reconciles added, moved, removed, and retyped hosts around the animator", async () => {
    const log: string[] = [];
    const animator = gatedAnimator();
    const presentation = defaultPresentation({
      animator: animator.factory,
      entityVisuals: {
        player: {
          create() {
            const root = new Container();
            root.label = "player";
            return {
              root,
              update() {
                log.push("player:update-called");
              },
              destroy() {
                log.push("player:destroy");
              },
              order: () => 7,
            };
          },
        },
        token: {
          create() {
            const root = new Container();
            root.label = "token";
            return {
              root,
              update() {
                log.push("token:update-called");
              },
              destroy() {
                log.push("token:destroy");
              },
              order: () => 2,
            };
          },
        },
      },
    });
    const { runtime, session } = baseRuntime({ presentation });
    await runtime.mount();
    log.length = 0;

    // Runtime never calls visual.update on transitions.
    animator.block();
    runtime.dispatch("right");
    expect(animator.isPlaying()).toBe(true);
    const player = runtime.entity(1)!;
    expect(player.host.position).toMatchObject({ x: 10, y: 10 });
    expect(log).toEqual([]);
    animator.release();
    await waitUntilIdle(runtime);
    // This custom animator is a no-op, so it owns (and does not perform) movement.
    expect(player.host.position).toMatchObject({ x: 10, y: 10 });
    expect(log).toEqual([]);
    log.length = 0;

    // Added view exists before the animator and sits at its after cell.
    animator.block();
    runtime.dispatch("spawn");
    const token = session.state.entities.find((entity) => entity.type === "token")!;
    const tokenHandle = runtime.entity(token.id)!;
    expect(tokenHandle.host.position).toMatchObject({ x: 0, y: 0 });
    expect(log).toEqual([]);
    animator.release();
    await waitUntilIdle(runtime);
    expect(log).toEqual([]);

    // Removed view survives until the animator finishes, then is destroyed.
    animator.block();
    runtime.dispatch("despawn");
    expect(runtime.entity(token.id)).toBeDefined();
    expect(log).toEqual([]);
    animator.release();
    await waitUntilIdle(runtime);
    expect(runtime.entity(token.id)).toBeUndefined();
    expect(log).toEqual(["token:destroy"]);
    log.length = 0;

    // A type replacement rebuilds the host visual for the same entity id.
    animator.block();
    runtime.dispatch("retype");
    expect(runtime.entity(1)!.host.children[0].label).toBe("token");
    animator.release();
    await waitUntilIdle(runtime);
    expect(log).toEqual(["player:destroy"]);
  });

  it("moves entity hosts through the projection with the default animator", async () => {
    const presentation = defaultPresentation();
    const { runtime } = baseRuntime({ presentation });
    await runtime.mount();
    const player = runtime.entity(1)!;
    expect(player.host.position).toMatchObject({ x: 10, y: 10 });
    runtime.dispatch("right");
    await waitUntilIdle(runtime);
    expect(player.host.position).toMatchObject({ x: 20, y: 10 });
  });

  it("keeps view-owned appearance separate from runtime host fades and declared tweens", async () => {
    let visual!: EntityVisual<TestState, TestAction>;
    const presentation = defaultPresentation({
      animator: createDefaultAnimator<TestState, TestAction>({
        timing: { move: 0.01, spawn: 0.01, remove: 0.01, ease: "none" },
      }),
      entityVisuals: {
        player: {
          create(_ctx) {
            const root = new Container();
            root.alpha = 0.4;
            visual = {
              root,
              content: root,
              tween: { charge: { target: root, property: "alpha", map: (v) => 0.4 + v * 0.1 } },
              update(entity) {
                root.alpha = 0.4 + (entity as TestEntity).charge * 0.1;
              },
            };
            return visual;
          },
        },
        token: {
          texture: Texture.WHITE,
        },
      },
    });
    const { runtime } = baseRuntime({ presentation });
    await runtime.mount();

    const player = runtime.entity(1)!;
    expect(player.visual.root.alpha).toBeCloseTo(0.4);

    runtime.dispatch("spawn");
    await waitUntilIdle(runtime);
    const token = runtime.session.state.entities.find((entity) => entity.type === "token")!;
    expect(runtime.entity(token.id)!.visual.root.alpha).toBe(1);
    expect(player.visual.root.alpha).toBeCloseTo(0.4);

    runtime.dispatch("charge");
    await waitUntilIdle(runtime);
    expect(player.host.alpha).toBe(1);
    expect(player.visual.root.alpha).toBeCloseTo(0.5);
  });

  it("supports multiple entity layers and ordered custom layers", async () => {
    const order: string[] = [];
    const layouts: string[] = [];
    const customLayer = (name: string) => ({
      create(ctx: VisualContext<TestState>): Layer<TestState, TestAction> {
        order.push(name);
        const root = new Container();
        root.label = name;
        const graphic = new Graphics();
        root.addChild(graphic);
        return {
          root,
          layout() {
            layouts.push(name);
          },
          update(state, transition) {
            root.position.set(
              cellRect(ctx.projection, 0, 0).x,
              transition ? 0 : cellRect(ctx.projection, 0, 0).y,
            );
            root.alpha = state.entities.length > 0 ? 1 : 0.5;
          },
          destroy() {
            order.push(`${name}:destroy`);
          },
        };
      },
    });

    const presentation = defaultPresentation({
      layers: [
        customLayer("background"),
        entityLayer<TestState>({ include: (entity) => entity.type === "player" }),
        customLayer("separator"),
        entityLayer<TestState>({ include: (entity) => entity.type !== "player" }),
        customLayer("overlay"),
      ],
      animator: () => ({ play: async () => undefined }),
    });
    const { runtime } = baseRuntime({ presentation });
    await runtime.mount();

    expect(order).toEqual(["background", "separator", "overlay"]);
    expect(layouts).toEqual(["background", "separator", "overlay"]);
    runtime.setViewport({ x: 0, y: 0, width: 120, height: 90 });
    expect(layouts).toEqual([
      "background",
      "separator",
      "overlay",
      "background",
      "separator",
      "overlay",
    ]);
    const stageRoot = runtime["root"] as Container;
    expect(stageRoot.children.map((child) => child.label)).toEqual([
      "background",
      null,
      "separator",
      null,
      "overlay",
    ]);

    const player = runtime.entity(1)!;
    const firstEntityLayer = stageRoot.children[1] as Container;
    const secondEntityLayer = stageRoot.children[3] as Container;
    expect(player.host.parent).toBe(firstEntityLayer);
    runtime.dispatch("spawn");
    await waitUntilIdle(runtime);
    const token = runtime.session.state.entities.find((entity) => entity.type === "token")!;
    expect(runtime.entity(token.id)!.host.parent).toBe(secondEntityLayer);
    expect(secondEntityLayer.children.map((child) => child.zIndex)).toEqual([0]);

    await runtime.unmount();
    expect(order).toContain("background:destroy");
  });

  it("rejects ambiguous entity layer membership", async () => {
    const presentation = defaultPresentation({
      layers: [entityLayer<TestState>(), entityLayer<TestState>()],
    });
    const { runtime } = baseRuntime({ presentation });
    await expect(runtime.mount()).rejects.toThrow("matches multiple entity layers");
  });

  it("sorts entity hosts by projected row, visual order, and state order", async () => {
    const state = testState();
    state.entities.push(
      { id: 2, type: "token", pos: new Point(2, 1), charge: 0 },
      { id: 3, type: "token", pos: new Point(2, 1), charge: 0 },
      { id: 4, type: "token", pos: new Point(0, 0), charge: 0 },
    );
    const presentation = defaultPresentation({
      entityVisuals: {
        player: { texture: Texture.WHITE, order: 7 },
        token: {
          texture: Texture.WHITE,
          order: (entity) => ((entity as TestEntity).charge > 0 ? 9 : 2),
        },
      },
      layers: [entityLayer<TestState>()],
      animator: () => ({ play: async () => undefined }),
    });
    const { runtime } = baseRuntime({ presentation, initialState: state });
    await runtime.mount();
    const layer = (runtime["root"] as Container).children[0] as Container;
    expect(layer.children.map((child) => child.zIndex)).toEqual([0, 1, 2, 3]);
    const top = runtime.entity(4)!;
    expect(layer.children[0].zIndex).toBe(0);
    expect(layer.children[0]).toBe(top.host);
    // Player (order 7) is above the same-row tokens (order 2), but row 0 is below row 1.
    expect(runtime.entity(1)!.host.zIndex).toBe(3);
    expect(runtime.entity(2)!.host.zIndex).toBe(1);
    expect(runtime.entity(3)!.host.zIndex).toBe(2);
  });

  it("shares one scratch map across visuals, layers, and animators", async () => {
    const seen: Map<unknown, unknown>[] = [];
    const presentation = defaultPresentation({
      entityVisuals: {
        player: {
          create(ctx) {
            seen.push(ctx.shared);
            return { root: new Container(), update() {} };
          },
        },
      },
      layers: [
        {
          create(ctx) {
            seen.push(ctx.shared);
            return { root: new Container() };
          },
        },
        entityLayer<TestState>(),
      ],
      animator: (ctx: AnimatorContext<TestState, TestAction>) => {
        seen.push(ctx.shared);
        return { play: async () => undefined };
      },
    });
    const first = baseRuntime({ presentation });
    await first.runtime.mount();
    expect(seen).toHaveLength(3);
    expect(new Set(seen).size).toBe(1);

    const second = baseRuntime({ presentation });
    await second.runtime.mount();
    expect(seen).toHaveLength(6);
    expect(seen[3]).not.toBe(seen[0]);
  });

  it("uses projection transforms and relayouts on viewport changes", async () => {
    const observed: number[] = [];
    const base = fixedProjection({ cellSize: 10 });
    const presentation = defaultPresentation({
      projection: reflectProjection(translateProjection(base, { x: 5, y: 0 }), "x"),
      entityVisuals: {
        player: {
          create() {
            const root = new Container();
            return {
              root,
              update() {
                root.position.set(0, 0);
                observed.push(0);
              },
              layout(projection) {
                const rect = cellRect(projection, 1, 1);
                observed.push(rect.x);
                root.scale.set(rect.width / 10);
              },
            };
          },
        },
      },
      layers: [entityLayer<TestState>()],
      animator: () => ({ play: async () => undefined }),
    });
    const { runtime } = baseRuntime({ presentation });
    await runtime.mount();
    const handle = runtime.entity(1)!;
    // Fixed 10px cells center at x=30, translate to 35, reflect around x=50.
    expect(handle.host.position).toMatchObject({ x: 45, y: 45 });
    expect(cellRect(runtime.projection, 1, 1).x).toBe(45);
    expect(observed.at(-1)).toBe(45);

    runtime.setViewport({ x: 0, y: 0, width: 200, height: 100 });
    // Recenter to x=80, translate to 85, reflect around the new center x=100.
    expect(cellRect(runtime.projection, 1, 1).x).toBeCloseTo(95);
    expect(handle.host.position.x).toBeCloseTo(95);
    expect(observed.at(-1)).toBeCloseTo(95);
  });

  it("uses default fitted projection when none is supplied", async () => {
    const presentation = defaultPresentation({ projection: undefined });
    const { runtime } = baseRuntime({ presentation });
    await runtime.mount();
    expect(cellRect(runtime.projection, 0, 0)).toEqual({
      x: 0,
      y: 12.5,
      width: 25,
      height: 25,
    });
    expect(runtime.entity(1)!.host.position).toMatchObject({ x: 25, y: 37.5 });
  });

  it("registers and overrides default animator motions", async () => {
    const log: string[] = [];
    const animator = createDefaultAnimator<TestState, TestAction>({ timing: zeroTiming });
    animator.register("charged", (_delta, ctx) => {
      log.push(`custom:${cellRect(ctx.projection, 0, 0).width}`);
    });
    animator.register("spawn", (delta, ctx) => {
      log.push("spawn-override");
      ctx.entity((delta as unknown as { id: number }).id)!.host.alpha = 0.7;
    });
    const presentation = defaultPresentation({ animator });
    const { runtime } = baseRuntime({ presentation });
    await runtime.mount();
    runtime.dispatch("charge");
    await waitUntilIdle(runtime);
    expect(log).toEqual(["custom:10"]);

    runtime.dispatch("spawn");
    expect(log.at(-1)).toBe("spawn-override");
    await waitUntilIdle(runtime);
    const token = runtime.session.state.entities.find((entity) => entity.type === "token")!;
    // The registered motion owns the host alpha; the runtime does not reset it.
    expect(runtime.entity(token.id)!.host.alpha).toBe(0.7);
  });

  it("gates actions during animation while undo/reset interrupt and cancel", async () => {
    const animator = gatedAnimator();
    const presentation = defaultPresentation({ animator: animator.factory });
    const { runtime, session } = baseRuntime({ presentation });
    await runtime.mount();

    animator.block();
    runtime.dispatch("right");
    expect(session.state.entities[0].pos).toMatchObject({ x: 2, y: 1 });
    expect(runtime.dispatch("right")).toBeNull();
    expect(runtime.undo()).not.toBeNull();
    await waitUntilIdle(runtime);
    expect(session.state.entities[0].pos).toMatchObject({ x: 1, y: 1 });

    animator.block();
    runtime.dispatch("right");
    runtime.reset();
    await waitUntilIdle(runtime);
    expect(session.state.entities[0].pos).toMatchObject({ x: 1, y: 1 });
  });

  it("restores a session from supplied history", async () => {
    const { runtime: first, session: original } = baseRuntime();
    await first.mount();
    first.dispatch("right");
    await waitUntilIdle(first);
    first.dispatch("right");
    await waitUntilIdle(first);
    const saved = [...original.history];
    expect(original.historyLength).toBe(2);

    const { runtime, session } = baseRuntime({ history: saved });
    await runtime.mount();
    expect(session.state.entities[0].pos).toMatchObject({ x: 3, y: 1 });
    expect(session.historyLength).toBe(2);
    expect(session.canUndo).toBe(true);

    runtime.undo();
    await waitUntilIdle(runtime);
    expect(session.state.entities[0].pos).toMatchObject({ x: 2, y: 1 });
    expect(session.historyLength).toBe(1);
  });

  it("cancels in-flight animation on quit and preserves hook cleanup", async () => {
    const log: string[] = [];
    let cancelCount = 0;
    let releasePlay: (() => void) | null = null;
    const presentation = defaultPresentation({
      animator: () => ({
        play: () =>
          new Promise<void>((resolve) => {
            releasePlay = resolve;
          }),
        cancel: () => {
          cancelCount++;
          releasePlay?.();
        },
      }),
      lifecycle: {
        leave: async () => {
          await flush();
          log.push("leave");
        },
      },
    });
    const hooks: GameHooks<TestState, TestAction> = {
      quit: async () => {
        await flush();
        log.push("quit");
      },
      closed: () => {
        log.push("closed");
      },
    };
    const { runtime, session } = baseRuntime({ presentation, hooks });
    await runtime.mount();
    runtime.dispatch("right");
    expect(session.state.entities[0].pos).toMatchObject({ x: 2, y: 1 });
    await runtime.quit();
    expect(cancelCount).toBeGreaterThan(0);
    expect(log).toContain("leave");
    expect(log).toContain("quit");
    expect(log.at(-1)).toBe("closed");
  });

  it("isolates transition and presentation lifecycle failures", async () => {
    const log: string[] = [];
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const presentation = defaultPresentation({
      animator: () => ({ play: async () => undefined }),
      lifecycle: {
        solved: () => {
          log.push("presentation-solved");
          throw new Error("presentation boom");
        },
      },
    });
    const hooks: GameHooks<TestState, TestAction> = {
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
    await vi.waitFor(() => expect(log).toEqual(["transition", "presentation-solved", "solved"]));
    expect(errorSpy).toHaveBeenCalledWith("rigidity: transition hook failed", expect.any(Error));
    expect(errorSpy).toHaveBeenCalledWith(
      "rigidity: presentation solved failed",
      expect.any(Error),
    );
    errorSpy.mockRestore();
  });

  it("draws nothing for entity types without a visual definition", async () => {
    const presentation = defaultPresentation({
      entityVisuals: {},
      animator: () => ({ play: async () => undefined }),
    });
    const { runtime } = baseRuntime({ presentation });
    await runtime.mount();
    const handle = runtime.entity(1)!;
    expect(handle.host.children).toHaveLength(1);
    expect(handle.visual.root.children).toHaveLength(0);
  });
});
