# 11. Edit levels in the workbench

Typing levels as strings in `src/level.ts` works, but balancing a puzzle is much faster when you can edit the text and play it immediately. In this chapter you will add the optional CodeMirror workbench behind a URL query parameter and load it lazily.

## What `mountWorkbench` does

`rigidity/editor` exports `mountWorkbench(options)`. It mounts a CodeMirror 6 editor and a toolbar with **Play** (`Ctrl-/`, or `⌘/` on macOS). When you run the level:

1. It reads the editor text and calls `format.parse(text)`.
2. It creates a session with `createSession(rules, initialState)`, catching session-creation errors too.
3. It mounts gameplay with `play(session, ...)` inside the workbench.
4. Parse and session-creation errors appear in the status bar without throwing an alert.
5. Pressing `q` or **Back to editor** cancels gameplay and returns to the editor with the text intact.

The workbench accepts the same `rules`, `format`, and `presentation` you already have. Optional `language` and `extensions` let you add CodeMirror syntax highlighting and theme extensions; `storageKey` saves the draft to `localStorage`; `hooks` are forwarded to gameplay, with **Back to editor** behavior built around the `closed` hook.

## Add a route to the workbench

Replace `src/main.ts` with this version. Without a query string it boots the game exactly as before; with `?editor` it dynamically imports the editor entry and mounts the workbench.

```ts
import { play, type GameHooks } from "rigidity/pixi";
import { parsePushLevel, pushFormat, starterLevelText } from "./level";
import { pushPresentation } from "./presentation";
import { pushRules, type PushState } from "./rules";

const playingText = "Playing — arrows/WASD, Z undo, R reset, Q quit.";

function hostHooks(status: HTMLElement): GameHooks<PushState> {
  return {
    start() {
      status.textContent = playingText;
      status.dataset.state = "playing";
    },
    transition(_transition, { session }) {
      const solved = session.status === "solved";
      status.textContent = solved ? "Solved! Press R to reset or Z to undo." : playingText;
      status.dataset.state = session.status;
    },
    solved(transition) {
      console.log("Solved on a", transition.kind, "transition");
    },
    quit() {
      status.textContent = "Closing…";
      status.dataset.state = "closing";
    },
    closed() {
      status.textContent = "Game closed.";
      status.dataset.state = "closed";
    },
  };
}

async function bootGame(status: HTMLElement, container: HTMLElement): Promise<void> {
  status.textContent = "";
  const initialState = parsePushLevel(starterLevelText);
  await play(pushRules, initialState, {
    presentation: pushPresentation,
    container,
    resizeTo: container,
    hooks: hostHooks(status),
  });
}

async function bootWorkbench(): Promise<void> {
  const { mountWorkbench } = await import("rigidity/editor");
  mountWorkbench({
    rules: pushRules,
    format: pushFormat,
    initialText: starterLevelText,
    presentation: pushPresentation,
    storageKey: "push-puzzle:draft",
    title: "Push puzzle — workbench",
  });
}

async function boot(): Promise<void> {
  const status = document.getElementById("status");
  const container = document.getElementById("app");
  if (!status || !container) throw new Error("Missing #status or #app element");

  if (new URLSearchParams(location.search).has("editor")) {
    await bootWorkbench();
    return;
  }
  await bootGame(status, container);
}

void boot().catch((error) => {
  console.error(error);
  const status = document.getElementById("status");
  if (status) status.textContent = `Failed to start: ${String(error)}`;
});
```

The `import("rigidity/editor")` is dynamic on purpose. CodeMirror is a sizable dependency that only the workbench needs; a dynamic import lets the production bundler put it in a separate chunk so players who only open the game never load the editor.

## Try the workbench

With `npm run dev` running, open:

```text
http://localhost:5173/?editor
```

The full-screen workbench should appear with `starterLevelText` in the editor. Try the following:

1. Change one wall or goal in the editor and press **Play** or `Ctrl-/`. The game runs using your edited text.
2. Press `q` or click **Back to editor**. You should return to the same text.
3. Introduce a typo, for example replace a valid tile with `X`, and press **Play**. The status bar should show a parse error with a line and column, and the editor should stay open.
4. Replace only the player with a second `@`. Press **Play** and confirm the status bar reports the player-count error before gameplay mounts.
5. Reload the page and confirm the saved draft was restored from `localStorage`.

## Checkpoint

- [ ] `/?editor` opens the CodeMirror workbench.
- [ ] Edit → Play runs the changed level with the same rules and presentation.
- [ ] Invalid text shows an error in the workbench status bar and does not mount gameplay.
- [ ] Quitting gameplay returns to the editor with text intact.
- [ ] The editor import is dynamic, keeping `rigidity/editor` out of the initial gameplay bundle.

You have now used the main layers of Rigidity: core rules and sessions, Pixi presentation, views, hooks, animation, and the editor. Let's review and try some extensions.
