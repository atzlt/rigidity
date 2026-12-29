# Rigidity

Rigidity is a framework for grid-based, turn-based puzzle games built on PixiJS 8, GSAP 3, and Vite. A game author writes logical rules and a level format; Rigidity supplies the session (state, dispatch, undo, reset, solved status), a default Pixi presentation and animator, input, viewport-aware board layout, lifecycle hooks, and a CodeMirror level workbench. Every presentation layer can be replaced when a game needs deeper integration.

## Install

Requirements: Node 22.22+ or 24.15+ and a Vite-compatible TypeScript project.

```bash
npm install @atzlt/rigidity pixi.js gsap
```

`pixi.js` and `gsap` are peer dependencies and must be installed in your project. Rigidity is consumed through three package entry points:

```ts
import { Point } from "pixi.js";
import { defineRules, type Entity, type GameState } from "@atzlt/rigidity/core";
import { play, type EntityVisuals, type Game } from "@atzlt/rigidity/pixi";

// Lazily, when an editor route is needed:
const { mountWorkbench } = await import("@atzlt/rigidity/editor");
```

Rigidity ships TypeScript source through its `exports` map; Vite compiles it with your game code, and TypeScript `moduleResolution: "bundler"` reads the package types directly. No path aliases or special bundler configuration are needed.

## Minimal example

```ts
import { Point } from "pixi.js";
import { defineRules, type Entity, type GameState } from "@atzlt/rigidity/core";
import { play, type EntityVisuals, type Game } from "@atzlt/rigidity/pixi";

interface Player extends Entity {
  type: "player";
}

interface State extends GameState {
  entities: Player[];
}

const rules = defineRules<State, string>({
  step() {
    return null;
  },
  isSolved() {
    return false;
  },
});

const initialState: State = {
  map: [
    [false, false, false],
    [false, true, false],
    [false, false, false],
  ],
  entities: [{ id: 1, type: "player", pos: new Point(1, 1) }],
};
const entityVisuals: EntityVisuals<State, string> = {
  player: { texture: "player", size: 0.9 },
};
const game: Game<State, string> = { rules, presentation: { entityVisuals } };

await play(game, initialState, {
  container: document.getElementById("app")!,
  resizeTo: document.getElementById("app"),
});
```

## Documentation

The source repository contains a hands-on tutorial, advanced example, in-depth guide, and generated API reference. They are not included in the npm package.

## AI Usage

The first version of the code is extracted by AI from a game I written by hand. Later refinements annd documentations are created entirely by AI but steered by human reviews and audits.
