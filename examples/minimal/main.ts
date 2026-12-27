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
  const status = el("p", "demo-status", "Moves: 0");
  const editLink = el("a", "demo-link", "Edit level");
  editLink.href = "#editor";

  header.append(title, hint, status, editLink);
  const stage = el("div", "demo-stage");
  shell.append(header, stage);
  mount.append(shell);

  void (async () => {
    try {
      const level = pushFormat.parse(starterLevelText);
      await play(pushRules, level, {
        presentation: pushPresentation,
        container: stage,
        resizeTo: stage,
        hooks: {
          transition(transition, ctx) {
            if (transition.kind === "step" && ctx.session.status !== "solved") {
              status.textContent = `Moves: ${ctx.session.historyLength}`;
            }
          },
          solved(_transition, ctx) {
            status.textContent = `Solved in ${ctx.session.historyLength} moves! Press Q to edit.`;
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
    rules: pushRules,
    format: pushFormat,
    initialText: starterLevelText,
    presentation: pushPresentation,
    storageKey: "rigidity:minimal:draft",
    title: "Minimal push puzzle — workbench",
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
