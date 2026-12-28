import { play } from "../../src/pixi";
import { pushFormat, starterLevelText } from "./level";
import { pushPresentation } from "./presentation";
import { pushRules } from "./rules";
import "./style.css";

const app = document.getElementById("app");
if (!app) throw new Error("#app element missing");
const mount = app;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function bootGame(): void {
  mount.replaceChildren();

  const shell = el("div", "demo-shell");
  const header = el("header", "demo-header");
  const title = el("h1", "demo-title", "Rigidity — minimal push puzzle");
  const hint = el("p", "demo-hint", "Arrows/WASD move · Z undo · R reset · Q back to editor");
  const status = el("p", "demo-status", "Playing");
  const editLink = el("a", "demo-link", "Edit level");
  editLink.href = "#editor";

  header.append(title, hint, status, editLink);
  const stage = el("div", "demo-stage");
  shell.append(header, stage);
  mount.append(shell);

  void (async () => {
    try {
      const initialState = pushFormat.parse(starterLevelText);
      await play({ rules: pushRules, presentation: pushPresentation }, initialState, {
        container: stage,
        resizeTo: stage,
        background: 0x0b1220,
        hooks: {
          solved() {
            status.textContent = "Solved! Press Q to edit.";
          },
          closed() {
            if (location.hash !== "#editor") location.hash = "#editor";
          },
        },
      });
    } catch (error) {
      console.error(error);
      status.textContent = `Failed to start: ${error instanceof Error ? error.message : String(error)}`;
    }
  })();
}

async function bootEditor(): Promise<void> {
  mount.replaceChildren();
  const { mountWorkbench } = await import("../../src/editor");
  mountWorkbench({
    game: { rules: pushRules, presentation: pushPresentation },
    format: pushFormat,
    initialText: starterLevelText,
    storageKey: "rigidity:minimal:draft",
  });
}

window.addEventListener("hashchange", () => {
  location.reload();
});

if (location.hash === "#editor") {
  void bootEditor();
} else {
  bootGame();
}
