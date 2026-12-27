# Rigidity — framework specification

Rigidity is a framework for grid-based, turn-based puzzle games built on PixiJS 8,
GSAP 3, and Vite. The goal is that a game author can write only the logical rules
and a level format, and immediately get a playable prototype with default
input, rendering, animation, undo/reset, and a level-editing workbench. Every
layer remains replaceable when a game needs deeper integration.

This document is the agreed design spec recorded before implementation.

## Decisions

- **Stack:** TypeScript, PixiJS 8 (including `Point` in core), GSAP, Vite.
  Runtime dependencies: `pixi.js`, `gsap` (peer), `lodash` (state cloning),
  CodeMirror 6 (editor entry only).
- **Target:** static HTML5 build; the framework itself never assumes a server
  or site-root URL. Hosts may deploy the output to any static path (itch.io zip
  with `index.html` at archive root, relative URLs, `base: "./"`).
- **Integration model:** a game imports the `./core`, `./pixi`, and optional
  `./editor` entries. The framework is consumed as TypeScript source via path
  aliases and bundled into the host's build, so the produced static build is
  self-contained. `pixi.js` and `gsap` must resolve to a single instance.
- **Scope:** in-level gameplay and the reusable level workbench. Menus,
  chapter/level selection UIs, and game-specific tooling stay in the host.
- **Status:** a level has exactly two states, `"unsolved"` and `"solved"`.
  There is no loss status.
- **Types:** types are used where they improve readability and correctness,
  but plumbing stays simple. The level type `L` exists only at the level
  boundary (`Rules`, `LevelFormat`, entry helpers). The state type `S` is the
  single parameter threaded through session, transitions, presentation,
  runtime, and hooks. Actions are strings. Events are plain tagged objects.

## Package layout

```
src/
  core/      # headless: Pixi Point is allowed; no rendering, DOM, or GSAP
  pixi/      # default renderer, animator, input, runtime, play()
  editor/    # CodeMirror workbench for editing and running level text
examples/
  minimal/   # rules-only push puzzle
tests/       # core and example rule tests
```

Package exports: `rigidity/core`, `rigidity/pixi`, `rigidity/editor`.
The editor entry is separate so gameplay builds never pull in CodeMirror
unless the host imports it (typically lazily).

## Core

### State and rules

```ts
export type Direction = "up" | "down" | "left" | "right";
export const DIRECTION_VECTOR: Record<Direction, Point>;

export interface Entity<T extends string = string> {
  id: number;
  type: T;
  pos: Point;
}

export interface GameState {
  map: boolean[][]; // map[y][x], true = walkable; ragged rows allowed
  entities: Entity[];
}

export type GameEvent = { type: string; [key: string]: any };

export interface Rules<L, S extends GameState = GameState> {
  setup(level: L): S;
  step(draft: S, action: string): GameEvent[] | null;
  isSolved(state: S): boolean;
  clone?(state: S): S; // default lodash cloneDeep, preserves Point
}

export function defineRules<L, S extends GameState>(rules: Rules<L, S>): Rules<L, S>;
```

- `L` is always parsed level data. Text is a hand-editable representation
  handled only by `LevelFormat<L>` (`parse(text): L`, optional `stringify`).
- Games extend state and entity types normally.
- State is `cloneDeep`-able plain data: no display objects, DOM, or functions.
  Rules mutate the draft they are given.
- `step` returns `null` for a rejected action (draft discarded, no history, no
  animation), `[]` for an accepted action animated from the entity diff, or
  events consumed by the presentation.
- Entity ids are assigned in `setup`, unique within a state and stable across
  steps.
- The entity diff records `added`, `removed`, `moved`, and `updated` (non-pos
  fields changed) entities automatically.

### Session

```ts
interface Transition<S extends GameState = GameState> {
  kind: "step" | "undo" | "reset";
  action?: string;
  before: S;
  after: S;
  events: GameEvent[];
  diff: EntityDiff;
}

interface SessionOptions {
  history?: boolean;             // default true
  maxHistory?: number;           // default 500
  clearHistoryOnReset?: boolean; // default true
}

createSession<L, S extends GameState>(rules: Rules<L, S>, level: L, opts?: SessionOptions): Session<S>;

class Session<S extends GameState = GameState> {
  readonly state: S;
  readonly initial: S;
  readonly status: "unsolved" | "solved";
  readonly canUndo: boolean;
  readonly historyLength: number;
  dispatch(action: string): Transition<S> | null;
  undo(): Transition<S> | null;
  reset(): Transition<S> | null;
}
```

- `dispatch` clones state, runs `step` on the draft, discards on `null`,
  otherwise pushes history, computes diff/events, evaluates `isSolved`, and
  returns the transition. Once solved, `dispatch` returns `null`.
- History stores prior state objects. Each dispatch works on a fresh clone, so
  stored states are never mutated afterward.
- `undo`/`reset` return transitions of the same shape. `reset` returns a fresh
  clone of the initial state and clears history by default. With
  `clearHistoryOnReset: false` the pre-reset state is recorded first, so the
  next `undo` reverses the reset and subsequent undos continue back through
  earlier history.

## Pixi runtime

### Layout, theme, stats

- `GameView` renders the board inside its own local container: map floor/grid,
  y-sorted entity layer, overlays, and custom layers. It never assumes
  ownership of the window.
- `GameRuntime` lays the board out in a `viewport` rect inside the host's
  stage (fit/center or fixed cell size). `runtime.setViewport(rect)` relays it
  out. Hosts can place the board to one side and render stats, HUD, or panels
  in the remaining space, updating them from transition hooks.
- `play()` is the convenience wrapper: it owns a full-window Pixi application
  and mounts the runtime.
- Theme: cell width, fit mode (and max scale), background, floor and grid
  colors, font family, timing (`move`, `spawn`, `remove`, `ease`). Defaults
  give a readable dark board; hosts override via `theme`.

### Entity views

```ts
type TextureRef = Texture | string;

interface EntitySpriteSpec<S> {
  texture: TextureRef | ((entity: Entity, state: S) => TextureRef | undefined);
  size?: number; // width as fraction of a cell, aspect preserved
  anchor?: [number, number];
  offset?: [number, number]; // cells
  alpha?: number | ((entity: Entity, state: S) => number);
  tint?: number | ((entity: Entity, state: S) => number);
  zBias?: number;
  visible?: boolean | ((entity: Entity, state: S) => boolean);
}

interface EntityView {
  container: Container;
  update?(entity: Entity, state: S, transition?: Transition<S>): void;
  destroy?(): void;
  managed?: boolean; // default true: runtime positions and z-sorts
}

interface EntityViewFactory<S> {
  create(ctx: ViewContext<S>, entity: Entity): EntityView;
}
```

- `views` maps entity type to a sprite spec or a factory. Specs wrap the
  supplied texture in a `Sprite` and apply placement; the framework never
  invents entity graphics. Factories are the full Pixi escape hatch.
- If a type has no view, the runtime draws a debug placeholder tile with the
  entity type initial, unless `fallback: "none"`. This exists only so
  rules-only prototypes are visible.
- Entity z-index is `pos.y * 1000 + zBias` in a sortable container. Layers and
  overlays set explicit z-indices.
- Per-transition lifecycle: create added views; update surviving views to
  after-state props while moved containers stay at before positions; if a
  surviving entity's `type` changed, replace its view from the new type's
  definition; update overlays and layers; play the animator; finalize by
  destroying removed views and snapping transforms.
- Rules may add or remove entities, but games that keep entities for the whole
  level can hide them through their views (`visible`, `alpha`, or
  `texture: undefined`) instead of deleting them.

### Overlays, layers, animator, input

- `overlays`: cell overlays defined by a boolean mask or point iterable, color,
  alpha, and z-index (e.g. lights-off masks).
- `layers`: `{ zIndex?, create(ctx) => { container, update?(state, transition?),
destroy?() } }` for traces, board-attached decorations, etc.
- Default animator: tween `diff.moved` with GSAP, pop added views, fade
  removed views. Custom animator: `(ctx) => { play(transition), cancel?() }`.
  The default animator is exported for delegation.
- Input: default arrows/WASD → `"up" | "down" | "left" | "right"`, `z` undo,
  `r` reset, `q` quit. Keymap remappable; keyboard can be disabled for
  host-driven input, and `keyboardTarget` scopes listeners (default window).
  Editable targets and key repeat are ignored. Input is locked during
  animations and once solved.

### Hooks

```ts
interface GameContext<S extends GameState = GameState> {
  session: Session<S>;
  runtime: GameRuntime<S>;
}

interface GameHooks<S extends GameState = GameState> {
  start?(ctx: GameContext<S>): Awaitable<void>;
  transition?(t: Transition<S>, ctx: GameContext<S>): Awaitable<void>;
  solved?(t: Transition<S>, ctx: GameContext<S>): Awaitable<void>;
  quit?(ctx: GameContext<S>): Awaitable<void>;
  closed?(ctx: GameContext<S>): Awaitable<void>;
}
```

- `start`: after mount, before input is enabled.
- `transition`: after each applied, animated step/undo/reset.
- `solved`: after the transition and `transition` hook of the step that made
  the level solved.
- `quit`: immediately when quit is requested, before teardown; cancels
  in-flight animation. Used for host navigation.
- `closed`: after input detach, view destruction, and cleanup.
- Hooks may be synchronous or async (return a Promise) and are awaited in
  order. Each hook's error is logged in isolation, so a failing `transition`
  hook does not skip `solved`, and teardown still runs. `unmount()` requested
  while a `quit` hook is pending waits for `quit` to finish before `closed`.
  They live on runtime/workbench options, not in core `Session`.

### Entry points

```ts
play<L, S extends GameState>(rules: Rules<L, S>, level: L, options?: PlayOptions<S>): Promise<GameHandle<S>>;
play<S extends GameState>(session: Session<S>, options?: PlayOptions<S>): Promise<GameHandle<S>>;

new GameRuntime<S>({ session, stage, presentation, viewport, hooks, keyboard, keyboardTarget });
// mount(), unmount(), setViewport(rect), quit(), dispatch(action), undo(), reset()
// viewOf(entityId), state, status, inputEnabled, currentViewport
```

- `viewport` is required on `GameRuntime`; hosts set it to the part of the stage
  reserved for the board and call `setViewport(rect)` on resize. `play()` defaults it to
  the application screen.
- `play()` also has a pre-built-session overload (used by the workbench to surface
  `setup` errors before mounting) and accepts `container`, `resizeTo`, and `onClosed`.
  With an explicit `viewport`, resize tracking is left to the host; otherwise `play()`
  follows window resizes and observes element `resizeTo` targets with `ResizeObserver`.
  The full-window wrapper also accepts `sessionOptions` for the rules/level overload.
- Theme includes `backgroundAlpha`; sprite `size` defaults to `0.9`; anchors default to
  `[0.5, 0.5]`. Custom view factories may provide `zBias(entity, state)`.
- `GameEvent` payload fields are `unknown`, so consumers narrow event data before use;
  finite states (`SessionStatus`, `TransitionKind`, fallback mode) are string literal
  unions rather than runtime `enum`s.

## Workbench editor (`rigidity/editor`)

```ts
mountWorkbench<L, S extends GameState>({
  rules,
  format,                   // LevelFormat<L>: parse(text) -> L
  initialText,
  presentation,
  hooks,
  language?, extensions?,   // optional CodeMirror language/theme extensions
  storageKey?,              // optional localStorage draft
  container?,
  keyboard?,
});
```

- CodeMirror 6 full-screen editor (line numbers, history, selection,
  indentation, wrapping) with a Play button and `Mod-/` (shown as `Ctrl-/` or
  `⌘/` by platform).
- Run parses text through `format.parse`, creates a session (`rules.setup`),
  and mounts gameplay via `play(session, ...)`. Parse and setup errors appear
  in a status bar, never `alert`. Quitting (`q` or **Back to editor**) returns
  to the editor with the text intact; status shows `Solved.` on completion.
- Draft persistence is optional and tolerates unavailable storage.
- Handle: `element`, `editor`, `getText()`, `setText()`, `run()`, `destroy()`,
  `focus()`.

## Examples

- `examples/minimal`: a parsed-level push-blocks-to-goals puzzle that runs
  rules-only (debug placeholders), demonstrating typed rules, diff animation,
  undo/reset, and solved handling. The demo page also offers the workbench via
  `#editor`.

## Shadowban port (postponed)

Shadowban stays in its own repository and consumes Rigidity through source
aliases; Rollup inlines the framework into shadowban's static bundle. The
planned mapping, kept here for when the port starts:

- `src/logic/world.ts` → `src/game/rules.ts`: plain state with Pixi `Point`
  entities, `ShadowbanLevel` input, `setup`, `step`, `isSolved`; preserve the
  push chains, lights/countdown/trace, ghost boxes, buttons/gates, reverse
  gates, and ordered events (`move`, `shadow`, `button`, `gate`, `light`) used
  by the custom animator. `restore()` is removed; undo/reset come from
  `Session`.
- `src/logic/level-parser.ts` → `src/game/level.ts`: produces parsed
  `ShadowbanLevel` data plus a `LevelFormat`; text parsing stays at the host
  and editor boundary.
- `src/util.ts`: removed in favour of `Direction`, vectors, and BFS from
  `rigidity/core`.
- `src/scenes/level.ts`: split into `src/game/presentation.ts` (sprite specs
  and tints/anchors, lights-off overlay, trace layer, shadow tooltip, custom
  GSAP animator matching the old `handleAnim` and win animation) and a thin
  `Scene` adapter around `GameRuntime` (preload host assets, set the board
  viewport, forward resize, navigate from `hooks.solved`, leave immediately
  from `hooks.quit`).
- `src/scenes/level-editor.ts`: replaced by `mountWorkbench` with the existing
  `sdb-lang.ts` / `sdb-theme.ts` passed as `language` / `extensions`; loaded
  lazily for `#editor` so CodeMirror stays out of the gameplay bundle.
- `src/scenes/level-select.ts` and `src/main.ts`: pass parsed levels into
  `createSession` / `play`; chapter metadata and `.sdb` text are compiled into
  a generated module instead of being fetched at runtime.
- Static / itch.io fixes applied during the port: Vite `base: "./"`, no
  root-absolute `/levels/...` fetches or `/assets/` HTML patching, hash/query
  routing instead of `location.pathname`, zip with `index.html` at archive
  root, no root-relative URLs in the built files, and a smoke test from a
  nested static subpath.
- Parity: capture scripted state/event traces from the existing `World`
  (basic moves, buttons/gates, lights-off, ghost boxes, reverse gates,
  rejected actions, undo/reset) and replay them through the new rules; add
  rule tests plus a parse+setup test over every level.

## Implementation status

- Implemented in this repository: `src/core`, `src/pixi`, `src/editor`,
  `examples/minimal`, the `scripts/pack-static.mjs` static zip/URL check, and the
  test suites under `tests/`.
- Verified with `npm run check`, `npm run pack`, and a manual browser smoke test of
  the built demo served from a nested static subpath (gameplay, solving, workbench
  parse error, Ctrl-/ play, quit back to editor).
- Shadowban has not been rewritten; that work remains postponed by request.

## Out of scope for now

- Porting shadowban onto Rigidity (postponed; its UI scenes and level select
  remain in the shadowban repository).
- Networked features, sounds, touch gestures, and non-grid games.
