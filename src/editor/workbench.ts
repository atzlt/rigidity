import { indentWithTab } from "@codemirror/commands";
import { EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import type { GameState } from "../core";
import type { Game } from "../pixi";
import { play, type GameHandle, type GameHooks } from "../pixi";

/** Text representation of a level, used by the workbench. */
export interface LevelFormat<S extends GameState = GameState> {
  /** Parses level text into an initial game state. */
  parse(text: string): S;
  /** Optional conversion from an initial game state back to text. */
  stringify?(state: S): string;
}

/** Configuration for `mountWorkbench`. */
export interface WorkbenchOptions<S extends GameState, A> {
  /** Complete game definition passed unchanged to the embedded runtime. */
  game: Game<S, A>;
  /** Parser and optional printer for the level text. */
  format: LevelFormat<S>;
  /** Level text shown when no draft is stored. */
  initialText: string;
  /** Extra CodeMirror language extension (syntax highlighting, etc.). */
  language?: Extension;
  /** Extra CodeMirror extensions appended after the built-ins. */
  extensions?: Extension[];
  /** localStorage key for draft persistence; omit to disable. */
  storageKey?: string;
  /** Mount element. Defaults to `document.body`. */
  container?: HTMLElement;
  /** Enable gameplay keyboard controls while playing. Defaults to true. */
  keyboard?: boolean;
}

/** Handle returned by `mountWorkbench`. */
export interface WorkbenchHandle {
  /** Root element containing the workbench UI. */
  readonly element: HTMLElement;
  /** CodeMirror editor view used for level text. */
  readonly editor: EditorView;
  /** Returns the current editor text. */
  getText(): string;
  /** Replaces the editor text. */
  setText(text: string): void;
  /** Parses the editor text and mounts gameplay. */
  run(): Promise<void>;
  /** Tears down the editor and any running game. */
  destroy(): Promise<void>;
  /** Focuses the level editor. */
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
 * CodeMirror 6 level workbench. Edits level text, validates by parsing, and
 * mounts gameplay in the game's presentation. Quitting gameplay returns to the
 * editor with the text intact. The host owns all page layout and styling.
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
      // Storage can be unavailable (private mode, sandboxed iframe); drafts are optional.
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
