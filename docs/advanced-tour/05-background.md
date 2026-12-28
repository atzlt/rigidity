# 5. Let the background follow the player

Behind the board, the example draws a full-stage backdrop whose tint follows the color of the cell under the player. The layer allocates the backdrop, publishes it through shared context, and paints its initial appearance in `layout`. Every later color change is a tween driven by the animator.

## The layer publishes its backdrop

In `examples/advanced/layers.ts`, the background layer creates one white `Graphics` object, adds it to the root, and publishes it. All geometry and the initial tint are set in `layout`:

```ts
export const BACKGROUND_KEY = Symbol("advanced-background");

function darken(color: number, amount: number): number {
  const r = Math.round(((color >> 16) & 0xff) * amount);
  const g = Math.round(((color >> 8) & 0xff) * amount);
  const b = Math.round((color & 0xff) * amount);
  return (r << 16) | (g << 8) | b;
}

export function backdropTint(cellColor: number): number {
  return darken(cellColor, 0.32);
}

function currentCellColor(state: LevelState): number {
  const player = entityById(state, state.playerId);
  if (!player) return DEFAULT_FLOOR_COLOR;
  return state.colors[player.pos.y]?.[player.pos.x] ?? DEFAULT_FLOOR_COLOR;
}

export function backgroundLayer(): CustomLayerDefinition<LevelState, Direction> {
  return {
    create(ctx: VisualContext<LevelState>): Layer<LevelState, Direction> {
      const root = new Container();
      const backdrop = new Graphics();
      root.addChild(backdrop);
      ctx.shared.set(BACKGROUND_KEY, backdrop);

      return {
        root,
        layout() {
          backdrop.clear();
          backdrop.rect(-4000, -4000, 8000, 8000).fill(0xffffff);
          backdrop.tint = backdropTint(currentCellColor(ctx.state));
        },
        destroy() {
          ctx.shared.delete(BACKGROUND_KEY);
        },
      };
    },
  };
}
```

The layer has three focused responsibilities:

- `create` allocates the persistent objects and publishes the backdrop through `ctx.shared`, giving the animator a handle to the same `Graphics` object.
- `layout` runs once on mount, so a fresh or restored level begins with the tint of the cell under the player. The rectangle extends far beyond any normal stage, so resizing leaves its pixel geometry valid. If the projection changes, `layout` repaints the oversized rectangle at the current state’s tint.
- `destroy` removes the shared entry when the level is torn down.

The layer does not define `update`: an accepted move changes which cell the player occupies, not the backdrop’s geometry, and the color change is an animation rather than a redraw.

## The animator owns the tint tween

Every accepted move returns a `transition` delta for the player. `examples/advanced/animator.ts` registers a `transition` motion that first applies the standard slide and then, when the moved entity is the player, tweens the backdrop to the color of the player’s cell in the after-state:

```ts
export const advancedAnimator: AnimatorFactory<LevelState, AdvancedAction> = (ctx) => {
  const animator = createDefaultAnimator<LevelState, AdvancedAction>({
    timing: { move: 0.12, spawn: 0.22, remove: 0.18, ease: "power1.out" },
  });

  animator.register("transition", (delta, api) => {
    transitionMotion(delta, api);
    if (!isTransitionDelta(delta)) return;

    const after = api.transition.after as LevelState;
    const player = entityById(after, after.playerId);
    if (!player || delta.id !== player.id) return;

    const backdrop = ctx.shared.get(BACKGROUND_KEY) as Graphics | undefined;
    if (!backdrop) return;
    const color = after.colors[player.pos.y]?.[player.pos.x] ?? DEFAULT_FLOOR_COLOR;
    api.timeline.to(
      backdrop,
      {
        pixi: { tint: backdropTint(color) },
        duration: api.timing.move,
        ease: api.timing.ease,
      },
      0,
    );
  });

  return animator(ctx);
};
```

The animator factory receives the runtime context, so the registered motion can read the backdrop from `ctx.shared`. `transitionMotion` handles the slide, and the tint tween is added at time `0` on the same GSAP timeline, so both run together. `pixi: { tint: ... }` blends the color through RGB, and the timing comes from the animator configuration. Because the tween belongs to the timeline, the runtime cancels and replaces it with the rest of the turn animation automatically. Undo and reset produce their own player `transition` deltas, so they also tween the backdrop to the player’s restored cell.

Between transitions, `layout` owns the backdrop’s appearance; during a transition, the animator owns it. No `update` method is needed.
