# 8. Update the HUD with hooks

The text in `#status` belongs to our page, not to the puzzle. We want it to react to game events, so Rigidity gives us **hooks**: functions our page can provide for specific moments. Let's add them in `src/main.ts`:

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

Then we pass `hooks` to `play`:

```ts
void play(game, parseLevel(starterLevelText), {
  container: document.getElementById("app")!,
  resizeTo: document.getElementById("app")!,
  background: 0x0b1220,
  hooks,
});
```

Here is what each hook lets us do:

- `start` runs when the board is ready and input is about to turn on. Here we show the controls.
- `transition` runs after every turn—whether the player moved, undid, or reset—and after the screen has finished animating. The `session` tells us whether the puzzle is currently solved; if an undo makes it unsolved again, we restore the instruction text.
- `solved` runs when a move completes the puzzle. It runs after any win animation on the board, so it is the right place for our final HUD message.
- `quit` runs when quitting begins, before the board disappears. `closed` runs afterward, when the board and visuals are gone.

Our hooks can be async. If a transition hook waits, the game waits too before accepting the next move; undo and reset can still interrupt. If a hook throws an error, Rigidity logs it to the browser console and still cleans up.

Animations that belong to the board itself—pieces appearing at the start, celebrating a win, sliding out on exit—go on the presentation so both the regular game and the level editor can reuse them:

```ts
lifecycle: {
  enter({ runtime }) {
    // runs when the board appears
  },
  async solved({ runtime }) {
    // runs after the winning move
  },
  async leave({ runtime }) {
    // runs when quitting
  },
},
```

Let's add `lifecycle` to `pushPresentation` alongside `entityVisuals` and `input`. The supplied `runtime` lets our animation find an entity's drawing by its id with `runtime.entity(id)`.

Let's make `transition` async and wait 300 ms:

```ts
async transition() {
  await new Promise((resolve) => setTimeout(resolve, 300));
}
```

The player cannot make another move until the delay finishes, while undo and reset still respond immediately.
