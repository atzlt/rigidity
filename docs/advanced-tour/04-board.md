# 4. Draw a colored board with a custom layer

The default board layer fills walkable cells with one color and draws a grid. Our example wants each walkable cell to show its own color with a softer, rounded style, so we replace the board with a custom layer in `examples/advanced/layers.ts`.

Every layer is a factory that returns an object with a Pixi `root`, plus optional `update`, `layout`, and `destroy` methods:

```ts
export function coloredBoardLayer(): CustomLayerDefinition<LevelState, Direction> {
  return {
    create(ctx: VisualContext<LevelState>): Layer<LevelState, Direction> {
      const root = new Container();
      const board = new Graphics();
      root.addChild(board);

      const draw = (state: LevelState) => {
        board.clear();
        for (let y = 0; y < state.map.length; y++) {
          const row = state.map[y];
          for (let x = 0; x < row.length; x++) {
            if (!row[x]) continue;
            const rect = cellRect(ctx.projection, x, y);
            const inset = Math.min(rect.width, rect.height) * 0.04;
            const radius = Math.min(rect.width, rect.height) * 0.08;
            board
              .roundRect(
                rect.x + inset,
                rect.y + inset,
                rect.width - inset * 2,
                rect.height - inset * 2,
                radius,
              )
              .fill(state.colors[y]?.[x] ?? DEFAULT_FLOOR_COLOR);
          }
        }
      };

      return {
        root,
        layout() {
          draw(ctx.state);
        },
      };
    },
  };
}
```

Let’s unpack the drawing code:

- `create` builds the persistent objects: the root container and the `Graphics` child. It does not draw pixels; it returns the layer handle.
- `draw` walks the state’s map and skips walls. For each walkable cell it asks the current projection for the cell’s pixel rectangle, using `cellRect(ctx.projection, x, y)`.
- The rectangle is inset slightly and given a small corner radius, producing separate colored tiles with a narrow gap instead of a continuous floor and grid.
- The fill color comes from `state.colors[y][x]`, with the default floor color as a fallback.
- `layout()` draws with `ctx.state`. The runtime calls it once on mount, after creating the layer, and again whenever the projection changes. On mount this produces the first paint; on a resize it redraws every cell rectangle at the new cell size.

The room’s `map` and `colors` stay fixed while that level’s runtime is mounted. Undo and reset run in place and only move the player or append to the session history, so the board drawing does not change. Portal crossings and restoring a previous level mount a fresh runtime, which creates and lays out a fresh board. For the same reason this layer does not define `update(state)`. A board whose cell layout or colors changed inside one level would use `update(state)` to redraw from each after-state.

The layer receives `ctx` from the runtime. Its `ctx.projection` is live: it always refers to the active projection, and `ctx.state` always refers to the session’s current state.

Later we place this layer in the presentation’s stack between the background and the entity layer. Layers below it paint underneath, and layers above it paint on top.
