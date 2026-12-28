# 7. Put the board on screen

The logic works headlessly. In this chapter you describe a presentation and mount the game with `play(game, initialState, options)`. You will use the defaults for projection, board drawing, entity layer, and animator, plus simple sprite visuals and explicit input bindings.

## Describe the presentation

Create `src/presentation.ts`:

```ts
import { Texture } from "pixi.js";
import type { Direction } from "rigidity/core";
import { createDefaultAnimator, type Presentation } from "rigidity/pixi";
import type { PushState } from "./state";

export const pushPresentation: Presentation<PushState, Direction> = {
  entityVisuals: {
    goal: {
      texture: Texture.WHITE,
      size: 0.5,
      alpha: 0.45,
      tint: 0x3d8f6f,
      order: 0,
    },
    box: {
      texture: Texture.WHITE,
      size: 0.78,
      tint: 0xd98a3a,
      order: 1,
    },
    player: {
      texture: Texture.WHITE,
      size: 0.86,
      tint: 0x4ea8de,
      order: 2,
    },
  },
  animator: createDefaultAnimator<PushState, Direction>({
    timing: { move: 0.12, spawn: 0.18, remove: 0.12, ease: "power1.out" },
  }),
  input: {
    actions: {
      ArrowUp: "up",
      ArrowDown: "down",
      ArrowLeft: "left",
      ArrowRight: "right",
      w: "up",
      W: "up",
      s: "down",
      S: "down",
      a: "left",
      A: "left",
      d: "right",
      D: "right",
    },
    undo: ["z", "Z"],
    reset: ["r", "R"],
    quit: ["q", "Q"],
  },
};
```

A `Presentation<S, A>` is the whole visual-side configuration:

- `entityVisuals` maps entity types to sprite specs or `EntityVisual` factories. Here `Texture.WHITE` is tinted to draw simple colored tiles; there is no framework placeholder fallback.
- `animator` configures timing for the default animator. Movement, property tweens, and spawn/despawn host fades work because the animator is present.
- `input` explicitly binds keys to typed `Direction` actions and optional undo/reset/quit keys. There are no implicit keyboard defaults.
- `projection` is omitted, so the default `fitProjection()` fits and centers the grid in the viewport.
- `layers` is omitted, so the default stack `[boardLayer(), entityLayer()]` draws the floor/grid and mounts entity visuals.

There is no theme object: cell geometry comes from the projection, board colors from `boardLayer` options, visual colors from the visuals themselves, and animation timing from the animator.

## Mount the game

Replace `src/main.ts` with this entry point:

```ts
import { play } from "rigidity/pixi";
import type { Direction, GameState } from "rigidity/core";
import { parsePushLevel, starterLevelText } from "./level";
import { pushPresentation } from "./presentation";
import { pushRules, type PushState } from "./rules";

const game = { rules: pushRules, presentation: pushPresentation };

async function boot(): Promise<void> {
  const status = document.getElementById("status");
  const container = document.getElementById("app");
  if (!status || !container) throw new Error("Missing #status or #app element");
  status.textContent = "";

  const initialState: PushState = parsePushLevel(starterLevelText);
  await play(game, initialState, {
    container,
    resizeTo: container,
    background: 0x0b1220,
    hooks: {
      solved() {
        status.textContent = "Solved!";
      },
    },
  });
}

void boot().catch((error) => {
  console.error(error);
  const status = document.getElementById("status");
  if (status) status.textContent = `Failed to start: ${String(error)}`;
});
```

Important pieces:

- `game` is a `Game<PushState, Direction>`: `{ rules, presentation }`.
- `parsePushLevel(starterLevelText)` produces the initial `PushState` passed to `play`.
- `play(game, initialState, options)` creates a Pixi `Application`, creates the session from `game.rules` and the initial state, mounts a `GameRuntime`, and sizes it to `container`. It returns a `GameHandle` (`app`, `session`, `runtime`, `destroy`).
- `background` is host-owned canvas background passed to Pixi.
- Because the canvas fills `#app`, give the host container a nonzero CSS size; otherwise the measured viewport is zero.

## Play it

Start the dev server if it is not running:

```bash
npm run dev
```

Open the page. You should see a centered board with default floor/grid, colored square tiles for goals, boxes, and the player, and animations on moves. Try:

1. Press `→`. The player moves and pushes the first box onto a goal; its host moves to the next projected cell over `timing.move`.
2. Press `←`, then `↓`, then `→` to solve the level. The status shows `Solved!` after the solved hook runs.
3. Press `z` to undo the final move.
4. Press `r` to reset.
5. Press `q` to quit; runtime teardown runs and the canvas is destroyed.

Game actions wait while a transition/animation is busy (and while solved). Undo, reset, and quit remain available during animation; starting undo/reset cancels the in-flight animation and starts the new transition.

> **Ordering:** the runtime orders entity hosts by projected row first, then their visual `order` value. Goals (`order: 0`) draw behind boxes (`1`), which draw behind the player (`2`), so a player on a goal remains visible.

## Try it yourself

Change the animator's `timing.move` to `0.5` and move the player; movement becomes noticeably slower. Then replace the omitted projection with `fixedProjection({ cellSize: 48 })` imported from `rigidity/pixi`: the grid keeps 48px cells centered in the viewport instead of scaling to fit. Try composing `translateProjection` or `reflectProjection` around it.

## Checkpoint

- [ ] `npm run dev` shows the push puzzle board with colored entity tiles and a default floor/grid.
- [ ] Arrow keys/WASD move the player, boxes push, and movement animates.
- [ ] `z` undoes, `r` resets, `q` quits teardown.
- [ ] You can point to where projection, board/entity layers, visual specs, and input bindings are configured.

The game is playable, but entity tiles are simple tinted squares. Next, draw real entity visuals with custom factories.
