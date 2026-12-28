# 10. Edit levels in the browser

Right now, changing the level means editing a string in our source code and reloading the page. That is fine for development, but it is slow when we want to try ten different box arrangements in a minute. Imagine having a text editor right in the browser: type a new level, press Play, and immediately try it.

Rigidity’s optional workbench does exactly that. It is not a different game or a separate set of rules—it wraps a CodeMirror editor around the same game we already built. When we press Play, it parses our text with our parser and runs the same rules and presentation that `play` uses. That is why we first move our game definition into a shared file, `src/game.ts`:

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

Now both the normal game and the workbench have one `Game` to use. If we later change a rule, a visual, or an animation, both modes get the change automatically. We cannot accidentally have the editor run an older version of the game.

The workbench also needs to know how to turn text into a state. Our parser already does that, so we give it a small format object in `src/level.ts`:

```ts
export const pushFormat = {
  parse: parseLevel,
};
```

When we press Play in the workbench, it calls `format.parse(text)`. If the parser throws an error, the workbench shows that message in its status bar and leaves our text open so we can fix the typo.

Now let’s update `src/main.ts`. We import `game` from `./game` and `pushFormat` from `./level`, remove the local `game` constant, and replace the final `play` call with:

```ts
async function boot(): Promise<void> {
  if (new URLSearchParams(location.search).has("editor")) {
    const { mountWorkbench } = await import("rigidity/editor");
    mountWorkbench({
      game,
      format: pushFormat,
      initialText: starterLevelText,
      storageKey: "push-puzzle:draft",
      container: document.getElementById("app")!,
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

We just added a route to our own game. Without `?editor` in the address, `boot` runs the normal game. With `?editor`, it opens the workbench inside `#app`, the same area the canvas would otherwise fill. We load the editor with a dynamic `import("rigidity/editor")` so that CodeMirror—the text editor library—is downloaded only when someone opens the editor. Players who only want to play never pay for its download size.

The `storageKey` option saves our draft in the browser’s `localStorage`. If we omit it, drafts are not saved between visits, which is fine for a throwaway editor.

One last thing: the workbench deliberately does not impose its own appearance. It produces plain HTML with meaningful class names—one for the editor pane, toolbar, Play button, code area, status line, game area, and Back button—and leaves the styling to our page. That means our site’s own colors and layout can take over. Let’s add a small block of styles to `<style>` in `index.html` so the pieces arrange themselves sensibly:

```css
.rigidity-workbench {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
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
.rigidity-workbench__code .cm-editor {
  height: 100%;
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

Let’s open `http://localhost:5173/?editor`. We should see our level text in the editor, a hint for `Ctrl-/`, and a Play button. Pressing `Ctrl-/` or clicking **Play** starts the game in the large area below the toolbar, and pressing `q` or clicking **Back to editor** brings back our text intact.

There is a satisfying experiment we can run to see the parser’s error handling. We replace a tile with `X` and press **Play**: the status bar reports the exact line, column, and unknown character. We can add a second `@` and press **Play** to see that the level has two players. If we reload the page without changing anything, our saved draft should come back. The editor and the game are separate pieces, but they share the same parser and `Game` object.
