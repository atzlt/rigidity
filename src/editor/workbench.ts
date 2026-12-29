import { indentWithTab } from "@codemirror/commands";
import { EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import type { GameState } from "../core";
import type { Game } from "../pixi";
import { play, type GameHandle, type GameHooks } from "../pixi";

/**
 * Text parser and optional printer for levels in the workbench. `parse` turns
 * editor text into an initial game state; `stringify` is optional and is not
 * used by the default workbench UI.
 */
export interface LevelFormat<S extends GameState = GameState> {
  /** Parses level text into an initial game state. Throw an `Error` with a readable message to report validation failures; the workbench shows `Error.message` or `String(error)` in its status bar. */
  parse(text: string): S;
  /** Optional inverse of `parse` for external tools and tests; reads an initial state and returns canonical text. Not invoked by `mountWorkbench` itself. */
  stringify?(state: S): string;
}

/**
 * Configuration for `mountWorkbench`. Pass an object literal to
 * `mountWorkbench`; it is not stored or reused after mounting.
 */
export interface WorkbenchOptions<S extends GameState, A> {
  /** Complete game definition passed unchanged to embedded `play()`, including rules, presentation, and presentation lifecycle. */
  game: Game<S, A>;
  /** Parser used when Play or `Mod-/` runs; the optional printer is not used by the default UI. */
  format: LevelFormat<S>;
  /** Editor text used when no saved draft exists for `storageKey`. */
  initialText: string;
  /** Extra CodeMirror language extension for editor highlighting or completion; independent of `format.parse`. */
  language?: Extension;
  /** Extra CodeMirror extensions appended after the built-ins. */
  extensions?: Extension[];
  /** `localStorage` key for draft persistence. Every editor document change writes it; omit to disable saving. Storage errors are ignored. */
  storageKey?: string;
  /** Element the workbench root is appended to. Defaults to `document.body`; requires a browser document. */
  container?: HTMLElement;
  /** Passed to `play()` as the embedded gameplay keyboard setting. Defaults to true. */
  keyboard?: boolean;
}

/** Handle returned by `mountWorkbench`; not constructed directly. */
export interface WorkbenchHandle {
  /** Semantic root element `.rigidity-workbench`; the host owns its styling and sizing. */
  readonly element: HTMLElement;
  /** Live CodeMirror `EditorView` used for the level text. */
  readonly editor: EditorView;
  /** Returns the current editor document text. */
  getText(): string;
  /** Replaces the editor document with `text` without running or focusing it. */
  setText(text: string): void;
  /** Reads editor text, calls `format.parse`, and mounts gameplay in the play host with `play()`. On parse or `play` failure, shows the error in the status bar and returns to the editor. Resolves when the attempt finishes; concurrent calls are ignored while starting or playing. */
  run(): Promise<void>;
  /** Awaits any in-progress run, destroys a running game handle, destroys the editor, and removes the root. Idempotent. */
  destroy(): Promise<void>;
  /** Focuses the CodeMirror editor. */
  focus(): void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function shortcutLabel(win: Window | null): string {
  const platform = win?.navigator.platform ?? "";
  return /Mac|iPhone|iPad|iPod/i.test(platform) ? "⌘/" : "Ctrl-/";
}

/**
 * Mounts a CodeMirror level editor and embedded game player into
 * `options.container`. The root uses `.rigidity-workbench*` class names and
 * injects no CSS. Running parses the editor text, calls `play(game,
 * initialState, { hooks, keyboard, container: playHost, resizeTo: playHost })`,
 * and uses internal hooks to set `Solved.` in the status bar on a solved step
 * and return to the editor when gameplay closes. The host owns all page layout
 * and styling. Throws outside a DOM environment.
 *
 * @example
 * import { mountWorkbench } from "rigidity/editor";
 *
 * const workbench = mountWorkbench({
 *   game: pushGame,
 *   format: pushFormat,
 *   initialText: starterLevelText,
 *   storageKey: "push-level",
 *   container: document.getElementById("editor")!,
 * });
 * document
 *   .getElementById("play")!
 *   .addEventListener("click", () => void workbench.run());
 * // Later: await workbench.destroy();
 */
export function mountWorkbench<S extends GameState, A>(
  options: WorkbenchOptions<S, A>,
): WorkbenchHandle {
  if (typeof document === "undefined") {
    throw new Error("mountWorkbench requires a browser document");
  }
  const container = options.container ?? document.body;
  const doc = container.ownerDocument;
  const win = doc.defaultView;

  const shortcut = shortcutLabel(win);
  const readyMessage = `Ready — ${shortcut} to play`;

  const { game, format, storageKey } = options;
  const readDraft = (): string | null => {
    if (!storageKey || !win) return null;
    try {
      return win.localStorage.getItem(storageKey);
    } catch {
      return null;
    }
  };
  const writeDraft = (text: string): void => {
    if (!storageKey || !win) return;
    try {
      win.localStorage.setItem(storageKey, text);
    } catch {
      // Storage may be unavailable (private mode, sandboxed iframe); drafts are optional.
    }
  };

  const root = doc.createElement("div");
  root.className = "rigidity-workbench";

  const editorPane = doc.createElement("div");
  editorPane.className = "rigidity-workbench__editor";

  const toolbar = doc.createElement("div");
  toolbar.className = "rigidity-workbench__toolbar";

  const hint = doc.createElement("span");
  hint.className = "rigidity-workbench__hint";
  hint.textContent = `${shortcut} to play`;

  const playButton = doc.createElement("button");
  playButton.type = "button";
  playButton.className = "rigidity-workbench__play";
  playButton.textContent = "Play";

  toolbar.append(hint, playButton);

  const codeHost = doc.createElement("div");
  codeHost.className = "rigidity-workbench__code";

  const status = doc.createElement("div");
  status.className = "rigidity-workbench__status";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  editorPane.append(toolbar, codeHost, status);

  const playHost = doc.createElement("div");
  playHost.className = "rigidity-workbench__play-host";
  playHost.hidden = true;

  const backButton = doc.createElement("button");
  backButton.type = "button";
  backButton.className = "rigidity-workbench__back";
  backButton.textContent = "Back to editor";
  backButton.hidden = true;

  root.append(editorPane, playHost, backButton);
  container.appendChild(root);

  let destroyed = false;
  let gameHandle: GameHandle<S, A> | null = null;
  let currentRun: Promise<void> | null = null;
  let startingPlay = false;

  function setStatus(message: string, kind: "info" | "error" | "ok" = "info"): void {
    status.textContent = message;
    status.dataset.kind = kind;
  }

  function updatePlayButton(): void {
    playButton.disabled = destroyed || startingPlay || gameHandle !== null || currentRun !== null;
  }

  function saveDraft(): void {
    writeDraft(editor.state.doc.toString());
  }

  const runKeymap = Prec.high(
    keymap.of([
      {
        key: "Mod-/",
        run: () => {
          void run();
          return true;
        },
      },
    ]),
  );

  const startDoc = readDraft() ?? options.initialText;
  const editor = new EditorView({
    parent: codeHost,
    state: EditorState.create({
      doc: startDoc,
      extensions: [
        runKeymap,
        keymap.of([indentWithTab]),
        basicSetup,
        ...(options.language ? [options.language] : []),
        ...(options.extensions ?? []),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) saveDraft();
        }),
      ],
    }),
  });

  function showEditor(): void {
    playHost.hidden = true;
    backButton.hidden = true;
    editorPane.hidden = false;
    updatePlayButton();
    editor.focus();
  }

  function returnToEditor(): void {
    gameHandle = null;
    setStatus(readyMessage, "info");
    showEditor();
  }

  const runtimeHooks: GameHooks<S, A> = {
    solved: () => {
      setStatus("Solved.", "ok");
    },
    closed: () => {
      if (!destroyed) returnToEditor();
    },
  };

  async function quitGame(): Promise<void> {
    if (currentRun) await currentRun.catch(() => undefined);
    if (destroyed) return;
    const handle = gameHandle;
    if (!handle) return;
    await handle.runtime.quit();
  }

  async function run(): Promise<void> {
    if (destroyed || startingPlay || gameHandle !== null || currentRun !== null) return;

    startingPlay = true;
    updatePlayButton();

    const task = (async () => {
      setStatus("");
      const text = editor.state.doc.toString();
      let initialState: S;
      try {
        initialState = format.parse(text);
      } catch (error) {
        setStatus(errorMessage(error), "error");
        return;
      }

      const active = doc.activeElement;
      const ElementCtor = win?.HTMLElement;
      if (ElementCtor && active instanceof ElementCtor) active.blur();

      editorPane.hidden = true;
      playHost.hidden = false;
      backButton.hidden = false;
      updatePlayButton();

      try {
        const handle = await play(game, initialState, {
          hooks: runtimeHooks,
          keyboard: options.keyboard ?? true,
          container: playHost,
          resizeTo: playHost,
        });
        if (destroyed) {
          await handle.destroy();
          return;
        }
        gameHandle = handle;
      } catch (error) {
        if (destroyed) return;
        showEditor();
        setStatus(errorMessage(error), "error");
      }
    })();

    currentRun = task;
    try {
      await task;
    } finally {
      if (currentRun === task) currentRun = null;
      startingPlay = false;
      if (!destroyed) updatePlayButton();
    }
  }

  async function destroy(): Promise<void> {
    if (destroyed) {
      await currentRun?.catch(() => undefined);
      return;
    }
    destroyed = true;
    updatePlayButton();
    await currentRun?.catch(() => undefined);
    const handle = gameHandle;
    gameHandle = null;
    if (handle) await handle.destroy();
    editor.destroy();
    root.remove();
  }

  playButton.addEventListener("click", () => {
    void run();
  });
  backButton.addEventListener("click", () => {
    void quitGame();
  });

  setStatus(readyMessage, "info");
  updatePlayButton();

  return {
    element: root,
    editor,
    getText: () => editor.state.doc.toString(),
    setText(text: string) {
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: text },
      });
    },
    run,
    destroy,
    focus: () => editor.focus(),
  };
}
