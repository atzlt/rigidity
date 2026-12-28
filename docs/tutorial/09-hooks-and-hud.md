# 9. Update a HUD with hooks

The game lives in `#app`, and the page has a host-owned `#status` element outside the board. In this chapter you use lifecycle hooks to update that HUD when gameplay starts, moves, solves, quits, or closes.

## Hooks in the transition lifecycle

Runtime hooks are optional callbacks that may be synchronous or return a promise:

| Hook         | When it runs                                                                                                     |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| `start`      | After mount and presentation lifecycle `enter`, before input becomes ready.                                      |
| `transition` | After each step, undo, or reset has animated and finalized.                                                      |
| `solved`     | After the `transition` hook and after `presentation.lifecycle.solved` finish for the step that solved the level. |
| `quit`       | When quit is requested, before teardown; animation is cancelled and presentation `leave` runs alongside it.      |
| `closed`     | After input is detached, visuals/layers are destroyed, and cleanup is done.                                      |

The runtime passes a context `{ session, runtime }` to hooks, and transition/solved hooks receive the typed `Transition` (`kind`, `action`, `before`, `after`, `deltas`). The runtime awaits each hook before continuing, so a slow async hook delays the next action. Hook and presentation-lifecycle errors are caught and logged independently with `console.error`, so one failure does not skip remaining stages or teardown.

Visual-only work such as entrance, win, and exit animation belongs in `Presentation.lifecycle` (`enter`, `solved`, `leave`), not in host hooks; scenes and the workbench can then reuse it.

## Update the entry point

Replace `src/main.ts` with this version. It uses `start`, `transition`, `solved`, and `quit`/`closed` to drive status text.

```ts
import type { Direction } from "rigidity/core";
import { play, type Game, type GameHooks } from "rigidity/pixi";
import { parsePushLevel, starterLevelText } from "./level";
import { pushPresentation } from "./presentation";
import { pushRules, type PushState } from "./rules";

const playingText = "Playing — arrows/WASD, Z undo, R reset, Q quit.";

const game: Game<PushState, Direction> = { rules: pushRules, presentation: pushPresentation };

async function boot(): Promise<void> {
  const status = document.getElementById("status");
  const container = document.getElementById("app");
  if (!status || !container) throw new Error("Missing #status or #app element");
  status.textContent = "";

  const hooks: GameHooks<PushState, Direction> = {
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
  };

  const initialState: PushState = parsePushLevel(starterLevelText);
  await play(game, initialState, {
    container,
    resizeTo: container,
    background: 0x0b1220,
    hooks,
  });
}

void boot().catch((error) => {
  console.error(error);
  const status = document.getElementById("status");
  if (status) status.textContent = `Failed to start: ${String(error)}`;
});
```

A few deliberate choices:

- `transition` reads `session.status` from context and updates text for every step, undo, and reset. If you solve, undo back to unsolved, and reset, the HUD follows because each is a transition.
- `solved` runs only for a `step` that made the session solved. It runs after `presentation.lifecycle.solved` has finished, so any board-level win animation is already complete when the hook runs.
- `quit` begins the closing state; presentation `leave` runs alongside, then teardown destroys visuals/layers, then `closed` runs. `#status` is outside the canvas and remains in the page.
- If a hook is `async`, the runtime awaits it. For example, an async `quit` delays teardown until it resolves; an async `transition` or `solved` hook keeps actions locked.

## Try it yourself

1. Add an async `transition` hook that awaits a short `setTimeout` (for example 500 ms), then logs delta types. Game actions wait for it; undo/reset remain available and can supersede the transition.
2. Throw an error inside the `transition` hook. Confirm the error is logged, `presentation.lifecycle.solved` and the `solved` hook still run on a solving move, and input resumes.
3. Add a host button `Undo` that calls `handle.runtime.undo()`. Store the `GameHandle` returned by `play` outside hook closures; also check the returned transition for `null` when busy.
4. Add a `Presentation.lifecycle.enter` animation that fades entity visuals in, and observe that it runs before `start` enables input.

## Checkpoint

- [ ] On load, status says `Playing — …`.
- [ ] Solving changes status to the solved message after the solved hook runs.
- [ ] Undoing after solving changes it back to playing.
- [ ] Pressing `q` shows `Closing…` and then `Game closed.`.
- [ ] You can describe hook order relative to animation, finalize, presentation lifecycle, and input readiness.

Next, add a game-specific effect on the animator timeline.
