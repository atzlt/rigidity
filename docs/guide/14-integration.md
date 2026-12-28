# 14. Integration and deployment

Rigidity is distributed as a package with three entry points. This chapter covers installation, peer dependencies, host responsibilities, asset and level packaging, and static deployment.

## Installing the package

Install `rigidity` together with its peer dependencies `pixi.js` and `gsap`:

```bash
npm install rigidity pixi.js gsap
```

Or declare them in the host's `package.json`:

```json
{
  "dependencies": {
    "gsap": "^3.15.1",
    "pixi.js": "^8.24.0",
    "rigidity": "^0.1.0"
  }
}
```

Then run `npm install`. Imports use the package's entry points by name:

```ts
import { defineRules, createSession } from "rigidity/core";
import { play, GameRuntime, createDefaultAnimator } from "rigidity/pixi";
// Lazily in editor routes:
const { mountWorkbench } = await import("rigidity/editor");
```

No TypeScript `paths` or bundler aliases are required. TypeScript with `"moduleResolution": "bundler"` reads the package `exports` map, and Vite compiles the package's TypeScript source as part of your build. `pixi.js` and `gsap` are peer dependencies installed by the host, which also supplies their types. Rigidity's own dependencies (`lodash`, and CodeMirror packages used only by the editor entry) are installed automatically with the package.

Rigidity targets Vite-compatible bundlers that compile TypeScript source from installed packages. Other build chains need equivalent handling for `.ts` files from `node_modules/rigidity`; there is no separate prebuilt JS export.

## One copy of shared dependencies

PixiJS and GSAP keep module-level state/classes that should come from one copy in the bundle. Install them once in the host with versions compatible with Rigidity's peer ranges. With normal npm/pnpm/yarn hoisting there is one copy under the project's `node_modules`; no extra configuration is required.

If the dependency tree has multiple versions or copies (for example another package pins a different major), align versions and verify with `npm ls pixi.js gsap`. Avoid vendoring or unrelated aliases; the goal is one resolved copy of each package.

## Host ownership and entry points

The host owns:

- the Pixi `Application` (unless using `play()`), stage, HUD, menus, level select, page CSS, and responsive layout;
- canvas background color and external page/title styling;
- asset preloading and texture/alias registration;
- level loading/selection and progression, settings, or game-wide history;
- constructing initial game state, knowing `Game<S, A>`, and deciding when to mount/quit;
- styling the workbench's semantic DOM.

Rigidity's runtime owns the game scene subtree inside its viewport: projection, ordered layers, entity visuals and hosts, input listeners on the configured target, animations, presentation lifecycle, and hooks.

Use `rigidity/core` in headless tests/tools without loading Pixi; use `rigidity/pixi` for gameplay presentation; import `rigidity/editor` lazily when an editor is available. The editor entry is separate so gameplay-only bundles do not include CodeMirror.

For host layout, construct `GameRuntime` with a stage and viewport rectangle and forward resize events with `setViewport`. For standalone applications, `play()` creates the application and tracks resizes by default. See [chapter 11](./11-runtime-and-input.md).

## Assets

Entity art and layer drawings are always supplied by the host/game; Rigidity does not fetch or generate art. Common patterns:

- Preload textures with Pixi `Assets` and pass aliases or `Texture` instances into sprite specs. `VisualContext.texture` checks Pixi's `Assets` cache for aliases and falls back to `Texture.from(ref)`; explicitly `await Assets.load(...)` before mounting avoids race conditions.
- Bundle images as static assets and reference them with relative URLs or import URLs, registering aliases in a Pixi manifest/bundle if desired.
- Pack many sprite images into a spritesheet for production to reduce HTTP requests. This is a host build concern; Rigidity resolves the aliases/textures you provide.
- Remember relative URLs in static builds. Avoid absolute `/assets/...` paths that break under subpaths.

Canvas background and page CSS are host-owned. `play()` accepts a `background?: ColorSource` option passed to Pixi `Application.init`. If your host creates its own application, initialize background/renderer options there. Board appearance comes from `boardLayer` options or custom layers, not a global theme.

## Levels

Level text is host data. Its flow is `text → format.parse → initial state S → GameRuntime/play`. Common ways to supply text:

- **Bundle static levels eagerly:** `import levelText from "./levels/01.sdb?raw"` (Vite `?raw`) bundles text into main JS. Good for small games with static levels.
- **Lazy import level chunks:** use dynamic imports per level/chapter when initial bundle size matters more than request count; chunks remain normal relative asset URLs.
- **Fetch at runtime:** call your own API/server or load a file relative to the page; parse with `format.parse`. Rigidity does not fetch levels.
- **Editor-authored localStorage drafts:** use workbench `storageKey`; host decides whether to export/save elsewhere.

Keep parsing at the boundary and handle parse/session-creation exceptions in host UI. The workbench does this in its status bar. When bundling levels into JS, make sure source text is available at build time and tests/typecheck cover parsers/rules separately.

## Static deployment

Rigidity targets static HTML5 deployments. For reliable hosting under arbitrary paths (including itch.io zips and nested subpaths):

- Set Vite's `base: "./"` so generated HTML references `./assets/...` relative to the page.
- Avoid root-absolute URLs (`/assets/...`, `/levels/...`) in HTML, CSS, JS fetches, or runtime URLs. Use relative URLs or bundled imports. Prefer hash/query routing over `location.pathname` assumptions.
- Package `index.html` at archive root with the asset directory alongside it.
- Serve over HTTP(S) or a static file server; `file://` fails due to ES module/canvas asset restrictions.
- A host packaging script can build `dist/`, reject root-relative asset references, and zip output with `index.html` at the root. Keep this check in the host pipeline.

Source maps, minification, and chunk splitting are standard Vite/host concerns. Dynamic imports like the editor entry produce separate relative chunks; verify the static host preserves MIME types and relative URLs.

## Testing integration

Useful host-level checks:

- Import `rigidity/core` in headless Vitest and test rules/sessions directly (no DOM/Pixi).
- Import `rigidity/pixi` in jsdom/browser tests or a smoke script; mount a runtime with a fixed presentation/projection and assert actions, layer order, projection/host positions, and lifecycle ordering.
- Build the production bundle with `base: "./"`, serve `dist/` from a nested path, and smoke test load, input, undo/reset, a solve, workbench open/error/play/quit (if editor included), and console/network output for missing assets or root-relative fetches.
- Verify one installed version of Pixi/GSAP (`npm ls pixi.js gsap`) when other dependencies might pin versions.

## Common pitfalls

- **Forgetting peer dependencies.** Install `pixi.js` and `gsap` explicitly. Resolve peer warnings in the host.
- **Publishing/runtime tooling expecting prebuilt JS.** This package exposes TypeScript source entry points; use a bundler that compiles them (Vite/Vitest by default) or add transpilation. Use a resolver that understands `exports`.
- **Duplicate Pixi/GSAP versions.** Install compatible versions and check resolution. Do not vendor copies or split imports.
- **Hard-coded root URLs breaking nested hosting.** Use `base: "./"`, relative imports, and hash/query routing.
- **Eagerly bundling everything.** Level text is usually worth eager bundling; images/spritesheets and editor (CodeMirror) are better split/packed. Measure bundle size vs requests.
- **Serving `file://`.** Use local static server for dev/build preview.
- **Importing the editor eagerly.** `import { mountWorkbench } from "rigidity/editor"` pulls CodeMirror into the initial bundle; dynamic import keeps it separate.

## Summary

- Install `rigidity`, `pixi.js`, and `gsap` as project dependencies; import from `rigidity/core`, `rigidity/pixi`, and lazily `rigidity/editor`.
- No path aliases, `paths` mappings, or special bundler config are required with Vite/TypeScript.
- The host owns application/stage/background/HUD/assets/page CSS/level selection; Rigidity owns projection, layers, visuals, animation, input, hooks, and presentation lifecycle.
- Static deployment: `base: "./"`, relative URLs, static server, `index.html` at zip root; test from nested path.

Next, [chapter 15](./15-boundaries.md) lists deliberate limits and extension points.
