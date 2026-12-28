# 1. Create a Vite project

A Rigidity game is a browser app with three layers: your page, the canvas that draws the board, and the game logic that decides turns. Rigidity connects them to your rules. Vite compiles TypeScript and serves the page during development.

Create a `push-puzzle` folder with this `package.json`:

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

Install:

```bash
cd push-puzzle
npm install
```

Add `tsconfig.json`:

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

Create `index.html` to hold our app and a status bar:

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

Create `src/main.ts` as our entry point:

```ts
document.getElementById("status")!.textContent = "Push puzzle is loading…";
```

The first version only writes to `#status` so a successful load is visible. Run:

```bash
npm run dev
```

The page should now show `Push puzzle is loading…` on a dark background.
