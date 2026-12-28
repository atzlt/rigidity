# 9. Update a HUD with hooks

The game lives in `#app`, but the page also has a host-owned `#status` element outside the board. In this chapter you will use lifecycle hooks to update that HUD when gameplay starts, moves, solves, quits, or closes.

## Hooks in the transition lifecycle

Runtime hooks are optional callbacks that may be synchronous or return a promise. They run in a fixed order:

| Hook         | When it runs                                                                  |
| ------------ | ----------------------------------------------------------------------------- |
| `start`      | After the board mounts, before input becomes ready.                           |
| `transition` | After each step, undo, or reset has animated and finalized.                   |
| `solved`     | After the `transition` hook of the step that solved the level.                |
| `quit`       | When quit is requested, before teardown; the animation has been cancelled.    |
| `closed`     | After input is detached, views and layers are destroyed, and cleanup is done. |

The runtime passes a context `{ session, runtime }` to hooks, and transition/solved hooks also receive the `Transition` (`kind`, `before`, `after`, `deltas`). The runtime awaits each hook before continuing, so a slow async hook delays the next action. Each hook's errors are caught and logged independently with `console.error`, so one failing hook does not skip the rest of teardown.

## Update the entry point

Replace `src/main.ts` with the version below. It uses `start`, `transition`, `solved`, and `quit`/`closed` to drive the status text.

```ts
import { play } from "rigidity/pixi";
import { parsePushLevel, starterLevelText } from "./level";
import { pushPresentation } from "./presentation";
import { pushRules } from "./rules";

const playingText = "Playing — arrows/WASD, Z undo, R reset, Q quit.";

async function boot(): Promise<void> {
  const status = document.getElementById("status");
  const container = document.getElementById("app");
  if (!status || !container) throw new Error("Missing #status or #app element");

  status.textContent = "";

  const initialState = parsePushLevel(starterLevelText);
  await play(pushRules, initialState, {
    presentation: pushPresentation,
    container,
    resizeTo: container,
    hooks: {
      start() {
        status.textContent = playingText;
        status.dataset.state = "playing";
      },
      transition(_transition, { session }) {
        const solved = session.status === "solved";
        status.textContent = solved ? "Solved! Press R to reset or Z to undo." : playingText;
        status.dataset.state = session.status;
      },
      solved(transition) {
        console.log("Solved on a", transition.kind, "transition");
      },
      quit() {
        status.textContent = "Closing…";
        status.dataset.state = "closing";
      },
      closed() {
        status.textContent = "Game closed.";
        status.dataset.state = "closed";
      },
    },
  });
}

void boot().catch((error) => {
  console.error(error);
  const status = document.getElementById("status");
  if (status) status.textContent = `Failed to start: ${String(error)}`;
});
```

A few deliberate choices:

- `transition` reads `session.status` from the context and updates text for every step, undo, and reset. If you solve, undo back to unsolved, and reset, the HUD follows because each of those arrives through the same hook.
- `solved` only runs for a `step` that made the session solved. It is called after `transition`, so the status text is already updated when `solved` runs.
- `quit` sets a closing state before teardown. The runtime then destroys the scene and calls `closed`; the `#status` element is outside the canvas, so it remains in the page and can show the final message.
- If a hook were `async`, the runtime would await it. For example, an async `quit` could `await` a route transition before `closed` runs.

## Try it yourself

1. Add an async `transition` hook that `await`s a short `setTimeout` (for example 500 ms) and then logs the delta types. Notice that game actions wait until the hook finishes; undo/reset remain available and can supersede the transition.
2. Throw an error inside the `transition` hook. Confirm the error is logged, the `solved` hook still runs on a solving move, and input resumes.
3. Add a `btn` host button `Undo` that calls `handle.runtime.undo()`. To do that, store the `GameHandle` returned by `play` outside the hook closures.

## Checkpoint

- [ ] On load, the status says `Playing — …`.
- [ ] Solving changes the status to the solved message.
- [ ] Undoing after solving changes it back to the playing message.
- [ ] Pressing `q` shows `Closing…` and then `Game closed.`.
- [ ] You can describe when each hook runs relative to animation, finalize, and input readiness.

The HUD stays honest about the session. Next, add a game-specific effect on the animator timeline.
