import type { Direction } from "../../src/core";
import { AdvancedGame } from "./game";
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
  const title = el("h1", "demo-title", "Rigidity — advanced example");
  const hint = el(
    "p",
    "demo-hint",
    "Arrows/WASD move · Z undo across levels · R reset this level · Q quit",
  );
  const status = el("p", "demo-status", "Level 1");
  const minimalLink = el("a", "demo-link", "Minimal example");
  minimalLink.href = "./index.html";
  const playAgainLink = el("a", "demo-link", "Restart demo");
  playAgainLink.href = location.href;

  header.append(title, hint, status, minimalLink, playAgainLink);
  const stage = el("div", "demo-stage");
  shell.append(header, stage);
  mount.append(shell);

  const game = new AdvancedGame({
    container: stage,
    onLevel(levelId) {
      status.textContent = `Level ${levelId + 1}`;
    },
  });

  const moves: Record<string, Direction> = {
    ArrowUp: "up",
    ArrowDown: "down",
    ArrowLeft: "left",
    ArrowRight: "right",
    w: "up",
    W: "up",
    s: "down",
    S: "down",
    a: "left",
    A: "left",
    d: "right",
    D: "right",
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const direction = moves[event.key];
    if (direction) {
      event.preventDefault();
      game.move(direction);
      return;
    }
    if (event.key === "z" || event.key === "Z") {
      event.preventDefault();
      game.undo();
      return;
    }
    if (event.key === "r" || event.key === "R") {
      event.preventDefault();
      game.reset();
      return;
    }
    if (event.key === "q" || event.key === "Q") {
      event.preventDefault();
      status.textContent = "Closing…";
      window.removeEventListener("keydown", onKeyDown);
      void game.quit().then(() => {
        status.textContent = "Closed";
      });
    }
  };

  window.addEventListener("keydown", onKeyDown);

  try {
    await game.start();
  } catch (error) {
    console.error(error);
    window.removeEventListener("keydown", onKeyDown);
    status.textContent = `Failed to start: ${error instanceof Error ? error.message : String(error)}`;
  }
}

void bootGame();
