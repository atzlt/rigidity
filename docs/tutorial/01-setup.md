# 1. Create a Vite project

Before a single box can move, our game needs somewhere to live. A browser game has three layers: the page on screen, the canvas where Pixi draws the puzzle, and the rules that decide what each move does. Rigidity connects these three layers, so let’s set up the page and the tools around it first.

We will let Vite compile our TypeScript and serve the page while we work. We'll start a `push-puzzle` folder with this `package.json`:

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

Why three runtime packages? PixiJS draws pixels; GSAP animates values over time; Rigidity defines games in between them and uses both. Vite and TypeScript are our development tools: Vite runs the browser app, and TypeScript catches mistakes before we open the page.

Let’s install everything:

```bash
cd push-puzzle
npm install
```

TypeScript also needs to know how we write modern browser code and how to find packages by name. We'll give it this `tsconfig.json`:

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

Let's create the page itself in `index.html`, with one area for the game and one for a status message:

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

There is a reason for each element. `#app` fills the window because the Pixi canvas will be placed inside it—a canvas with zero size has nowhere to draw. `#status` stays outside the canvas, so our later status text can live in ordinary HTML and remain visible without getting mixed into the game drawing.

Finally, the browser needs an entry point. Let's create `src/main.ts`:

```ts
document.getElementById("status")!.textContent = "Push puzzle is loading…";
```

For now it only writes a message. That gives us a quick way to confirm Vite is serving the page before any game code exists. Let’s start the development server:

```bash
npm run dev
```

Let's open `http://localhost:5173`. We should see `Push puzzle is loading…` on the dark background. If so, our page, compiler, and dev server are ready for the game.
