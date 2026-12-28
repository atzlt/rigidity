# 6. Put the board on screen

## Describe how entities look

Create `src/presentation.ts` with visuals for the three entity types:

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

Each key in `entityVisuals` matches an entity `type` from state, and tells the renderer what that entity looks like. `Texture.WHITE` is a reusable white square; `tint` colors it, `size` is a fraction of the cell, and `alpha` makes goals subtler. `order` settles overlaps in the same row: goals draw behind boxes, and boxes behind the player, so a player standing on a goal stays visible.

An entity type without an entry draws nothing. The framework does not invent placeholder art.

## Connect keys to actions

Add `input` to the same presentation object:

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

Every key maps to a `Direction` action, checked by TypeScript. Undo, reset, and quit are optional key lists. There are no implicit bindings; a key only works if it appears here or in these lists.

## Mount the game

Replace `src/main.ts`:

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

`game` joins the logical rules with the visual presentation. `play` does the plumbing: it creates a Pixi `Application`, a session for the initial state, and a runtime that reconciles visuals, input, and animation. The host supplies the page elements and canvas background.

Nothing in the presentation specified cell size, floor drawing, or movement animation. Defaults handle those: projection fits the map into the viewport, layers draw a board then an entity layer, and the default animator slides moved hosts between cells.

Run the page and press arrows or WASD. `z` undoes, `r` resets, `q` quits. Moves wait while a transition runs; undo, reset, and quit still work and interrupt the animation.

Try this: push the player onto a goal, then change `player`'s `order` to `-1`. The goal should now cover the player because it draws later in the row. Restore `order: 2`.
