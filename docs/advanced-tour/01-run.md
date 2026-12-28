# 1. Start the advanced example

Let’s open the example and see the whole tour in motion before reading its parts. From the Rigidity project folder, we install the dependencies and start the development server:

```bash
npm install
npm run dev
```

Then we open `http://localhost:5173/advanced.html`. The controls are written along the top of the page:

- arrows or WASD move the player
- `z` undoes the last change, including a portal crossing or a reset
- `r` resets the current room
- `q` quits

Let’s try a short path. We step onto the portal with the right arrow. The first room disappears, the second room fades in, and the status line changes to `Level 2`. Pressing `z` brings the first room back at the position we left it. Walking around the colored cells changes the background behind the board, and pressing `r` in the second room returns the player to that room’s starting cell without returning to the first room.

The code is split into a few small files:

- `level.ts` defines one room’s state, reads the two room patterns, and creates fresh initial states.
- `rules.ts` moves the player and reports portal crossings as deltas.
- `layers.ts` draws the background and the colored board.
- `animator.ts` configures the default animator and extends the player’s `transition` motion so it also tweens the background tint.
- `presentation.ts` joins layers, entity visuals, the animator, and the enter/leave animations.
- `game.ts` pairs rules with the presentation and defines the host `AdvancedGame` controller that switches levels, checkpoints each room’s history at portals, and delegates undo and reset to the active session.
- `main.ts` creates the page shell, translates keys into host controller calls, and starts the game.

In the next chapters we read each file in turn, starting with the state for one room.
