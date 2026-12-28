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

Then run `npm install`. Your code imports the package's three entry points by name:

```ts
import { defineRules, createSession } from "rigidity/core";
import { play, GameRuntime } from "rigidity/pixi";
// Lazily in editor routes:
const { mountWorkbench } = await import("rigidity/editor");
```

No TypeScript `paths` or bundler aliases are required. TypeScript with `"moduleResolution": "bundler"` reads the package's `exports` map, and Vite compiles the package's TypeScript source as part of your build. `pixi.js` and `gsap` are peer dependencies: the host installs them, which also supplies your code's Pixi/GSAP types. Rigidity's own dependencies (`lodash`, and CodeMirror packages used only by the editor entry) are installed automatically with the package.

Rigidity targets Vite-compatible bundlers that can compile TypeScript source from installed packages. If you use another bundler or build chain, make sure it can process `.ts` files from `node_modules/rigidity` (or add an equivalent transpilation step for that package); there is no separate prebuilt JS export.

## One copy of shared dependencies

PixiJS and GSAP keep module-level state/classes that must come from one copy in your bundle. Install them once in the host with version ranges compatible with Rigidity's peer ranges. With npm/pnpm/yarn hoisting there is normally a single copy under your project's `node_modules`; no extra configuration is needed.

If your dependency tree ends up with multiple versions or copies (for example because another package depends on a different major version), align the versions and verify with `npm ls pixi.js gsap` (or your package manager's equivalent). Avoid duplicating their code through vendoring or unrelated aliases. The goal is one resolved copy of each package, which is the default for a normal install.

## Host ownership and entry points

The host owns:

- the Pixi `Application` (unless using `play()`), stage, HUD, menus, level select, and responsive layout;
- asset preloading and texture/alias registration;
- level loading/selection and any progression, settings, or game-wide history;
- constructing initial game states and sessions, and deciding when to mount or quit.

Rigidity's runtime owns the board subtree inside its viewport, entity/layer views, overlays, input listeners on the configured target, animations, and hooks.

Use `rigidity/core` in headless tests/tools without loading Pixi; use `rigidity/pixi` for gameplay presentation; import `rigidity/editor` lazily when an editor is available. The editor entry is separate so gameplay-only bundles don't include CodeMirror.

For host layout, construct `GameRuntime` with a stage and a viewport rectangle and forward resize events with `setViewport`. For a full-window prototype, `play()` creates the application and tracks resizes for you. See [chapter 11](./11-runtime-and-input.md).

## Assets

Entity art is always supplied by the host (sprite textures or factory drawing); Rigidity does not fetch or generate art. Common patterns:

- Preload textures with Pixi `Assets` and pass aliases or `Texture` instances into sprite specs. `ViewContext.texture` checks Pixi's `Assets` cache for aliases and falls back to `Texture.from(ref)`; an explicit `await Assets.load(...)` before mounting avoids race conditions.
- Bundle images as static assets and reference them with relative URLs or import URLs, registering aliases in a Pixi manifest/bundle if desired.
- Pack many sprite images into a spritesheet for production to reduce HTTP requests. This is a host build concern; Rigidity resolves the aliases/textures you provide.
- Remember relative URLs in static builds (see below). Avoid absolute `/assets/...` paths that break when the game is served from a subpath.

Pixi `Application.init` background etc. is handled by `play()` using the resolved presentation theme background; the runtime draws its own board background rect within the viewport. If your host creates its own app, initialize it with the desired canvas/background settings.

## Levels

Level text is host data. Its flow is `text → format.parse → initial state S → createSession/play`. Common ways to supply text:

- **Bundle static levels eagerly:** `import levelText from "./levels/01.sdb?raw"` (Vite `?raw`) bundles the text into the main JS. This eliminates per-level network fetches and is a good default for small games with static levels. A generated index can import all level files eagerly.
- **Lazy import level chunks:** use dynamic imports per level/chapter if initial bundle size matters more than request count; each chunk fetch is still a normal relative asset URL.
- **Fetch at runtime:** call your own API/server or load a file relative to the page; parse the response with `format.parse`. Rigidity does no level fetching itself.
- **Editor-authored localStorage drafts:** use the workbench `storageKey`; the host decides whether to export/save drafts elsewhere.

Keep parsing at the boundary and handle parse/session-creation exceptions in host UI (the workbench does this for its own status bar). When bundling levels into JS, make sure the source text is available at build time and tests/typecheck still cover parsers/rules separately.

## Static deployment

Rigidity targets static HTML5 deployments. For reliable hosting under arbitrary paths (including itch.io zips and nested subpaths):

- Set Vite's `base: "./"` in the host build so generated HTML references `./assets/...` relative to the page location.
- Avoid root-absolute URLs (`/assets/...`, `/levels/...`) in HTML, CSS, JS fetches, or runtime URLs. Use relative URLs or bundled imports. If your host uses routing, prefer hash or query routing rather than `location.pathname` assumptions.
- Package `index.html` at the archive root with the asset directory alongside it. Hosts that serve the zip from a nested path will then load resources correctly.
- Serve over HTTP(S) or a static file server; opening `index.html` via `file://` won't work because ES modules/canvas assets are subject to file URL restrictions.
- A host packaging script can build `dist/`, reject root-relative asset references (a grep for `="/` or `url(/` in built output catches most issues), and zip the output with `index.html` at the root. Keep the packaging check in your own build pipeline.

Source maps, minification, and chunk splitting are standard Vite/host concerns. Dynamic imports (like the editor entry) produce separate chunks fetched relative to the base; verify your static host preserves relative URLs and MIME types for JS/assets.

## Testing integration

Useful host-level checks:

- Import `rigidity/core` in headless Vitest and test rules/sessions directly (no DOM/Pixi).
- Import `rigidity/pixi` in jsdom/browser tests or a smoke script; mount a runtime with a fixed presentation and assert actions/view updates.
- Build the production bundle with `base: "./"`, serve `dist/` from a nested path, and smoke test load, input, undo/reset, a solve, workbench open/error/play/quit (if editor included), and network/console output for missing assets or root-relative fetches.
- Verify a single installed version of Pixi/GSAP (`npm ls pixi.js gsap`) if you have other dependencies that might pin different versions.

## Common pitfalls

- **Forgetting peer dependencies.** Install `pixi.js` and `gsap` explicitly. If your package manager warns about unmet peers, resolve them in the host rather than relying on accidental transitive installs.
- **Publishing/runtime tooling that expects prebuilt JS.** This package exposes TypeScript source entry points; use a bundler that compiles them (Vite/Vitest do by default) or add transpilation for `node_modules/rigidity`. For TypeScript, use `moduleResolution: "bundler"` or another resolver that understands `exports`.
- **Duplicate Pixi/GSAP versions.** Install compatible versions and check your package manager's resolution. Don't vendor copies or split their imports.
- **Hard-coded root URLs breaking itch.io/nested hosting.** Use `base: "./"`, relative imports, and hash/query routing.
- **Eagerly bundling everything.** Level text is usually small and worth eager bundling to avoid network requests; images/spritesheets and the editor (CodeMirror) are better split or packed. Measure bundle size vs requests for your game.
- **Serving `file://`.** Use a local static server during development/build preview.
- **Importing the editor eagerly.** `import { mountWorkbench } from "rigidity/editor"` pulls CodeMirror into the initial bundle; dynamic import keeps it in a separate chunk.

## Summary

- Install `rigidity`, `pixi.js`, and `gsap` as project dependencies; import from `rigidity/core`, `rigidity/pixi`, and lazily `rigidity/editor`.
- No path aliases, `paths` mappings, or special bundler config are required with a Vite/TypeScript setup.
- The host owns application/stage/HUD/assets/level selection; bundle level text or fetch it as host code, preload or pack textures, lazy-load the editor.
- Static deployment: `base: "./"`, relative URLs, static server, `index.html` at zip root; test from a nested path.

Next, [chapter 15](./15-boundaries.md) lists deliberate limits and extension points.
