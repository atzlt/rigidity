# Rigidity

Rigidity is a framework for grid-based, turn-based puzzle games built on PixiJS 8, GSAP 3, and Vite. A game author writes logical rules and a level format; Rigidity supplies the session (state, dispatch, undo, reset, solved status), a default Pixi presentation and animator, input, viewport-aware board layout, lifecycle hooks, and a CodeMirror level workbench. Every presentation layer can be replaced when a game needs deeper integration.

## Install

Requirements: Node 22.22+ or 24.15+ and a Vite-compatible TypeScript project.

```bash
npm install rigidity pixi.js gsap
```

`pixi.js` and `gsap` are peer dependencies and must be installed in your project. Rigidity is consumed through three package entry points:

```ts
import { Point } from "pixi.js";
import { defineRules, type Entity, type GameState } from "rigidity/core";
import { play, type EntityVisuals, type Game } from "rigidity/pixi";
import { Point } from "pixi.js";
// Lazily, when an editor route is needed:
const { mountWorkbench } = await import("rigidity/editor");
```

Rigidity ships TypeScript source through its `exports` map; Vite compiles it with your game code, and TypeScript `moduleResolution: "bundler"` reads the package types directly. No path aliases or special bundler configuration are needed.

## Minimal example

```ts
import { defineRules, type Entity, type GameState } from "rigidity/core";
import { play, type EntityVisuals, type Game } from "rigidity/pixi";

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

The [tutorial](./docs/tutorial/index.md) builds a complete push puzzle from scratch, moving from headless rules and tests through Pixi views, hooks, custom animation, and the workbench.

## Examples

- **[Minimal example](./examples/minimal/main.ts)** — the tutorial project. Run `npm run dev` and open the root page; append `?editor` for the level workbench.
- **[Advanced example](./examples/advanced/main.ts)** — colored cells that tint the background, a custom board layer, entrance and exit animations, and portals between separate per-level states. A host game controller tears down one level and mounts the next, with global undo and per-level reset. Run `npm run dev` and open `/advanced.html` (or `dist/advanced.html` after a build).

## Documentation

- **[Tutorial](./docs/tutorial/index.md)** — a hands-on build of a playable puzzle.
- **[Advanced tour](./docs/advanced-tour/index.md)** — a concise tour of the advanced example: custom layers, multi-level portals, global undo, and local reset.
- **[Guide](./docs/guide/index.md)** — a 15-chapter in-depth guide to the execution model, rules, sessions, deltas, presentation, animation, runtime, hooks, editor, integration, and design boundaries.
- **[API reference](./docs/reference/index.md)** — generated from the public source exports and their JSDoc comments.

The documentation is a VitePress site under `docs/`.
