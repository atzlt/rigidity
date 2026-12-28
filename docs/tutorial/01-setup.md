# 1. Set up a project

In this chapter you will create a Vite + TypeScript project that installs Rigidity from its package entry points. By the end you will have a dev server running and a page that loads.

## What you need

- Node 22.22+ or 24.15+ for the Vite 8 toolchain.
- A new project folder, for example `push-puzzle`.

## Create the project files

Create a `push-puzzle` directory and add `package.json`:

```json
{
  "name": "push-puzzle",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "test": "vitest run --passWithNoTests",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "gsap": "^3.15.1",
    "pixi.js": "^8.24.0",
    "rigidity": "^0.1.0"
  },
  "devDependencies": {
    "typescript": "^7.1.2",
    "vite": "^8.4.6",
    "vitest": "^5.1.2"
  }
}
```

Install the dependencies:

```bash
cd push-puzzle
npm install
```

`npm install` adds `rigidity` to `node_modules/rigidity` along with its dependencies. Your code imports its three entry points by package name:

```ts
import { defineRules } from "rigidity/core";
import { play } from "rigidity/pixi";
import { mountWorkbench } from "rigidity/editor";
```

The package declares these entry points in its `exports` map. Vite and other Vite-compatible bundlers compile the package's TypeScript source as part of your build, and TypeScript's `bundler` module resolution reads `exports` directly. No `paths` mappings, path aliases, or special bundler rules are needed.

`pixi.js` and `gsap` are peer dependencies of Rigidity, so the host project installs them explicitly. That also gives your own code their types. Rigidity installs its own internal dependencies (`lodash` and, for the optional editor entry, CodeMirror packages) automatically.

There is no custom Vite configuration to write for this tutorial. Vite resolves `rigidity`, `pixi.js`, and `gsap` from your installed dependencies and serves the project with zero-config defaults. If you add build or dev-server options later, create a normal `vite.config.ts` using `defineConfig` from `"vite"`.

Create `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "types": ["vite/client"]
  },
  "include": ["src"]
}
```

Finally create `index.html` and a placeholder `src/main.ts`. The `#app` element holds the game canvas and `#status` is host-owned UI we will use later:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Push puzzle</title>
    <style>
      html,
      body {
        margin: 0;
        height: 100%;
        background: #0b1220;
        color: #e8eef7;
        font-family: system-ui, sans-serif;
      }
      #app {
        width: 100vw;
        height: 100vh;
      }
      #status {
        position: fixed;
        top: 12px;
        left: 16px;
        margin: 0;
        font-size: 16px;
        pointer-events: none;
      }
    </style>
  </head>
  <body>
    <p id="status"></p>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

```ts
// src/main.ts
const status = document.getElementById("status");
if (!status) throw new Error("#status is missing");
status.textContent = "Push puzzle is loading…";
```

## Run the dev server

From the `push-puzzle` folder:

```bash
npm run dev
```

Open the URL Vite prints (usually `http://localhost:5173`). You should see the dark page with the text `Push puzzle is loading…`.

If the page is blank or the terminal complains about not finding a module, check these in order:

- Did `npm install` finish and create `node_modules/rigidity`, `node_modules/pixi.js`, and `node_modules/gsap`?
- Is `tsconfig.json` using `"moduleResolution": "bundler"` (or another resolver that understands package `exports`)?
- Are you on a Node version supported by Vite 8 (Node 22.22+ or 24.15+)?
- If you edited an earlier version of `package.json`, reinstall `rigidity`/`pixi.js`/`gsap` so the installed versions match your imports.

## Checkpoint

- [ ] `npm run dev` starts without errors.
- [ ] The browser displays `Push puzzle is loading…`.
- [ ] `npm run test` exits successfully (there are no test files yet).
- [ ] `npm run typecheck` exits successfully.

> **Why package entry points?** The package's `exports` map defines its public API: `rigidity/core` contains the headless pieces, `rigidity/pixi` the presentation/runtime, and `rigidity/editor` the optional workbench. Installing `rigidity` as a normal dependency makes the same imports work in development, production builds, and CI. See the [integration guide](../guide/14-integration.md) for dependency, bundling, and deployment details.

Now that the project can import Rigidity, let's turn level text into a game state.
