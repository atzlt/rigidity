# 8. Update the HUD with hooks

The status line is host DOM, not game state. Update it when gameplay starts, moves, solves, quits, or closes using runtime hooks in `src/main.ts`:

```ts
import type { GameHooks } from "rigidity/pixi";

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

The order explains why the messages land at the right moment:

- `start` runs once the scene is mounted and presentation `enter` has finished, before input unlocks.
- `transition` runs after every animation and reset. Undoing from solved back to unsolved restores the playing message here.
- `solved` runs only for a `step` that solved the level, after `transition` and after the presentation's solved animation.
- `quit` runs when quit is requested, before teardown; `closed` runs after visuals and layers are gone.

Hooks can be async; the runtime waits for them. Errors are logged with `console.error` and do not stop later stages.

Animated board transitions belong in `Presentation.lifecycle`, so all hosts share them:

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

Add this field to `pushPresentation` alongside `entityVisuals` and `input`.

Try this: make `transition` async and wait 300 ms:

```ts
async transition() {
  await new Promise((resolve) => setTimeout(resolve, 300));
}
```

Moves wait for the delay, while undo and reset still interrupt.
