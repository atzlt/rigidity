# 12. Next steps and exercises

You have built a small game and touched every major layer of Rigidity. This chapter summarizes the route and gives exercises that apply the ideas without hand-holding every line.

## What you built

| Chapter | Code                                        | Concept                                                                                             |
| ------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1       | `package.json`, `index.html`, `src/main.ts` | Host project installing `rigidity`, `pixi.js`, and `gsap`.                                          |
| 2       | `src/level.ts`, tests                       | `PushState`; parser text → initial state; round-trip tests with `LevelFormat`.                      |
| 3       | `src/rules.ts`, tests                       | Typed `Rules<PushState, Direction>` with `step`/`isSolved`; `createSession`.                        |
| 4       | `step` movement                             | Typed action `A`, validate → mutate → deltas, `Session.dispatch`, rejection.                        |
| 5       | box pushing                                 | Multiple ordered deltas, blocked pushes, clean rejection.                                           |
| 6       | `isSolved`, history tests                   | Solved gate, unbounded history, reset-inclusive undo, diff deltas.                                  |
| 7       | `src/presentation.ts`, `play()`             | `Presentation`, defaults for projection/board/entity layer/animator, sprites, explicit typed input. |
| 8       | `src/visuals.ts`                            | `EntityVisual` factories in screen pixels via projection, `update`/`layout`/`order`, `content`.     |
| 9       | hooks in `src/main.ts`                      | Host HUD with runtime hooks; presentation lifecycle ordering.                                       |
| 10      | `src/animator.ts`, `bump` delta             | Default animator extension via `register`, shared timeline, finalize restoration.                   |
| 11      | `?editor`, dynamic import                   | Game-only workbench, host-styled semantic DOM, lazy editor bundle.                                  |

Keep the completed project nearby while working through exercises.

## Exercises

### 1. Color a box with a tween binding

The default animator automatically tweens visual properties when a numeric entity property changes on any delta naming that entity. Add a numeric `glow` field to boxes: `1` on a goal, `0` otherwise.

Hints:

- Add `glow: 0` when creating boxes in `parsePushLevel` and include a `BoxEntity` type or intersection with `glow: number`.
- After every accepted move, recompute `glow` for boxes using goals and `samePos`, before returning deltas.
- In the box `EntityVisual`, declare:
  ```ts
  tween: {
    glow: {
      target: root,
      property: "alpha",
      map: (value) => 0.75 + 0.25 * value,
    },
  },
  ```
  and set `root.alpha = 0.75 + 0.25 * box.glow` in `update`. No `preserveAlpha` is needed: bindings target the visual-owned `root`, while runtime spawn/despawn fades touch the host.
- The default animator compares before/after `glow` whenever a delta names the box (`transition` or `bump`), so no new motion is needed.

Test by pushing boxes on/off goals and undoing/resetting to see alpha animate. Alternatively animate a transform on `visual.content`.

### 2. Add a move counter HUD

Store accepted move count in host code, not state:

- In `hooks.transition`, increment only when `transition.kind === "step"`.
- For undo, decrement if history exists or derive from `session.historyLength` and reset semantics; decide what reset should display.
- Show it in a host element beside status.

This keeps derived host UI outside state while using transitions as events.

### 3. Mark reachable cells with a custom layer

Compute reachable floor cells from the player with `bfs` from `rigidity/core`, then draw markers over cells using a custom `Layer` in `Presentation.layers`:

```ts
function reachableLayer(): LayerDefinition<MyState, MyAction> {
  return {
    create(ctx) {
      const root = new Container();
      const graphics = new Graphics();
      root.addChild(graphics);
      const draw = (state: MyState) => {
        graphics.clear();
        for (const point of reachableFrom(state, playerOf(state).pos)) {
          const rect = ctx.projection.cellRect(point.x, point.y);
          graphics.circle(rect.x + rect.width / 2, rect.y + rect.height / 2, rect.width * 0.12);
        }
        graphics.fill({ color: 0xffffff, alpha: 0.25 });
      };
      draw(ctx.state);
      return { root, update: draw, layout: () => draw(ctx.state) };
    },
  };
}
```

Place it before or after `entityLayer()` in the ordered stack depending on whether markers belong behind or above entities. Decide whether markers should change during animation (reconcile update has a transition) or only at finalize (update without transition).

### 4. Add a second level and simple level picker

Keep the same rules/format/game, add another ASCII string, and let a host button/link switch levels. Create a new `GameRuntime`/`play(game, parseLevel(text), ...)` and tear down the previous handle with `destroy()`/`unmount()`. Consider per-level history (each session has its own) vs game-wide progress.

### 5. Add host pause/resume/restart controls

Use `runtime.undo()`, `runtime.reset()`, and `runtime.quit()` from host DOM controls. `quit()` returns a promise and runs presentation `leave` + hooks; await it before replacing host UI. Wire a reset button calling `runtime.reset()` during animation; it cancels the animation and applies reset immediately.

### 6. Try projections and multiple entity layers

- Give your presentation a `fixedProjection({ cellSize: 48 })` and wrap it with `translateProjection`/`scaleProjection`/`reflectProjection`; verify visuals still draw cell-sized Graphics via `layout`.
- Split entities into two `entityLayer({ include })` entries with a custom layer between them (for example markers below a shading layer, actors above). Remember each entity must match at most one entity layer; an overlap is an explicit mount error.

### 7. Read one channel of the guide

Pick a topic you used mechanically and read its guide chapter:

- [How a game runs a turn](../guide/01-execution-model.md) and [deltas in depth](../guide/05-deltas.md) explain chapters 4–6 and 10.
- [Projection and layers](../guide/06-presentation-and-theme.md), [entity visuals](../guide/07-entity-views.md), and [the default animator](../guide/09-animation.md) go deeper than the tutorial.
- [Custom animation](../guide/10-custom-animation.md), [runtime and input](../guide/11-runtime-and-input.md), and [lifecycle hooks](../guide/12-hooks.md) cover interruption, teardown, async hooks, and registered motions.
- [Integration and deployment](../guide/14-integration.md) covers taking the project to a static host.

Exact signatures and member descriptions live in the generated [API reference](../reference/index.md).

You now know enough to build another grid puzzle. Next, choose which rules and presentation pieces your game needs — and replace or compose any layer that gets in your way.
