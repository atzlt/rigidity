# 6. Put the board on screen

Rules work in cells; the screen works in pixels. A `Presentation` connects them: it maps each entity type to a visual, maps keyboard keys to typed actions, and supplies projection, layers, animator, and lifecycle. Most of those have working defaults.

## Describe how entities look

Create `src/presentation.ts` with sprite visuals first:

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

`entityVisuals` keys match logical entity `type`. A sprite spec draws a tinted `Texture.WHITE`: `size` is a fraction of the projected cell, `tint` colors it, and `order` breaks overlap ties within a row (goals behind boxes behind player). An entity type without a visual draws nothing.

## Connect keys to actions

Keyboard input is explicit and typed, so add `input` to the same object:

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

Every key value must be a `Direction`. Undo, reset, and quit bindings are optional lists; omitted keys do nothing.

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

A `Game` pairs rules with presentation. `play` creates the Pixi `Application`, creates a session from `game.rules` and the initial state, mounts a runtime, and returns a handle. The host supplies the container, resize target, and canvas background.

Defaults fill the visual gaps:

- `projection` fits and centers the map in the viewport.
- `layers` draws `boardLayer()` then `entityLayer()`.
- `animator` moves hosts between projected cells and fades spawns/despawns.

Press arrows or WASD. `z` undoes, `r` resets, `q` quits. The runtime rejects moves while an animation runs or the level is solved; undo, reset, and quit stay available and cancel active animation.

Change the box `order` to `0.5` and tint to green to see how ordering separates overlapping entities.
