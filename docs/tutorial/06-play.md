# 6. Put the board on screen

Our rules can move pieces inside a state, but the page still shows nothing. It is time to give the puzzle a **presentation**: the part of the game that decides how everything looks and which keys mean what. Let’s start with simple visuals and controls, and let Rigidity fill in the rest.

## Describe how pieces look

We create `src/presentation.ts` and give each entity type a visual:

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

We can think of `entityVisuals` as a lookup table for drawing. When the game needs to draw something with `type: "box"`, it looks here to find out what a box looks like. A `"player"` uses the player entry, and so on. We are using tinted white squares for our first version, which is enough to see the game working:

- `size` is how much of its cell the square fills. Goals are smaller so a box or player can sit on top without hiding them completely.
- `tint` sets the color, and `alpha` makes goals slightly see-through.
- `order` decides who is drawn on top when two pieces share a cell. Goals should sit behind boxes, and boxes behind the player, so the piece on top stays visible.

If a piece’s type is missing from this table, Rigidity simply does not draw it. It will not invent placeholder art for us.

## Connect keys to moves

Rigidity does not silently assume that arrow keys mean movement. We have to say which keys send which actions, and that is probably a good thing: it makes the controls visible in one place. Let’s add an `input` section to the same presentation object:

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

Every key in `actions` is paired with one of our `Direction` values. When the player presses that key, Rigidity will try to perform that direction as a turn. The `undo`, `reset`, and `quit` lists do the same for those built-in controls. If we leave a key out, it does nothing.

## Start the game

We have rules and a presentation, so let’s bring them together in `src/main.ts`:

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

A `game` is simply the two halves we have built: rules for what happens, presentation for how it looks and feels. Calling `play` brings the game to life. It creates the canvas inside `#app`, turns our starting text into a state, draws the entities using `entityVisuals`, runs turns through `pushRules`, and listens for keys using `input`. It also keeps the canvas fitted to `#app` and paints the background color we passed.

You may notice everything we did _not_ have to specify. We never said how many pixels a cell should be, how the floor should look, or how long a move should animate. Rigidity has sensible defaults for those: it fits the board into the available space, draws a simple floor and grid, and uses its default animator to slide pieces between cells and fade them when they appear or disappear. We will see later that any of those defaults can be replaced when we want something different.

Let’s run the page. Arrows or WASD move the player, `z` undoes, `r` resets, and `q` quits. While a piece is sliding, Rigidity will not begin another move—so turns cannot overlap—but undo, reset, and quit still work and take over immediately.

Let's try a small experiment about drawing order. We push the player onto a goal, then change the player’s `order` from `2` to `-1`. The goal now has the higher order, so it draws on top of the player. Changing it back to `2` makes the player reappear on top.
