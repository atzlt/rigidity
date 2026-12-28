# 13. Level workbench

The optional `rigidity/editor` entry provides a full-screen (or contained) CodeMirror workbench that edits level text, converts it with your `LevelFormat<S>`, and runs gameplay in place. It is a development and authoring tool; the gameplay runtime never depends on it unless you import it.

This chapter explains its options, behavior, host integration, and the details that matter when customizing it.

## Mounting the workbench

```ts
import { mountWorkbench } from "rigidity/editor";

const workbench = mountWorkbench({
  rules: pushRules,
  format: pushFormat,
  initialText: starterLevelText,
  presentation: pushPresentation,
  hooks: {
    transition(transition, ctx) {
      // forwarded to embedded gameplay
    },
  },
  language: myCodeMirrorLanguage, // optional
  extensions: [myThemeExtension], // optional
  storageKey: "push-puzzle:level-draft", // optional
  title: "Push puzzle — workbench",
  keyboard: true, // forwarded to embedded gameplay
  container: someElement, // optional; defaults to fullscreen overlay on body
});
```

`mountWorkbench` requires a browser document; it throws if called in a non-DOM environment. It creates a root element with the workbench styles injected once into `document.head` under an id, so multiple destroy/mount cycles don't duplicate styles.

### Options

| Option         | Required | Meaning                                                                                                                                                                                                                                           |
| -------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rules`        | yes      | Rules used to build sessions for levels run from the editor.                                                                                                                                                                                      |
| `format`       | yes      | `LevelFormat<S>` used to parse editor text directly into an initial game state (and optional `stringify`; the default UI only parses).                                                                                                            |
| `initialText`  | yes      | Text shown when no saved draft exists.                                                                                                                                                                                                            |
| `presentation` | no       | Presentation passed to embedded gameplay.                                                                                                                                                                                                         |
| `hooks`        | no       | Game hooks forwarded to embedded gameplay, with workbench wrappers around `solved` and `closed`.                                                                                                                                                  |
| `language`     | no       | A CodeMirror language extension for syntax highlighting/parsing editor text as a language (not your level parser).                                                                                                                                |
| `extensions`   | no       | An array of extra CodeMirror extensions (themes, keymaps, gutters, etc.) appended after built-ins.                                                                                                                                                |
| `storageKey`   | no       | `localStorage` key for draft persistence. Omit to disable saving.                                                                                                                                                                                 |
| `container`    | no       | Element to mount into. Defaults to a fixed fullscreen root appended to `document.body`. When provided, the root is positioned absolutely inside the container (`rigidity-workbench--contained`), so the container should be positioned and sized. |
| `title`        | no       | Toolbar title; defaults to `"Level workbench"`.                                                                                                                                                                                                   |
| `keyboard`     | no       | Whether gameplay keyboard controls are enabled while playing; defaults to `true`.                                                                                                                                                                 |

## What the UI does

`mountWorkbench` builds:

- A toolbar with title, hint (`Ctrl-/` or `⌘/` to play), and a **Play** button.
- A CodeMirror editor initialized with `basicSetup`, a built-in dark editor theme, tab indentation, and a high-priority `Mod-/` binding that runs the level.
- A status bar (`role="status"`, `aria-live="polite"`) showing readiness, errors, or `Solved.`.
- A hidden gameplay host and **Back to editor** button.

When `run()` is triggered (Play button or `Mod-/`):

1. It reads the current editor document text.
2. It calls `format.parse(text)`. Any exception is caught and shown in the status bar with error styling; the editor stays visible and nothing mounts.
3. It calls `createSession(rules, initialState)`. Exceptions from session creation (for example a failing `clone` or `isSolved`) are caught the same way, before any Pixi application is created.
4. It hides the editor pane, shows the play host, and calls `play(session, { presentation, hooks: mergedHooks, keyboard, container: playHost, resizeTo: playHost })`.
5. While gameplay is running, the status bar reports `Solved.` (when your `solved` hook runs) and the **Back to editor** button (`q` key or click) calls `runtime.quit()` on the active handle. Quitting teardown triggers the workbench's `closed` wrapper, clears the handle, resets status to the ready message, shows the editor again, and focuses it.
6. If `play` or mounting throws, the error is shown in the status bar and the editor reappears.

The workbench forwards your hooks into gameplay; for `solved`, it sets the `Solved.` status before calling your hook, and for `closed`, it calls your hook and then returns to the editor in a `finally` block. Your `quit` hook runs when quitting gameplay through `q`/Back to editor and can do host work before teardown; your `start`/`transition` hooks run normally for embedded gameplay.

Drafts are saved on every editor document change through `storageKey`; reads/writes catch localStorage exceptions (private mode, blocked storage) so the editor still works without persistence. `initialText` is only used when there is no stored draft (or after clearing storage).

## Editor extensions

`language` and `extensions` are standard CodeMirror 6 values:

- Use `language` for syntax highlighting via `@codemirror/language` or a custom `StreamLanguage` when your level format is a small custom DSL. This is independent of `format.parse`; the workbench still validates with your parser, not CodeMirror's.
- Use `extensions` for additional features/themes/keymaps. Built-ins are `basicSetup`, `indentWithTab`, the built-in theme, the `Mod-/` run binding, and a document-change listener for draft saving; your extensions are appended after them. The editor theme is a separate dark theme; adding another theme extension may override it depending on precedence.

The host owns any CodeMirror language packages it needs; `rigidity/editor` depends on core CodeMirror packages but not game-specific language modes.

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

- `element` is the root workbench DOM node (use it for layout, testing, or customizing contained placement).
- `editor` is the live CodeMirror `EditorView`.
- `getText()` / `setText(text)` read/replace the document. `setText` dispatches a document change; it does not trigger running.
- `run()` parses and mounts gameplay, returning a promise that resolves when the run attempt finishes (including errors surfaced to the status bar). Concurrent runs are ignored while one is starting/running; the Play button is disabled appropriately.
- `destroy()` awaits any in-progress run, destroys a running game handle, destroys the editor, removes the root, and removes the injected style tag if no other workbench remains in the document. It is safe to call after quitting back to the editor and safe to call repeatedly (awaits pending run; second call returns after run settles).
- `focus()` focuses the editor.

## Container vs fullscreen

With no `container`, the workbench creates a fixed fullscreen root (`position: fixed; inset: 0; z-index: 9999`) on `document.body`. It covers the page completely.

With `container`, the root is appended to that element with `position: absolute; inset: 0` styling. The container must have a position/size (for example a bordered panel or a full-page section); the workbench fills it. Host UI outside the container remains visible.

When gameplay runs inside the workbench, it mounts into the internal `playHost` element with `resizeTo: playHost`; the white/dark board fills that area and scales via theme `fit`. The workbench's game canvas is detached and destroyed when you return to the editor or destroy the workbench.

## Lazy loading and bundle boundaries

`rigidity/editor` includes CodeMirror packages as dependencies. If you import `mountWorkbench` statically at the top of your game entry, CodeMirror is part of the main bundle (and load cost). Prefer a dynamic import when the workbench is an optional route/tool:

```ts
async function openEditor(): Promise<void> {
  const { mountWorkbench } = await import("rigidity/editor");
  return void mountWorkbench({ rules, format, initialText, presentation });
}
```

Modern bundlers split the dynamic import into a separate chunk; gameplay-only loads don't fetch it. This is a host bundling decision; the framework's separate entry point makes it possible.

## Host integration patterns

- **Dedicated editor route/page:** Mount workbench into a full-page container or let it be fullscreen; link back to game mode via a host button or URL. Destroy or show/hide the workbench handle when switching modes.
- **Toggle inside a demo:** Use a URL hash/query to choose between game and editor and dynamically import the workbench entry. The tutorial's `?editor` route shows the pattern.
- **Multiple workbenches:** They inject styles with one id; each has its own root/editor/gameplay. Destroying one removes styles only when no workbench remains. Independent draft keys avoid storage collision.
- **Custom run toolbar:** You can call `handle.run()` from your own button; the built-in Play button remains part of the UI unless you style/hide it via CSS/extensions.

## Error handling and validation

Parse and session-creation errors appear through `errorMessage(error)` (using `Error.message` or `String(error)`) in the status bar with `data-kind="error"`. Since no alert is used and the editor stays open, correcting text is quick. If `format.parse` returns a state that session creation rejects, that error also appears before mounting (because the workbench calls `createSession` before `play()`).

If a level runs and later a runtime hook throws, the runtime logs it as usual; the workbench's own `solved`/`closed` wrappers still run (the `closed` wrapper returns to the editor in `finally`). A gameplay animator error is logged by the runtime and finalize still snaps; the workbench is not aware of it beyond logs.

## Common pitfalls

- **Static import in the gameplay bundle.** If bundle size matters, dynamic-import the editor entry; the framework only splits it if the host references it asynchronously.
- **Assuming the workbench mutates your app state.** It parses text, creates sessions, and mounts gameplay inside its own host; it does not update modules or save levels to disk. Use hooks/handle/editor API if you need persistence/integration beyond localStorage draft text.
- **Forgetting `parse` validation.** `format.parse` must throw meaningful errors; the workbench cannot validate a format it doesn't understand.
- **Using `setText` expecting a run.** `setText` only edits the document; call `run()` to mount.
- **Container without dimensions/position.** The contained root uses absolute inset 0; a static-height zero container collapses. Give the container explicit size.
- **Importing `rigidity/editor` in tests without jsdom.** It throws when `document` is missing; test with jsdom or keep workbench modules out of headless tests.
- **Destroying while running.** `destroy()` awaits the active run and destroys any gameplay handle; you don't need to manually quit first, though a user's `closed` hook may run during cleanup.

## Summary

- `mountWorkbench` combines a full CodeMirror 6 editor, parse/session-creation validation, and embedded `play` in one optional entry.
- Options cover rules/format/initial text, presentation, hooks, language/extensions, draft storage, container, title, and keyboard.
- `run` parses text through `LevelFormat<S>`, creates a session from the resulting initial state (catching errors before mounting), and mounts gameplay; `q`/Back to editor quits and returns to the editor.
- Handle exposes element/editor/text/run/destroy/focus; use dynamic import to keep CodeMirror out of gameplay-only chunks.

Next, [chapter 14](./14-integration.md) covers how to depend on Rigidity in a real host project, bundle assets/levels, and deploy statically.
