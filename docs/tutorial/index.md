# Build a push puzzle step by step

This tutorial is a hands-on, chapter-by-chapter build of a small grid puzzle. You will create a host project, add the rules and level format, test the logic without graphics, mount a Pixi board, draw entities, update a HUD, add a custom animation, and finish with the level workbench.

Each chapter is short and ends with a checkpoint you can verify yourself. Type the code, run the command or open the browser, and compare what you see before moving on. Chapters 8–11 then go beyond the basic game to add views, hooks, custom animation, and the editor.

## What you are building

The game is a push puzzle:

```text
######
#.@$G#
#..$G#
######
```

- `#` is a wall, `.` and space are floor.
- `@` is the player, `+` is the player standing on a goal.
- `$` is a box, `*` is a box standing on a goal.
- `G` is a goal.

Every action moves the player one cell. If a box is in the target cell and the cell beyond it is free, the box is pushed one cell too. The level is solved when every box is on a goal.

## How to follow

- Work through the chapters in order. Each chapter uses only code introduced by that point.
- Code blocks import the package entry points `rigidity/core`, `rigidity/pixi`, and `rigidity/editor`. Chapter 1 creates a Vite project that installs `rigidity` as a dependency, so those imports work directly.
- Run `npm test` after logic chapters and `npm run dev` when there is something to see in the browser.
- When a chapter says **Try it yourself**, change something and predict the outcome before running it. Those small experiments are where the model becomes concrete.

## Chapters

1. [Set up a project](./01-setup.md) — create a Vite host, install Rigidity as a dependency, and verify the dev server.
2. [Turn level text into game state](./02-levels.md) — define `PushState`, parse the ASCII level directly into state, and round-trip it.
3. [Define the rules and start a session](./03-initial-state.md) — write `Rules` stubs and create a session from the initial state.
4. [Move the player](./04-move-player.md) — implement a first `step` and test it headlessly.
5. [Push boxes and reject moves](./05-push-boxes.md) — handle block pushes, reject illegal moves, and keep deltas in order.
6. [Detect completion and test history](./06-solved-and-history.md) — finish `isSolved`, undo, reset, and the solved gate.
7. [Put the board on screen](./07-playable-board.md) — mount a presentation with the placeholder fallback.
8. [Draw entities with views](./08-entity-views.md) — replace placeholders with Pixi view factories.
9. [Update a HUD with hooks](./09-hooks-and-hud.md) — use lifecycle hooks to keep host UI in sync.
10. [Add a custom animation](./10-custom-animation.md) — emit a custom delta and handle it on the default animator's timeline.
11. [Edit levels in the workbench](./11-workbench.md) — open the CodeMirror explorer and test a level in place.
12. [Next steps and exercises](./12-next-steps.md) — solidify what you built and pick follow-up challenges.

Let's start by creating a project that can import Rigidity.
