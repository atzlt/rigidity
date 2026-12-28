# 13. Level workbench

The optional `rigidity/editor` entry provides a CodeMirror workbench that edits level text, parses it into an initial state with your `LevelFormat<S>`, and runs the complete `Game<S, A>` in place. It is an authoring tool; gameplay never depends on it unless imported.

## Mounting the workbench

```ts
import { mountWorkbench } from "rigidity/editor";

const workbench = mountWorkbench({
  game: { rules: pushRules, presentation: pushPresentation },
  format: pushFormat,
  initialText: starterLevelText,
  language: myCodeMirrorLanguage, // optional
  extensions: [myThemeExtension], // optional
  storageKey: "push-puzzle:level-draft", // optional
  keyboard: true, // forwarded to embedded gameplay; defaults true
  container: someElement, // optional; defaults to document.body
});
```

`mountWorkbench` requires a browser document and throws in non-DOM environments. It appends a semantic root to `container` (default `document.body`) and does not inject any workbench CSS or fixed page layout. The host styles the class names described below.

### Options

| Option        | Required | Meaning                                                                                                                        |
| ------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `game`        | yes      | Complete `Game<S, A>` definition (`{ rules, presentation }`) passed to embedded gameplay.                                      |
| `format`      | yes      | `LevelFormat<S>` used to parse editor text into an initial game state; `stringify` is optional and not used by the default UI. |
| `initialText` | yes      | Text shown when no saved draft exists.                                                                                         |
| `language`    | no       | CodeMirror language extension for syntax highlighting/parsing editor text (not your level parser).                             |
| `extensions`  | no       | Extra CodeMirror extensions appended after built-ins (themes, keymaps, gutters, etc.).                                         |
| `storageKey`  | no       | `localStorage` key for draft persistence. Omit to disable saving.                                                              |
| `container`   | no       | Element to mount into; defaults to `document.body`.                                                                            |
| `keyboard`    | no       | Enable gameplay keyboard controls while playing; defaults to `true`.                                                           |

There are no `rules`, `presentation`, `hooks`, `title`, or style options. The game is supplied once as `game`; the workbench owns only its editor/status host hooks and semantic DOM.

## Semantic DOM and host styling

The root and its elements use these classes:

```text
.rigidity-workbench
  .rigidity-workbench__editor
    .rigidity-workbench__toolbar
      .rigidity-workbench__hint       (Ctrl-/ or ⌘/ shortcut label)
      .rigidity-workbench__play       (Play button)
    .rigidity-workbench__code         (CodeMirror mount)
    .rigidity-workbench__status       (role="status", aria-live="polite", data-kind="info|error|ok")
  .rigidity-workbench__play-host      (game canvas host, hidden while editing)
  .rigidity-workbench__back           (Back to editor button, hidden while editing)
```

The workbench does not create a title or inject CSS. The host owns page layout, colors, fonts, sizing, and positioning by styling these classes (and CodeMirror classes if desired). Without host CSS, the DOM is functional but unstyled. CodeMirror's core packages may inject their own base editor styles; the workbench itself adds none.

## What `run()` does

When Play or `Mod-/` is triggered:

1. Read the current editor document text.
2. Call `format.parse(text)`. Parse exceptions are caught and shown in the status bar with `data-kind="error"`; the editor stays visible and nothing mounts.
3. Blur an active host element inside the document.
4. Hide the editor pane, show the play host and Back button, disable Play, clear status.
5. Call `play(game, initialState, { hooks: internalHooks, keyboard, container: playHost, resizeTo: playHost })` using `game.rules` and `game.presentation`.
6. If `play` rejects (including `rules.clone`/`rules.isSolved` errors during session creation), show the error in the status bar and display the editor again.

`play` creates the session internally, so there is no separate session pre-validation step. If `play` fails after creating an application, it cleans up the app before rejecting.

While gameplay runs:

- The internal `solved` hook sets the status to `Solved.` with `data-kind="ok"`.
- The game's `Presentation.lifecycle` visual callbacks (`enter`, `solved`, `leave`) run as configured.
- Quitting (`q` if bound in presentation input, or Back to editor) calls `runtime.quit()` on the active handle.
- The internal `closed` hook returns to the editor, clears the handle, resets status to `Ready — <shortcut> to play`, shows the editor, and focuses it.

Because host hooks are not forwarded through workbench options, presentation lifecycle is the single place for shared entrance/win/exit visual behavior; scene hosts and the workbench both get it automatically.

## Drafts

When `storageKey` is set, every editor document change writes the text to `localStorage`. Reads and writes catch storage exceptions (private mode, blocked storage) so editing still works without persistence. `initialText` is used only when no saved draft exists.

## Editor extensions

`language` and `extensions` are standard CodeMirror 6 values:

- `language` adds syntax highlighting via `@codemirror/language` or a custom `StreamLanguage` for a level DSL. It is independent of `format.parse`; validation still uses your parser.
- `extensions` appends additional CodeMirror features/themes/keymaps after built-ins.

Built-ins are `basicSetup`, `indentWithTab`, the high-priority `Mod-/` run binding, and a document-change draft listener. The host owns any language packages and host CSS, including CodeMirror theme overrides.

## The handle

```ts
interface WorkbenchHandle {
  readonly element: HTMLElement;
  readonly editor: EditorView;
  getText(): string;
  setText(text: string): void;
  run(): Promise<void>;
  destroy(): Promise<void>;
  focus(): void;
}
```

- `element` — semantic root DOM node for host layout/integration.
- `editor` — live CodeMirror `EditorView`.
- `getText()` / `setText(text)` — read/replace document text; `setText` does not auto-run.
- `run()` — parse and mount gameplay; resolves when the run attempt finishes (including surfaced errors). Concurrent runs are ignored while starting/running; Play disables appropriately.
- `destroy()` — awaits any in-progress run, destroys a running game handle, destroys the editor, and removes the root. Idempotent.
- `focus()` — focuses the editor.

## Lazy loading and bundle boundaries

`rigidity/editor` depends on CodeMirror packages. Dynamic import keeps them out of the initial gameplay bundle:

```ts
async function openEditor(): Promise<void> {
  const { mountWorkbench } = await import("rigidity/editor");
  void mountWorkbench({ game: myGame, format: myFormat, initialText: myText });
}
```

Modern bundlers split the dynamic import into a separate chunk.

## Host integration patterns

- **Dedicated editor route/page:** watch for URL query/hash, dynamically import the editor entry, and mount into a host container. Link back to game mode with host buttons/routes.
- **Toggle inside a demo:** choose game vs editor via query/hash and dynamic import; the tutorial's `?editor` pattern shows this.
- **Multiple workbenches:** each root/editor/gameplay is independent; use distinct `storageKey` values. No global styles are injected, so there is nothing to remove when destroying one.
- **Custom toolbar/actions:** call `handle.run()`/`handle.focus()` from host UI; the built-in Play button remains unless host CSS hides it.
- **Host hooks for embedded gameplay:** if a host needs extra hooks around workbench gameplay, wrap at host level or run `GameRuntime`/`play` directly instead of `mountWorkbench`.

## Error handling and validation

Parse errors and `play`/session-creation errors appear in the status bar through `errorMessage` (`Error.message` or `String(error)`) with `data-kind="error"`; the editor stays open for correction. Runtime hook errors during gameplay are logged by the runtime. Workbench internal hooks still run close/return behavior through runtime isolation rules.

## Common pitfalls

- **Static import in a gameplay-only bundle.** Dynamic-import `rigidity/editor` when the editor is optional.
- **Expecting the workbench to style itself.** Provide host CSS for `.rigidity-workbench*` classes; otherwise it is functional but plain.
- **Passing rules/presentation/hooks/title separately.** Supply one `game`, and put visual lifecycle animations in its `Presentation.lifecycle`.
- **Forgetting `parse` validation.** `format.parse` must throw meaningful errors; the workbench validates through it.
- **Using `setText` expecting a run.** `setText` edits only; call `run()` to mount.
- **Container with no explicit size.** In CSS, give the workbench root/host a nonzero size (for example height/flex layout); the workbench no longer forces fixed fullscreen positioning.
- **Importing in headless tests without jsdom.** It requires `document`; use jsdom or keep it out of headless tests.
- **Destroying while running.** `destroy()` awaits the active run and destroys gameplay/editor; no manual quit required first.

## Summary

- `mountWorkbench({ game, format, initialText, editor options })` combines CodeMirror editing, parsing, and embedded gameplay.
- The game supplies rules and visual presentation once; workbench accepts no rules/presentation/hooks/title/style duplication.
- Host owns CSS and layout for semantic `.rigidity-workbench*` DOM; no workbench styles are injected.
- `run` parses text, mounts `play(game, initialState, ...)` inside the play host, and internal host hooks update status and return to the editor on close.
- The handle exposes element/editor/text/run/destroy/focus; dynamic import keeps CodeMirror out of gameplay chunks.

Next, [chapter 14](./14-integration.md) covers installing and deploying Rigidity in a host project.
