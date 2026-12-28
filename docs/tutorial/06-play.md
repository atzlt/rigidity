# 6. Put the board on screen

Our puzzle now has rules, but we cannot see it yet. Let's give Rigidity a **presentation**: the part that decides how the game looks and which keys control it.

## Describe how pieces look

Let's create `src/presentation.ts` with a visual for each entity type:

```ts
import { Texture } from "pixi.js";
import type { Direction } from "rigidity/core";
import type { Presentation } from "rigidity/pixi";
import type { PushState } from "./level";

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
};
```

`entityVisuals` connects logical entity types to drawings. A `"box"` entity gets the box visual, a `"player"` gets the player visual, and so on. For now we use tinted white squares, which are enough to see the game:

- `size` tells us how much of a cell the square fills. Smaller goals leave room for pieces standing on them.
- `tint` is the color.
- `alpha` makes goals slightly transparent.
- `order` decides what draws on top when two pieces share a cell. Goals are behind boxes, and boxes are behind the player.

If an entity type is missing from `entityVisuals`, nothing is drawn for it. Rigidity does not invent placeholder art.

## Connect keys to moves

Rigidity does not guess keyboard bindings. Let's add an `input` section to the same object:

```ts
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
```

Each key in `actions` is paired with one of our `Direction` values. Pressing that key asks the rules to try that direction. The `undo`, `reset`, and `quit` lists bind keys to those built-in controls. Any key we do not list does nothing.

## Start the game

Let's replace `src/main.ts`:

```ts
import type { Direction } from "rigidity/core";
import { play, type Game } from "rigidity/pixi";
import { parseLevel, starterLevelText, type PushState } from "./level";
import { pushPresentation } from "./presentation";
import { pushRules } from "./rules";

const game: Game<PushState, Direction> = {
  rules: pushRules,
  presentation: pushPresentation,
};

const status = document.getElementById("status")!;
status.textContent = "Arrows/WASD move · Z undo · R reset · Q quit";

void play(game, parseLevel(starterLevelText), {
  container: document.getElementById("app")!,
  resizeTo: document.getElementById("app")!,
  background: 0x0b1220,
});
```

A **game** is just rules plus presentation. `play` starts it:

- It creates the visible canvas and places it inside `#app`.
- It turns our level text into the starting state and starts playing that level.
- It shows entities using `entityVisuals`, listens for keys using `input`, and runs turns through `pushRules`.
- It keeps the canvas sized to `#app` and uses `0x0b1220` as the background color.

We have not said how many pixels a cell is, how the floor should look, or how pieces should slide. Rigidity fills those in with defaults: it fits the board into the available space, draws a simple floor and grid, and animates deltas. We can replace those defaults later.

Let's run the page. Arrows or WASD move, `z` undoes, `r` resets, and `q` quits. While a piece is sliding, Rigidity will not start another move, so turns cannot overlap. Undo, reset, and quit still work during a slide and take over immediately.

Let's push the player onto a goal, then change the player's `order` from `2` to `-1`. The goal now draws over the player instead of under them. Let's put it back to `2`.
