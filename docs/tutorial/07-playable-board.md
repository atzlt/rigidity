# 7. Put the board on screen

The logic works headlessly. In this chapter you will describe a presentation and mount the game with `play()`. Until you supply entity art, Rigidity's development placeholder fallback draws a tile for each entity, so you can already see and play the puzzle.

## Describe the presentation

Create `src/presentation.ts` with a theme and the placeholder fallback:

```ts
import type { Presentation } from "rigidity/pixi";
import type { PushState } from "./rules";

export const pushPresentation: Presentation<PushState> = {
  theme: {
    cellWidth: 48,
    fit: true,
    maxScale: 2.5,
    background: 0x0b1220,
    backgroundAlpha: 1,
    floor: 0x1c2940,
    gridColor: 0x7f93ae,
    gridAlpha: 0.25,
    timing: { move: 0.12, spawn: 0.18, remove: 0.12, ease: "power1.out" },
  },
  fallback: "placeholder",
};
```

A `Presentation` is the whole visual-side configuration: theme, entity views, overlays, layers, animator, fallback mode, and keymap. Everything is optional. Here we give only a theme and rely on defaults for the rest.

- `cellWidth` is the base cell size in board-local pixels. With `fit: true`, the board scales up or down to fit the viewport, capped at `maxScale`.
- `background`, `floor`, `gridColor`, and `gridAlpha` draw the board's backdrop, walkable cells, and grid.
- `timing` controls default animation durations and easing; right now only the move timing is observable.
- `fallback: "placeholder"` draws a tinted square with the first letter of the entity type (`G`, `B`, `P`) for types with no view. It is a development aid, not an art system.

## Mount the game

Replace `src/main.ts` with the full entry point:

```ts
import { play } from "rigidity/pixi";
import { parsePushLevel, starterLevelText } from "./level";
import { pushPresentation } from "./presentation";
import { pushRules } from "./rules";

async function boot(): Promise<void> {
  const status = document.getElementById("status");
  const container = document.getElementById("app");
  if (!status || !container) throw new Error("Missing #status or #app element");
  status.textContent = "";

  const initialState = parsePushLevel(starterLevelText);
  await play(pushRules, initialState, {
    presentation: pushPresentation,
    container,
    resizeTo: container,
  });
}

void boot().catch((error) => {
  console.error(error);
  const status = document.getElementById("status");
  if (status) status.textContent = `Failed to start: ${String(error)}`;
});
```

There are two important things in this snippet:

- `parsePushLevel(starterLevelText)` produces the initial `PushState` passed to `play`. `play` creates a session from the rules and that state.
- `play(rules, initialState, options)` creates a Pixi `Application`, builds a `Session` from that state, mounts a `GameRuntime` inside `container`, and sizes it to `container`. It returns a `GameHandle` (`app`, `session`, `runtime`, `destroy`) that a larger host can keep if it needs programmatic control.

Because the canvas is appended to `#app`, and `#app` has `width: 100vw; height: 100vh`, the board has room to fit. If you forget the CSS size, the canvas may have zero size and look blank.

## Play it

Start the dev server if it is not running:

```bash
npm run dev
```

Open the page. You should see a centered board with the four rows of the starter level. The two goals and two boxes show as colored initial tiles, and an undo/reset of the player moves the appropriate entities. Use the arrow keys or WASD. Try:

1. Press `→` once. The player moves and pushes the first box onto the top goal; its transition is animated over `timing.move`.
2. Press `←`, then `↓`, then `→` to solve the level.
3. Press `z` to undo the final move.
4. Press `r` to reset the level.
5. Press `q` to quit; the runtime tears down the canvas.

Game action keys only act when no transition is running. Undo, reset, and quit remain available even during an animation; `r` or `z` cancels an in-flight animation and starts the new transition.

> **Why does the placeholder show one tile per entity?** The board renders entities in an entity layer sorted by `pos.y`. Two entities in the same cell, such as the player moving over a goal, are both drawn; their order is controlled by `zBias`. Real views make this readable in the next chapter.

## Try it yourself

Change `theme.timing.move` to `0.5`, restart or let Vite reload, and move the player. The move should become noticeably slower. Then change `fit: false` and set `cellWidth` to `64`; the board uses fixed-size cells instead of scaling to the container.

## Checkpoint

- [ ] `npm run dev` shows the push puzzle board with placeholder tiles.
- [ ] Arrow keys/WASD move the player, boxes push, and the move animation runs.
- [ ] `z` undoes, `r` resets, and `q` quits teardown.
- [ ] You can point out which option controls cell size, scaling, and fallback placeholders.

The game is playable, but the entity tiles are placeholders. Next, draw real entity views.
