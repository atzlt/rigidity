import { indentWithTab } from "@codemirror/commands";
import { EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import {
  createSession,
  type GameState,
  type LevelFormat,
  type Rules,
  type Session,
  type SessionOptions,
} from "../core";
import { play, type GameHandle, type GameHooks, type Presentation } from "../pixi";

export interface WorkbenchOptions<L, S extends GameState = GameState> {
  rules: Rules<L, S>;
  format: LevelFormat<L>;
  /** Level text shown when no draft is stored. */
  initialText: string;
  presentation?: Presentation<S>;
  hooks?: GameHooks<S>;
  sessionOptions?: SessionOptions;
  /** Extra CodeMirror language extension (syntax highlighting, etc.). */
  language?: Extension;
  /** Extra CodeMirror extensions appended after the built-ins. */
  extensions?: Extension[];
  /** localStorage key for draft persistence; omit to disable. */
  storageKey?: string;
  /** Mount element. Defaults to a fixed full-screen root on `document.body`. */
  container?: HTMLElement;
  title?: string;
  /** Enable gameplay keyboard controls while playing. Defaults to true. */
  keyboard?: boolean;
}

export interface WorkbenchHandle {
  readonly element: HTMLElement;
  readonly editor: EditorView;
  getText(): string;
  setText(text: string): void;
  /** Parses the editor text and mounts gameplay. */
  run(): Promise<void>;
  /** Quits the active game (returning to the editor). Resolves when back in the editor. */
  stop(): Promise<void>;
  /** Tears down the editor and any running game. */
  destroy(): Promise<void>;
  focus(): void;
}

const STYLE_ID = "rigidity-workbench-style";

const STYLES = `
.rigidity-workbench {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  flex-direction: column;
  background: #0b1220;
  color: #e8eef7;
  font-family: system-ui, sans-serif;
  font-size: 13px;
}
.rigidity-workbench--contained { position: absolute; }
.rigidity-workbench [hidden] { display: none !important; }
.rigidity-workbench__editor { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.rigidity-workbench__toolbar {
  display: flex; align-items: center; gap: 12px;
  padding: 8px 12px; background: #111a2b; border-bottom: 1px solid #22304a;
}
.rigidity-workbench__title { font-weight: 600; letter-spacing: 0.02em; }
.rigidity-workbench__hint { margin-left: auto; color: #8fa3bf; font-size: 12px; }
.rigidity-workbench__play {
  background: #2b6cb0; color: #fff; border: 0; border-radius: 6px;
  padding: 6px 14px; font: inherit; font-weight: 600; cursor: pointer;
}
.rigidity-workbench__play:hover:not(:disabled) { background: #3182ce; }
.rigidity-workbench__play:disabled { opacity: 0.55; cursor: default; }
.rigidity-workbench__code { flex: 1; min-height: 0; overflow: hidden; }
.rigidity-workbench__status {
  padding: 5px 12px; background: #0e1728; border-top: 1px solid #22304a;
  color: #8fa3bf; font-size: 12px; min-height: 18px; white-space: pre-wrap;
}
.rigidity-workbench__status[data-kind="error"] { color: #ff8b8b; }
.rigidity-workbench__status[data-kind="ok"] { color: #7ee0a3; }
.rigidity-workbench__play-host { position: absolute; inset: 0; background: #0b1220; overflow: hidden; }
.rigidity-workbench__back {
  position: absolute; top: 12px; left: 12px; z-index: 2;
  background: rgba(17, 26, 43, 0.9); color: #e8eef7; border: 1px solid #2c3f5e;
  border-radius: 6px; padding: 6px 12px; font: inherit; font-size: 12px; cursor: pointer;
}
.rigidity-workbench__back:hover { background: #1a2740; }
`;

const EDITOR_THEME = EditorView.theme(
  {
    "&": { height: "100%", backgroundColor: "#0b1220", color: "#e8eef7" },
    ".cm-scroller": {
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
      fontSize: "13px",
    },
    ".cm-content": { caretColor: "#e8eef7" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "#e8eef7" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
      backgroundColor: "#264f78",
    },
    ".cm-gutters": {
      backgroundColor: "#0e1728",
      color: "#5f7392",
      border: "none",
    },
    ".cm-activeLine": { backgroundColor: "rgba(120, 150, 200, 0.08)" },
    ".cm-activeLineGutter": { backgroundColor: "rgba(120, 150, 200, 0.12)" },
    ".cm-panels": { backgroundColor: "#0e1728", color: "#e8eef7" },
    ".cm-tooltip": {
      backgroundColor: "#111a2b",
      border: "1px solid #22304a",
      color: "#e8eef7",
    },
  },
  { dark: true },
);

function ensureStyles(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement("style");
  style.id = STYLE_ID;
  style.textContent = STYLES;
  doc.head.appendChild(style);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * CodeMirror 6 level workbench. Edits level text, validates by parsing and
 * constructing a session, and mounts gameplay in place. Quitting gameplay
 * returns to the editor with the text intact.
 */
export function mountWorkbench<L, S extends GameState = GameState>(
  options: WorkbenchOptions<L, S>,
): WorkbenchHandle {
  if (typeof document === "undefined") {
    throw new Error("mountWorkbench requires a browser document");
  }
  const doc = document;
  ensureStyles(doc);

  const { rules, format, presentation, hooks, sessionOptions, storageKey } = options;
  const readDraft = (): string | null => {
    if (!storageKey) return null;
    try {
      return window.localStorage.getItem(storageKey);
    } catch {
      return null;
    }
  };
  const writeDraft = (text: string): void => {
    if (!storageKey) return;
    try {
      window.localStorage.setItem(storageKey, text);
    } catch {
      // Storage can be unavailable (private mode, sandboxed iframe); drafts are optional.
    }
  };

  const root = doc.createElement("div");
  root.className = "rigidity-workbench";
  if (options.container) root.classList.add("rigidity-workbench--contained");

  const editorPane = doc.createElement("div");
  editorPane.className = "rigidity-workbench__editor";

  const toolbar = doc.createElement("div");
  toolbar.className = "rigidity-workbench__toolbar";

  const title = doc.createElement("span");
  title.className = "rigidity-workbench__title";
  title.textContent = options.title ?? "Level workbench";

  const hint = doc.createElement("span");
  hint.className = "rigidity-workbench__hint";
  hint.textContent = "Ctrl-/ to play";

  const playButton = doc.createElement("button");
  playButton.type = "button";
  playButton.className = "rigidity-workbench__play";
  playButton.textContent = "Play";

  toolbar.append(title, hint, playButton);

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

  const container = options.container ?? doc.body;
  container.appendChild(root);

  let destroyed = false;
  let gameHandle: GameHandle<S> | null = null;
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
        EDITOR_THEME,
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
    setStatus("Ready — Ctrl-/ to play", "info");
    showEditor();
  }

  const mergedHooks: GameHooks<S> = {
    start: hooks?.start ? (ctx) => hooks.start!(ctx) : undefined,
    transition: async (transition, ctx) => {
      if (transition.kind !== "step" || ctx.session.historyLength > 0) {
        const moves = ctx.session.historyLength;
        setStatus(`Moves: ${moves}`);
      }
      await hooks?.transition?.(transition, ctx);
    },
    solved: async (transition, ctx) => {
      const moves = ctx.session.historyLength;
      setStatus(`Solved in ${moves} ${moves === 1 ? "move" : "moves"}.`, "ok");
      await hooks?.solved?.(transition, ctx);
    },
    quit: hooks?.quit ? (ctx) => hooks.quit!(ctx) : undefined,
    closed: async (ctx) => {
      try {
        await hooks?.closed?.(ctx);
      } finally {
        returnToEditor();
      }
    },
  };

  async function run(): Promise<void> {
    if (destroyed || startingPlay || gameHandle !== null || currentRun !== null) return;

    startingPlay = true;
    updatePlayButton();

    const task = (async () => {
      setStatus("");
      const text = editor.state.doc.toString();
      let level: L;
      let session: Session<S>;
      try {
        level = format.parse(text);
        session = createSession(rules, level, sessionOptions);
      } catch (error) {
        setStatus(errorMessage(error), "error");
        return;
      }

      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      editorPane.hidden = true;
      playHost.hidden = false;
      backButton.hidden = false;
      updatePlayButton();

      try {
        const handle = await play(rules, level, {
          session,
          presentation,
          hooks: mergedHooks,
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

  async function stop(): Promise<void> {
    const handle = gameHandle;
    if (handle) {
      await handle.runtime.quit();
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
    void stop();
  });

  setStatus("Ready — Ctrl-/ to play", "info");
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
    stop,
    destroy,
    focus: () => editor.focus(),
  };
}
