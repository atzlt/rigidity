# Rigidity

Rigidity is a framework for grid-based, turn-based puzzle games built on PixiJS 8,
GSAP 3, and Vite. A game author writes logical rules and a level format; Rigidity
supplies the session (state, dispatch, undo, reset, solved status), a default Pixi
presentation and animator, input, viewport-aware board layout, lifecycle hooks, and a
CodeMirror level workbench. Every layer can be replaced when a game needs deeper
integration.

The agreed design is recorded in [SPEC.md](./SPEC.md). The framework, minimal example,
tests, and static-itch packaging are implemented. Porting **shadowban** onto Rigidity is
intentionally postponed; shadowban is untouched.

## Quick start

Requirements: Node 22.22+ or 24.15+ for the dev/test toolchain (Vite 8 needs
Node 20.19+ or 22.12+; jsdom 31, used only for tests, needs the newer range).

```bash
npm install
npm run dev          # demo at http://localhost:5173; workbench at /#editor
npm run test         # Vitest
npm run check        # typecheck, oxlint, Prettier check, tests, production build
npm run pack         # build + zip dist/ into rigidity-demo.zip with index.html at root
```

| Script                 | Purpose                                                         |
| ---------------------- | --------------------------------------------------------------- |
| `npm run dev`          | Vite dev server for the minimal demo and workbench              |
| `npm run build`        | Typecheck and build the static demo into `dist/` (`base: "./"`) |
| `npm run pack`         | Build, verify there are no root-relative URLs, write the zip    |
| `npm run test`         | Vitest (core, runtime under jsdom, workbench, minimal rules)    |
| `npm run test:watch`   | Vitest watch mode                                               |
| `npm run typecheck`    | `tsc --noEmit`                                                  |
| `npm run lint`         | oxlint over `src`, `examples`, `tests`                          |
| `npm run format`       | Prettier write                                                  |
| `npm run format:check` | Prettier check                                                  |
| `npm run check`        | Everything above except `pack`                                  |

Production dependencies are kept current: PixiJS 8.24, GSAP 3.15, Vite 8.4, TypeScript
7.1, Vitest 5.1, CodeMirror 6, lodash 4.18, fflate 0.8 (zip). `typescript-eslint` does
not yet accept TypeScript 7, so linting uses oxlint.

## Minimal example

`examples/minimal` is a rules-only push puzzle. It defines no entity graphics at all;
the dev placeholder fallback draws tinted initial tiles so the rules can be played
immediately.

```ts
// examples/minimal/rules.ts
export interface PushState extends GameState {
  entities: Entity[];
  playerId: number;
}

export const pushRules = defineRules<PushLevel, PushState>({
  setup(level) {
    const state: PushState = { map: cloneMap(level.map), entities: [], playerId: 0 };
    for (const goal of level.goals) addEntity(state, { type: "goal", pos: goal.clone() });
    for (const box of level.boxes) addEntity(state, { type: "box", pos: box.clone() });
    state.playerId = addEntity(state, { type: "player", pos: level.player.clone() }).id;
    return state;
  },
  step(draft, action) {
    if (!isDirection(action)) return null; // rejected
    const player = entityById(draft, draft.playerId)!;
    const target = stepPos(player.pos, action);
    if (!isWalkable(draft.map, target)) return null;
    const box = entitiesOfType(draft, "box").find((e) => samePos(e.pos, target));
    const deltas: Delta[] = [{ type: "move", id: player.id, to: target }];
    if (box) {
      const beyond = stepPos(target, action);
      if (!isWalkable(draft.map, beyond)) return null;
      if (entitiesOfType(draft, "box").some((e) => samePos(e.pos, beyond))) return null;
      box.pos = beyond;
      deltas.push({ type: "move", id: box.id, to: beyond });
    }
    player.pos = target;
    return deltas; // ordered rule-emitted deltas drive the animator
  },
  isSolved(state) {
    const goals = entitiesOfType(state, "goal");
    const boxes = entitiesOfType(state, "box");
    return boxes.length > 0 && boxes.every((box) => goals.some((g) => samePos(g.pos, box.pos)));
  },
});
```

```ts
// examples/minimal/level.ts — text is handled only at the boundary
export const pushFormat: LevelFormat<PushLevel> = {
  parse: parsePushLevel, // "######\n#.@$G#\n#..$G#\n######\n"
  stringify: stringifyPushLevel,
};
```

```ts
// examples/minimal/main.ts — rules + parsed level -> playable prototype
const level = pushFormat.parse(starterLevelText);
await play(pushRules, level, { presentation: pushPresentation, container: stage, resizeTo: stage });
```

## Core (`rigidity/core`)

Headless apart from Pixi's `Point` type; no DOM, rendering, or GSAP.

- **State** is mutable plain data: `{ map: boolean[][], entities: Entity[] }` plus whatever
  a game adds. `map[y][x]` marks walkable cells; ragged rows are allowed. State must be
  `cloneDeep`-able (no DOM, display objects, or functions).
- **`Entity`** is `{ id: number; type: string; pos: Point }` plus optional game fields.
  Ids are assigned in `setup` and stay stable. `addEntity`, `removeEntity`, `entityById`,
  `entitiesAt`, `findEntity`, `findEntities`, and `entitiesOfType` are provided.
- **`Rules<L, S>`** has `setup(level)`, `step(draft, action)`, `isSolved(state)`, and an
  optional custom `clone`. `step` mutates the draft and returns `null` for a rejected
  action, or an ordered `Delta[]` for an accepted action. A `Delta` is a plain tagged
  object with `unknown` payload fields (e.g. `{ type: "button", id }`). Rules emit deltas
  explicitly instead of relying on a before/after comparison: two actions can reach the
  same end state while producing different deltas. `Rules` receives parsed level data,
  never text.
- **Conventional deltas**: `{ type: "move", id, to }` is animated by the default
  animator (`MoveDelta`, `isMoveDelta`); `{ type: "spawn", id }` and
  `{ type: "despawn", id }` fade in/out; `{ type: "update", id, changes }` records changed
  entity fields as `{ [field]: { before, after } }` (`UpdateDelta`, `isUpdateDelta`) for
  custom animators. Every other delta is preserved in order for custom animators and
  hooks. `undo` and `reset` have no rule action, so `Session` derives their deltas by
  diffing `before` and `after`: `spawn` for added entities, `despawn` for removed entities,
  `move` for position changes, and `update` for every other changed entity field such as
  opacity or color.
- **`Session<S>`** (`createSession(rules, level)`):
  - `dispatch(action)` clones the current state, runs `step` on the draft, discards the
    draft on `null`, records history, recomputes status, and returns a
    `Transition<S> | null`. Once solved, dispatch returns `null`.
  - `undo()` / `reset()` return transitions too. History is unbounded. `reset` does not
    clear history: it records the pre-reset state, so the next undo reverses the reset and
    older history remains available.
  - Status is only `"unsolved" | "solved"`.
- **`Transition<S>`** is `{ kind: "step" | "undo" | "reset", action?, before, after,
deltas }`.
- **Geometry helpers**: `Direction` (`"up" | "down" | "left" | "right"`), `DIRECTION_VECTOR`,
  `toVec`, `add`, `stepPos`, `samePos`, `isDirection`, `gridWidth`, `gridHeight`,
  `isWalkable`, `maskToPoints`, and a generic `bfs`.
- **`LevelFormat<L>`** is `{ parse(text): L, stringify?(level): L }`. Parsing errors are
  ordinary exceptions; the workbench displays them in its status bar.

The level type `L` appears only in `Rules`, `LevelFormat`, and entry helpers. `S` is the
single state generic threaded through session, transitions, presentation, runtime, and
hooks. The current API passes actions and directions as strings; that representation is
not a compatibility guarantee.

## Presentation and runtime (`rigidity/pixi`)

```ts
const presentation: Presentation<PushState> = {
  theme: { cellWidth: 40, fit: true, maxScale: 2, backgroundAlpha: 1, timing: { move: 0.12 } },
  views: {
    player: {
      texture: playerTexture, // Texture, asset alias, or URL; or (entity, state) => ...
      size: 0.9, // width as a fraction of a cell; default 0.9
      tint: (entity) => (entity.type === "player" ? 0xffffff : 0xdde6ff),
      zBias: 5,
    },
    gate: {
      create(ctx, entity) {
        const container = new Container();
        // ... build custom Pixi display objects that update from state ...
        return {
          container,
          update(next, state, transition) {},
          destroy() {},
        };
      },
    },
  },
  overlays: [{ mask: (state) => state.darkness, color: 0x000000, alpha: 0.7 }],
  layers: [{ zIndex: 1500, create(ctx) { /* trace layer, tooltip, etc. */ } }],
  animator: (ctx) => ({ play: async (transition) {}, cancel() {} }),
  fallback: "placeholder", // default; "none" disables the dev placeholder
  keymap: { actions: { k: "up" }, undo: ["z"], reset: ["r"], quit: ["q"] },
};
```

**Entity visuals** are game-provided. A `views` entry is either a sprite spec (`texture`
plus `size`, `anchor`, `offset`, `alpha`, `tint`, `zBias`, `visible`, each optionally a
function of `(entity, state)`) or a factory returning `{ container, update?, destroy?,
managed?, zBias? }`. Rigidity never invents entity graphics. When a type has no view, a
debug placeholder tile (type initial) is drawn unless `fallback: "none"`. Sprite specs
anchor at `[0.5, 0.5]` by default; `[0, 0]` puts the image top-left at the cell's
top-left. Hosts can preload assets with Pixi `Assets` and pass `Texture` instances (or
cache aliases).

**Rendering stack**: `GameRuntime` owns a root container with a background and a board
container placed inside the host-provided viewport rect. The board holds the floor, grid,
y-sorted entity layer (`zIndex = pos.y * 1000 + zBias`), custom layers (default
`zIndex: 1000`), and cell overlays (default `zIndex: 2000`). With `fit: true`, the board
is scaled to fit the viewport, capped at `maxScale`, and centered; `setViewport(rect)`
re-lays it out. The map is treated as static board geometry after mount.

**Transition lifecycle**: reconcile views by entity id (new views created at after-state
positions; surviving views receive after-state props while their containers stay at
before positions; removed views remain until finalize) → update overlays and layers with
`(afterState, transition)` → run the animator with `transition.deltas` → finalize (destroy
removed views, snap all surviving views to after-state positions and props) →
`hooks.transition` → `hooks.solved` if this step solved the level. For `step` transitions
the runtime never infers movement from before/after positions: a changed position without
a corresponding delta is snapped at finalize, not animated. (`undo`/`reset` transitions
carry the session-diffed deltas described above.) Input is locked while a transition is
animating or after solving. If an entity keeps its id but changes `type`, the runtime
destroys its old view and creates one from the new type's definition. Rules that never
delete entities can keep inactive ones in state and hide them through their views
(`visible`, `alpha`, or `texture: undefined`).

**Animator**: the default delta animator (`createDefaultAnimator`) tweens containers
named by `move` deltas with GSAP, fades `spawn`/`despawn` targets, and ignores other
deltas, using `theme.timing`. A custom animator factory receives an `AnimatorContext`
with `theme`, `cellSize`, `context` (`ViewContext`), `session`, live `views` by entity id,
`positionOf`, and `snap(state)`. Its `play(transition)` returns a promise; `cancel()` must
resolve any pending `play`. Undo and reset arrive as ordinary transitions
(`kind: "undo" | "reset"`) with session-diffed deltas (`spawn`, `despawn`, `move`, and
`update`), so a custom animator can react to property changes or delegate to
`createDefaultAnimator`. Loading the Pixi entry registers GSAP's `PixiPlugin`, so custom
animators can use `pixi: { ... }` GSAP properties without registering it themselves.

**Hooks** (all optional; each may be synchronous or return a Promise):

| Hook         | When                                                                                  |
| ------------ | ------------------------------------------------------------------------------------- |
| `start`      | After mount, before input is enabled                                                  |
| `transition` | After each step/undo/reset has been applied and animated                              |
| `solved`     | After the transition and `transition` hook of the step that solved it (fires once)    |
| `quit`       | Immediately on a quit request, before teardown; animator is cancelled first           |
| `closed`     | After input is detached, views are destroyed, and cleanup is done (also on `unmount`) |

Hooks run one at a time, in the order above; an async hook is awaited before the next
stage (and in the case of `start`, before input is enabled). Each hook error is logged
independently, so a failing `transition` hook does not prevent `solved` from running.
`runtime.quit()` and `runtime.unmount()` are idempotent; an `unmount()` requested while a
`quit` hook is pending waits for it, so `closed` still runs after `quit` finishes.
Teardown during an in-flight animation cancels the animation and suppresses the remaining
transition hooks.

**Entry points**:

```ts
// Inside a host that owns its Pixi Application, stage, HUD, and layout:
const session = createSession(rules, level);
const runtime = new GameRuntime({
  session,
  stage, // host Container the board is mounted into
  presentation,
  viewport: { x: 0, y: 0, width: 640, height: 480 }, // e.g. left side of the screen
  hooks: {
    transition(t, ctx) {
      /* e.g. update a host stats panel or inspect t.deltas */
    },
    solved(t, ctx) {
      /* show overlay, navigate when a level is finished */
    },
    quit(ctx) {
      /* navigate away immediately */
    },
  },
  keyboard: true, // optional keyboardTarget to scope listeners (default window)
});
await runtime.mount();
window.addEventListener("resize", () => runtime.setViewport(nextRect));
runtime.dispatch("right"); // or runtime.undo(), runtime.reset(), runtime.quit()
```

Hooks are optional async-capable callbacks: write them as ordinary functions if they do
synchronous work, or as `async` functions / functions returning a Promise if they need to
await navigation, animations, or persistence. The runtime awaits each hook before moving
on (and before re-enabling input after `start`).

`runtime.viewOf(entityId)` returns a live `EntityView` for advanced host effects.
`play(rules, level, options)` creates a session and mounts the full-window wrapper;
`play(session, options)` accepts a pre-built session (the workbench uses this so `setup`
errors surface before mounting). It owns a Pixi `Application` appended to
`options.container` (default `document.body`) and sized to `options.resizeTo` (default
`window`), mounts a runtime over the whole screen, tracks window and element-target
resizes (via `ResizeObserver` for element targets) unless an explicit `viewport` is
given, and returns `{ app, session, runtime, destroy }`. `destroy()` tears down the
runtime and app.

Default keys: arrows/WASD → `up`/`down`/`left`/`right`; `z` undo; `r` reset; `q` quit.
Keymap overrides merge over the defaults for actions; `undo`/`reset`/`quit` replace their
key lists. Key repeat, modifier chords, and editable targets are ignored. `keyboard:
false` disables the listener so a host can drive `dispatch`/`undo`/`reset` itself;
`keyboardTarget` scopes the keyboard listener to a specific element or event target
(default `window`).

## Level workbench (`rigidity/editor`)

```ts
const workbench = mountWorkbench({
  rules: pushRules,
  format: pushFormat,
  initialText: starterLevelText,
  presentation: pushPresentation,
  hooks, // optional game hooks; start/transition/solved/quit/closed are forwarded
  language: myCodeMirrorLanguage, // optional syntax highlighting
  extensions: [myTheme], // optional extra CodeMirror extensions
  storageKey: "my-game:draft", // optional localStorage draft
  container, // optional positioned element; defaults to a full-screen overlay
  title: "Push puzzle — workbench",
  keyboard: true,
});
```

- Full-screen CodeMirror 6 editor (line numbers, history, selection, indentation, bracket
  matching, autocompletion, line wrapping via `basicSetup`), a **Play** button, and
  **Ctrl-/** (`Mod-/`; shown as **⌘/** on macOS).
- Running parses with `format.parse`, builds a session with `createSession` (so `setup`
  errors are caught too), and mounts `play(session, ...)` inside the workbench. Parse and
  setup errors appear in the status bar; the editor stays open and nothing uses `alert`.
- The status bar shows `Solved.` when the level is solved; quitting (`q` or the **Back to
  editor** button) cancels gameplay and returns to the editor with the text intact.
- Drafts are stored as raw text under `storageKey`; unavailable storage is ignored.
- The handle exposes `element`, `editor` (`EditorView`), `getText()`, `setText()`,
  `run()`, `destroy()`, and `focus()`.
- `rigidity/editor` is a separate entry. Import it dynamically so gameplay bundles never
  include CodeMirror; the demo does `await import("../../src/editor")` only for `#editor`.

## Using Rigidity from a game

Rigidity is consumed as TypeScript source via aliases and bundled into the host's build,
so a deployed static build has no runtime or build-time dependency on this folder:

```ts
// vite.config.ts of the host game
import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  resolve: {
    alias: {
      rigidity: fileURLToPath(new URL("../games/rigidity/src", import.meta.url)),
    },
    dedupe: ["pixi.js", "gsap"],
  },
});
```

```json
// tsconfig.json paths
{ "compilerOptions": { "paths": { "rigidity/*": ["../games/rigidity/src/*"] } } }
```

The host keeps a single copy of `pixi.js` and `gsap` (peer dependencies here). Import
`rigidity/core`, `rigidity/pixi`, and lazily `rigidity/editor`. The host owns menus,
asset preloading, HUD elements outside the board viewport, and level selection; it passes
parsed levels to `createSession`/`play` and may retain game-specific language packages
for the workbench via `language`/`extensions`.

## Static hosting and itch.io

- `base: "./"` is set in `vite.config.ts`; the built `index.html` references
  `./assets/...`. Nothing fetches levels or assets from root-absolute paths.
- `npm run pack` zips `dist/` with `index.html` at the archive root and fails if the HTML
  or JS/CSS contains root-relative asset references. `PACK_VERBOSE=1` lists entries.
- Verified from a nested static subpath: `dist/` served at
  `http://127.0.0.1:8765/games/rigidity/` in headless Firefox loaded the canvas board,
  accepted keyboard play to a solved state, switched to the workbench, showed a parse
  error in the status bar, ran a newly typed level via Ctrl-/, and returned to the editor
  on `q`, with no console errors.
- A static file server is required (Vite dev server for development); opening
  `index.html` via `file://` is not a target because ES modules are blocked there.

## Repository layout

```
games/rigidity/
  SPEC.md                 agreed design spec
  index.html              minimal demo entry
  src/core/               geometry, entities, rules, session
  src/pixi/               theme, input, view types, views, overlays, layers,
                          animator, runtime, play
  src/editor/             CodeMirror workbench
  examples/minimal/       rules-only push puzzle + level format + demo page
  scripts/pack-static.mjs static zip + root-relative URL check
  tests/                  core, runtime (jsdom), workbench (jsdom), minimal rules
```

## Known boundaries

- Gameplay and the workbench only; menus, chapter/level select, audio, touch gestures,
  and non-grid games are out of scope.
- `GameState.map` is static geometry after mount; it cannot grow or shrink mid-level.
- The placeholder fallback is a development aid, not an art system; provide `views` (or
  `fallback: "none"`) for real visuals.
- Shadowban's port (rules, presentation, scene adapter, static level bundling) remains
  planned but is not part of this repository state.
