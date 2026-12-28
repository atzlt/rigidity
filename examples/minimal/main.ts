import type { Direction } from "../../src/core";
import { play, type GameHooks } from "../../src/pixi";
import { game } from "./game";
import { parseLevel, pushFormat, starterLevelText, type PushState } from "./level";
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

async function bootGame(): Promise<void> {
  mount.replaceChildren();

  const shell = el("div", "demo-shell");
  const header = el("header", "demo-header");
  const title = el("h1", "demo-title", "Rigidity — minimal push puzzle");
  const hint = el("p", "demo-hint", "Arrows/WASD move · Z undo · R reset · Q quit");
  const status = el("p", "demo-status", "Playing");
  const advancedLink = el("a", "demo-link", "Advanced example");
  advancedLink.href = "advanced.html";
  const editLink = el("a", "demo-link", "Edit level");
  editLink.href = "?editor";

  header.append(title, hint, status, advancedLink, editLink);
  const stage = el("div", "demo-stage");
  shell.append(header, stage);
  mount.append(shell);

  const playingText = "Arrows/WASD move · Z undo · R reset · Q quit";
  const hooks: GameHooks<PushState, Direction> = {
    start() {
      status.textContent = playingText;
    },
    transition(_transition, { session }) {
      if (session.status === "unsolved") status.textContent = playingText;
    },
    solved() {
      status.textContent = "Solved! R resets · Z undoes";
    },
    quit() {
      status.textContent = "Closing…";
    },
    closed() {
      status.textContent = "Closed";
    },
  };

  try {
    await play(game, parseLevel(starterLevelText), {
      container: stage,
      resizeTo: stage,
      background: 0x0b1220,
      hooks,
    });
  } catch (error) {
    console.error(error);
    status.textContent = `Failed to start: ${error instanceof Error ? error.message : String(error)}`;
  }
}

async function bootEditor(): Promise<void> {
  mount.replaceChildren();
  const { mountWorkbench } = await import("../../src/editor");
  mountWorkbench({
    game,
    format: pushFormat,
    initialText: starterLevelText,
    storageKey: "rigidity:minimal:draft",
    container: mount,
  });
}

if (new URLSearchParams(location.search).has("editor")) {
  void bootEditor();
} else {
  void bootGame();
}
