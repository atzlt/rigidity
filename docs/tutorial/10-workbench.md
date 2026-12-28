# 10. Edit levels in the browser

Editing a level is a loop: text -> `parseLevel` -> state -> `play`. A workbench wraps a CodeMirror editor around that loop. It needs only the complete `Game` and the parser; visual animations come from the game's presentation lifecycle, and the host owns all CSS.

Move the shared game into `src/game.ts`:

```ts
import type { Direction } from "rigidity/core";
import type { Game } from "rigidity/pixi";
import { pushPresentation } from "./presentation";
import { pushRules, type PushState } from "./rules";

export const game: Game<PushState, Direction> = {
  rules: pushRules,
  presentation: pushPresentation,
};
```

Both `play` and `mountWorkbench` use this one object, so rules, presentation, input, animator, and lifecycle stay identical in both modes.

Expose the parser as a format object in `src/level.ts`:

```ts
export const pushFormat = {
  parse: parseLevel,
};
```

`LevelFormat` only needs a `parse(text) -> state` function here. The workbench calls it before mounting gameplay; parse errors stay in the editor status bar.

In `src/main.ts`, import `game` from `./game` and `pushFormat` from `./level`, remove the local `game` constant, and replace the final `play` call with:

```ts
async function boot(): Promise<void> {
  if (new URLSearchParams(location.search).has("editor")) {
    const { mountWorkbench } = await import("rigidity/editor");
    mountWorkbench({
      game,
      format: pushFormat,
      initialText: starterLevelText,
      storageKey: "push-puzzle:draft",
    });
    return;
  }

  await play(game, parseLevel(starterLevelText), {
    container: document.getElementById("app")!,
    resizeTo: document.getElementById("app")!,
    background: 0x0b1220,
    hooks,
  });
}

void boot();
```

The dynamic `import("rigidity/editor")` keeps CodeMirror out of the initial game bundle. `storageKey` saves drafts in `localStorage`; omit it to disable saving.

The workbench injects no styles and creates no title. It emits these semantic class names for the host stylesheet:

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

Add minimal layout styles to `<style>` in `index.html`:

```css
.rigidity-workbench {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100vh;
}
.rigidity-workbench [hidden] {
  display: none;
}
.rigidity-workbench__editor {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.rigidity-workbench__toolbar {
  display: flex;
  gap: 12px;
  padding: 8px 12px;
  background: #111a2b;
}
.rigidity-workbench__hint {
  margin-left: auto;
  color: #8fa3bf;
}
.rigidity-workbench__code {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.rigidity-workbench__status {
  min-height: 18px;
  padding: 4px 12px;
  color: #8fa3bf;
}
.rigidity-workbench__play-host {
  flex: 1;
  min-height: 0;
}
.rigidity-workbench__back {
  position: absolute;
  top: 12px;
  left: 12px;
}
```

Open `http://localhost:5173/?editor`. `Ctrl-/` or **Play** runs the parsed level in the play host. `q` or **Back to editor** returns to the editor with the draft intact.

Replace a tile with `X` and press **Play**: the status bar reports the line, column, and unknown character. Add a second `@` and press **Play**: the status bar reports `Level has two players`. Reload to confirm `localStorage` restored your draft.
