# 6. Assemble the presentation and page

Now we bring the visual pieces together in `examples/advanced/presentation.ts`:

```ts
import { advancedAnimator } from "./animator";

function entityNodes(runtime: GameRuntime<LevelState, AdvancedAction>) {
  return runtime.session.state.entities.flatMap((entity) => {
    const handle = runtime.entity(entity.id);
    return handle ? [visualContent(handle.visual)] : [];
  });
}

export const advancedPresentation: Presentation<LevelState, AdvancedAction> = {
  layers: [backgroundLayer(), coloredBoardLayer(), entityLayer()],
  entityVisuals: {
    player: {
      texture: Texture.WHITE,
      size: 0.5,
      tint: 0xffffff,
      order: 2,
    },
    portal: {
      texture: Texture.WHITE,
      size: 0.72,
      tint: 0xffd08a,
      alpha: 0.9,
      order: 1,
    },
  },
  animator: advancedAnimator,
  lifecycle: {
    enter({ runtime }) {
      const nodes = entityNodes(runtime);
      if (nodes.length === 0) return;
      gsap.from(nodes, {
        duration: 0.35,
        pixi: { scale: 0 },
        stagger: 0.06,
        ease: "back.out(1.7)",
      });
    },
    leave({ runtime }) {
      const nodes = entityNodes(runtime);
      if (nodes.length === 0) return;
      return new Promise<void>((resolve) => {
        gsap.to(nodes, {
          duration: 0.18,
          pixi: { scale: 0 },
          ease: "power1.in",
          overwrite: true,
          onComplete: resolve,
        });
      });
    },
  },
};
```

The parts fit together in a clear order:

- `layers` is a bottom-to-top paint stack: the tinted background first, the colored board above it, and the built-in `entityLayer()` last so player and portal visuals draw inside cells.
- `entityVisuals` stays deliberately plain. A white square for the player and a larger warm square for the portal are enough; the visual character of the demo comes from the colored cells and background.
- `animator` comes from `animator.ts`, where the default animator is configured with slightly slower spawn and removal fades and the player’s `transition` motion also tweens the background tint. A level runtime only handles its own moves and portal delta; moving to another room is the host’s job.
- `lifecycle.enter` runs whenever the host mounts a room: at the start of the game, after a portal crossing, or when restoring a checkpoint. It collects each entity’s visual content node through `runtime.entity(id)` and scales the nodes in with a short stagger.
- `lifecycle.leave` runs during teardown when the host destroys the old level. It returns a promise that resolves after the pieces shrink away, so `await previous.destroy()` waits for the exit animation before the next room is mounted.
- The host mounts a restored portal checkpoint through the same `game` definition used for fresh rooms, so returning to a previous room restores its history and plays its entrance animation. Same-room undo and reset run in place without remounting, so they do not trigger the lifecycle.

The page code in `examples/advanced/main.ts` creates a shell and asks the host controller to run the game:

```ts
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
  // ...WASD aliases...
};

const onKeyDown = (event: KeyboardEvent): void => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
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
await game.start();
```

The page listener translates key presses into calls on the host controller. The controller dispatches movement to the active level runtime, turns `z` into a session undo (or a portal-checkpoint restore when the active history is exhausted), turns `r` into the active runtime’s reset, and turns `q` into teardown. Each runtime is created by `play` with `keyboard: false`, so Rigidity’s built-in keyboard listener stays out of the way of the host’s controls.

`game.ts` still exports a plain `game` object pairing `advancedRules` and `advancedPresentation`. The `AdvancedGame` controller passes a fresh room’s one-element history or a restored room’s saved history to `play`, which builds the session with `createSession` or `restoreSession` respectively. `main.ts` owns only the page shell, status text, and key translation; the scene inside `#app` and the lifecycle of each room belong to Rigidity and the host controller.
