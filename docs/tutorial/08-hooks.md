# 8. Update the HUD with hooks

The `#status` element belongs to the page, not game state. Runtime hooks inform the host when actions, solve, quit, and teardown happen. Board-level visual sequences such as entrance, win, and exit animations belong in `Presentation.lifecycle`, so every host (scene or workbench) can reuse them.

Define hooks in `src/main.ts`:

```ts
import type { GameHooks } from "rigidity/pixi";

const playingText = "Arrows/WASD move · Z undo · R reset · Q quit";

const hooks: GameHooks<PushState, Direction> = {
  start() {
    status.textContent = playingText;
  },
  transition(_transition, { session }) {
    status.textContent = session.status === "solved" ? "Solved! R resets · Z undoes" : playingText;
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
```

Pass `hooks` to `play`:

```ts
void play(game, parseLevel(starterLevelText), {
  container: document.getElementById("app")!,
  resizeTo: document.getElementById("app")!,
  background: 0x0b1220,
  hooks,
});
```

Hook order:

- `start`: after the scene mounts and presentation `enter` finishes, before input unlocks.
- `transition`: after animation and finalize for every step, undo, and reset.
- `solved`: only for a `step` that leaves the session solved; runs after `transition` and after `presentation.lifecycle.solved`.
- `quit`: when quit is requested, alongside presentation `leave`, before teardown.
- `closed`: after visuals/layers are destroyed.

Hooks can be async and are awaited. Errors are caught and logged with `console.error`; the pipeline and teardown continue.

Add a `lifecycle` field alongside the existing presentation fields when board-level visual transitions should be shared:

```ts
lifecycle: {
  enter({ runtime }) {
    // entrance animation; runtime.entity(id) returns { host, visual }
  },
  async solved({ runtime }) {
    // win animation
  },
  async leave({ runtime }) {
    // exit animation before teardown
  },
},
```

Make `transition` async to see input locking:

```ts
async transition() {
  await new Promise((resolve) => setTimeout(resolve, 300));
}
```

Moves wait for 300 ms; undo and reset still interrupt. Log inside `solved` after solving to confirm the order.
