# 8. Update the HUD with hooks

Our game now moves, animates, and solves inside the canvas, but the status text above it never changes. It still shows the initial message. We want the page to announce what is happening, yet the rules and visuals should not have to know about HTML. How do we connect the two?

Rigidity gives us **hooks**: functions our page can supply for specific moments in the game’s life. We can think of them as notifications. Rigidity calls the one we are interested in, passing along whatever is useful at that moment. Let’s define them in `src/main.ts`:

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

Let’s follow one level from start to finish to see when each hook runs:

- `start` is called once, when the board is mounted and input is about to turn on. We use it to show the instructions.
- `transition` is called after every turn—after the player moves, after an undo, and after a reset—and once the animation has finished. The hook receives the current `session`, and `session.status` tells us whether the puzzle is solved. When an undo brings us back to an unsolved state, we put the instructions back.
- `solved` is called only when a move completes the puzzle. It runs after the board’s own win animation, so it is the right moment to change our HUD to the solved message.
- `quit` runs when quitting begins, before the board disappears. That gives us a chance to show “Closing…”. `closed` runs afterward, when the board and its visuals are gone.

Hooks may be asynchronous. If a transition hook takes its time, Rigidity waits for it before accepting another move, while undo and reset can still interrupt. If a hook throws an error, Rigidity logs it in the browser console and still finishes the cleanup.

Some animation belongs to the board itself rather than the page around it: pieces appearing when the level starts, celebrating a win, or sliding away when quitting. Those animations should go on the presentation so that every way of running our game—including the level editor we will add—uses them automatically:

```ts
lifecycle: {
  enter({ runtime }) {
    // entrance animation
  },
  async solved({ runtime }) {
    // win animation
  },
  async leave({ runtime }) {
    // exit animation before teardown
  },
},
```

We add this `lifecycle` field to `pushPresentation` alongside `entityVisuals` and `input`. Its callbacks receive the running game as `runtime`, so we can find the visual for any entity with `runtime.entity(id)`.

Let’s see the waiting behavior in action. We can make `transition` async and wait 300 ms:

```ts
async transition() {
  await new Promise((resolve) => setTimeout(resolve, 300));
}
```

Moves now pause briefly before the next key is accepted, while undo and reset still respond immediately.
