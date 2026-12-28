# Build a push puzzle step by step

This tutorial is a hands-on, chapter-by-chapter build of a small grid puzzle. You create a host project, write typed rules and a level format, test logic headlessly, mount a screen-space Pixi board, draw entity visuals, update a HUD, register a custom animation, and finish with the level workbench.

Each chapter is short and ends with a checkpoint. Type the code, run the command or open the browser, and compare what you see before continuing.

## What you are building

```text
######
#.@$G#
#..$G#
######
```

- `#` is a wall, `.` and space are floor.
- `@` is the player, `+` the player on a goal.
- `$` is a box, `*` a box on a goal.
- `G` is a goal.

Every move steps the player one cell. A box in the target cell is pushed one cell farther if that cell is free. The level is solved when every box is on a goal.

## How to follow

- Work through chapters in order; each uses only code introduced so far.
- Code imports package entry points `rigidity/core`, `rigidity/pixi`, and `rigidity/editor`. Chapter 1 creates a Vite host that installs `rigidity` as a dependency.
- Run `npm test` after logic chapters and `npm run dev` when there is something to see.
- When a chapter says **Try it yourself**, change something and predict the outcome before running it.

## Chapters

1. [Set up a project](./01-setup.md) — create a Vite host, install Rigidity, verify dev server.
2. [Turn level text into game state](./02-levels.md) — define `PushState`, parse ASCII directly to state, round-trip it.
3. [Define rules and start a session](./03-initial-state.md) — write typed `Rules<PushState, Direction>` and test initial state.
4. [Move the player](./04-move-player.md) — typed actions, first `step`, session dispatch tests.
5. [Push boxes and reject moves](./05-push-boxes.md) — push rules, rejection, ordered deltas.
6. [Detect completion and test history](./06-solved-and-history.md) — `isSolved`, undo/reset, history.
7. [Put the board on screen](./07-playable-board.md) — presentation defaults, sprite visuals, explicit input, `play(game, initialState, options)`.
8. [Draw entities with entity visuals](./08-entity-views.md) — custom `EntityVisual` factories in screen pixels.
9. [Update a HUD with hooks](./09-hooks-and-hud.md) — host HUD sync and lifecycle ordering.
10. [Add a custom animation](./10-custom-animation.md) — emit a custom delta and register a motion on the default animator.
11. [Edit levels in the workbench](./11-workbench.md) — mount the CodeMirror workbench with the complete game; host styles the DOM.
12. [Next steps and exercises](./12-next-steps.md) — review and follow-up challenges.

Let's start by creating a host project that imports Rigidity.
