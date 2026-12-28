# 1. Create a Vite project

We are building a browser app with three layers: our page, the canvas that draws the board, and the game logic that decides turns. Rigidity connects the three layers.

Let's create a `push-puzzle` folder with this `package.json`:

```json
{
  "name": "push-puzzle",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "gsap": "^3.15.1",
    "pixi.js": "^8.24.0",
    "rigidity": "^0.1.0"
  },
  "devDependencies": {
    "typescript": "^7.1.2",
    "vite": "^8.4.6"
  }
}
```

We use `pixi.js` for rendering and `gsap` for tweening and animation; `vite` and `typescript` are our development tools.

Let's install the dependencies:

```bash
cd push-puzzle
npm install
```

We use TypeScript to check our code, and we want imports such as `rigidity/core` to work by package name. Let's add `tsconfig.json`:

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

Let's create `index.html` to hold the canvas and a status line. We give `#app` the full window size so the Pixi canvas has room to draw; `#status` sits outside the canvas for our HUD text:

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

Let's create `src/main.ts` as our entry point:

```ts
document.getElementById("status")!.textContent = "Push puzzle is loading…";
```

For now it only writes to `#status` so we can see that the page loaded. Let's start the dev server:

```bash
npm run dev
```

We should now see `Push puzzle is loading…` on a dark background.
