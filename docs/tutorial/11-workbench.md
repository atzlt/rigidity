# 11. Edit levels in the workbench

Typing levels as strings in `src/level.ts` works, but balancing a puzzle is faster when you can edit text and play immediately. In this chapter you add the optional CodeMirror workbench behind a URL query parameter and load it lazily.

## What `mountWorkbench` does

`rigidity/editor` exports `mountWorkbench(options)`. It mounts a semantic CodeMirror 6 shell with a hint (`Ctrl-/`, or `⌘/` on macOS), a **Play** button, an editor, a status bar, a gameplay host, and a **Back to editor** button. When running:

1. It reads editor text and calls `format.parse(text)`.
2. It calls `play(game, initialState, ...)`, which creates the session from `game.rules`.
3. It mounts gameplay in the play host using the complete `game` (rules + presentation + presentation lifecycle).
4. Parse and session-creation errors appear in the status bar without leaving the editor.
5. Pressing `q` (if bound in the presentation input) or **Back to editor** calls `runtime.quit()` and returns to the editor with text intact.

The workbench accepts `game`, `format`, `initialText`, and optional CodeMirror `language`, `extensions`, `storageKey`, `container`, and `keyboard`. It does not accept separate rules, presentation, hooks, title, or styles. The host owns page CSS and styling for the workbench classes.

## Add a route to the workbench

Replace `src/main.ts` with this version. Without a query string it boots the game; with `?editor` it dynamically imports the editor entry and mounts the workbench.

```ts
import type { Direction } from "rigidity/core";
import { play, type Game, type GameHooks } from "rigidity/pixi";
import { parsePushLevel, pushFormat, starterLevelText } from "./level";
import { pushPresentation } from "./presentation";
import { pushRules, type PushState } from "./rules";

const game: Game<PushState, Direction> = { rules: pushRules, presentation: pushPresentation };
const playingText = "Playing — arrows/WASD, Z undo, R reset, Q quit.";

function hostHooks(status: HTMLElement): GameHooks<PushState, Direction> {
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
  const initialState: PushState = parsePushLevel(starterLevelText);
  await play(game, initialState, {
    container,
    resizeTo: container,
    background: 0x0b1220,
    hooks: hostHooks(status),
  });
}

async function bootWorkbench(): Promise<void> {
  const { mountWorkbench } = await import("rigidity/editor");
  mountWorkbench({
    game,
    format: pushFormat,
    initialText: starterLevelText,
    storageKey: "push-puzzle:draft",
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

The dynamic `import("rigidity/editor")` is deliberate: CodeMirror is a sizable dependency only the workbench needs, so the production bundler can split it into a separate chunk that players who only open the game never load.

## Style the workbench in the host

The workbench injects no workbench CSS and creates no title. It emits semantic DOM using these classes:

```text
.rigidity-workbench
.rigidity-workbench__editor
.rigidity-workbench__toolbar
.rigidity-workbench__hint
.rigidity-workbench__play
.rigidity-workbench__code
.rigidity-workbench__status
.rigidity-workbench__play-host
.rigidity-workbench__back
```

Add host CSS in `src/style.css` (or wherever your host styles live) for those classes. A minimal layout gives `.rigidity-workbench` `display: flex; flex-direction: column; height: 100%`, makes `.rigidity-workbench__editor` flex-fill, gives `.rigidity-workbench__code` and `.rigidity-workbench__play-host` available space, and places `.rigidity-workbench__back` over the play host. The tutorial's final host stylesheet includes a complete example.

Without host CSS the DOM is still functional and semantic, but unstyled. CodeMirror's core packages may inject their own editor base styles; the workbench itself adds none.

## Try the workbench

With `npm run dev` running, open:

```text
http://localhost:5173/?editor
```

The workbench should appear with `starterLevelText` in the editor and your host styles applied. Try:

1. Change a wall or goal and press **Play** or `Ctrl-/`. The edited level runs.
2. Press `q` or click **Back to editor**. You return to the same text.
3. Replace a valid tile with `X` and press **Play**. The status bar shows a parse error with line/column and the editor stays open.
4. Replace only the player with a second `@`; the status bar reports the player-count parser error before mounting gameplay.
5. Reload and confirm the saved draft was restored from `localStorage`.

## Checkpoint

- [ ] `/?editor` opens the CodeMirror workbench styled by host CSS.
- [ ] Edit → Play runs the changed level with the same complete `game`.
- [ ] Invalid text shows a status-bar error and does not mount gameplay.
- [ ] Quitting returns to the editor with text intact.
- [ ] The editor import is dynamic, keeping `rigidity/editor` out of the initial gameplay bundle.
- [ ] No game hooks/animations are duplicated in the workbench; presentation lifecycle handles visual enter/win/exit for both modes.

You have now used the main layers of Rigidity: typed rules and sessions, screen-space projection/layers/visuals, hooks, attributes, animator motions, and the editor. Let's review and try extensions.
