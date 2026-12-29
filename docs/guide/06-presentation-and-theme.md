# 6. Presentation, projection, and layers

`Presentation<S, A>` is the visual half of a `Game<S, A>`. It describes how the board is projected onto screen pixels, how entities are drawn, which layers paint the scene, how transitions are animated, which keys are bound to typed actions, and which lifecycle callbacks wrap a scene. Every field is optional, so a small game can rely on the defaults while a custom one replaces only what it needs.

## The presentation object

```ts
interface Presentation<S extends GameState, A> {
  projection?: ProjectionFactory;
  entityVisuals?: Record<string, EntityVisualDefinition<S, A>>;
  layers?: LayerDefinition<S, A>[];
  animator?: AnimatorFactory<S, A>;
  input?: InputBindings<A>;
  lifecycle?: PresentationLifecycle<S, A>;
}
```

Each field has a useful default:

- `projection` maps logical cells to pixel rectangles. The default `fitProjection()` fits and centers the grid in the viewport.
- `entityVisuals` maps an entity `type` to an `EntityVisual` factory or sprite spec. Missing types draw nothing.
- `layers` is the ordered, bottom-to-top scene stack. The default is `[boardLayer(), entityLayer()]`.
- `animator` is the transition animator. The default handles movement, property tweens, spawn, and despawn.
- `input` maps `KeyboardEvent.key` values to typed actions and optional undo/reset/quit keys. There are no implicit key bindings.
- `lifecycle` holds optional visual callbacks: `enter`, `solved`, and `leave`.

There is no global theme, overlay list, z-index band table, or placeholder fallback. Visual choices live in the projection, entity visuals, layers, animator options, and host page styling. Runtime-local scratch resources belong in `VisualContext.shared`.

## Projection: logical cells to screen pixels

Everything visual works in stage pixels. The projection is the single place that translates logical cell coordinates into pixel rectangles:

```ts
interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Projection {
  origin: Offset; // pixel position of cell boundary (0, 0)
  scaleX: number; // cell width in pixels; negative mirrors horizontally
  scaleY: number; // cell height in pixels; negative mirrors vertically
  readonly cellWidth: number; // derived: Math.abs(scaleX)
  readonly cellHeight: number; // derived: Math.abs(scaleY)
}

interface ProjectionLayout {
  viewport: Rect;
  columns: number;
  rows: number;
}

type ProjectionFactory = (layout: ProjectionLayout) => Projection;

function cellRect(projection: Projection, x: number, y: number): Rect;
function cellCenter(projection: Projection, x: number, y: number): Offset;
```

A projection is plain data created with `createProjection(origin, scaleX, scaleY)`: a cell boundary `(x, y)` maps to `origin + (x, y) * (scaleX, scaleY)`. `cellWidth` and `cellHeight` are derived getters (`Math.abs(scaleX)` and `Math.abs(scaleY)`), and `cellRect`/`cellCenter` are derived helpers over the same data. Negative `scaleX` or `scaleY` mirrors horizontally or vertically. The runtime evaluates the projection from the current viewport and grid extent, so it follows both the board size and map dimensions.

Built-ins:

- `fitProjection(options?)` is the default. It computes a uniform cell size that fits the viewport, centers the grid, and optionally accepts `padding` and `maxCellSize`.
- `fixedProjection({ cellSize, x?, y? })` keeps a fixed pixel cell size. It centers the grid unless an explicit cell `(0, 0)` origin is supplied.

Projection combinators transform the data and return new factories:

```ts
projection: reflectProjection(
  translateProjection(scaleProjection(fixedProjection({ cellSize: 48 }), 1.25), { x: 16, y: 8 }),
  "x",
);
```

- `translateProjection(factory, { x, y })` adds to `origin`.
- `scaleProjection(factory, factor, pivot?)` scales `origin` around a pixel pivot and multiplies `scaleX`/`scaleY`; the default pivot is the viewport center.
- `reflectProjection(factory, "x" | "y", pivot?)` mirrors along that axis by negating the corresponding scale and reflecting `origin` across the axis through the pivot (default: viewport center).

A projection maps cell rectangles, not artwork orientation. If a game wants mirrored sprites as well, that is a transform inside a visual or layer.

## Viewport and layout

`GameRuntime` mounts one root container into the host stage. A `viewport` rectangle in stage-local pixels defines where the board lives; it does not have to cover the whole stage. The host can reserve part of a window for a HUD and pass only the board rectangle.

When the scene mounts, and whenever `setViewport(rect)` is called, the runtime:

1. evaluates the projection for the new viewport and current grid extent;
2. calls `layout(projection)` on custom layers and entity visuals;
3. moves each entity host to the projected cell rectangle origin;
4. re-sorts entity hosts using projected rows.

When a transition changes the map's column or row count, the runtime also recomputes the projection and lays out layers and visuals before reconciling hosts. Layers and visuals receive pixel geometry through `layout`; there is no scaled board container and no `cellWidth` baked into views.

`play()` uses the full application screen as the viewport and tracks window or element resizes by default. With `GameRuntime`, the host calls `setViewport(rect)` from its own resize handler. Passing an explicit `viewport` to `play()` also leaves resize tracking to the host.

## The layer stack

`Presentation.layers` is an ordered array painted bottom to top. It removes the need for exported z-index constants and separate overlay concepts. The built-in stack is:

```ts
layers: [
  boardLayer(), // draws walkable floor cells and grid lines
  entityLayer(), // mounts entity visuals
];
```

Custom entries are ordinary `Layer` definitions; a light mask, trace, background, or tooltip is just another layer placed in the array. Layers can also be inserted between multiple entity layers. See [chapter 8](./08-overlays-and-layers.md).

## Input in the presentation

Input bindings are explicit and typed by the game's action type `A`:

```ts
const presentation: Presentation<MyState, MyAction> = {
  input: {
    actions: {
      ArrowUp: "up",
      ArrowDown: "down",
      ArrowLeft: "left",
      ArrowRight: "right",
      e: "interact",
    },
    undo: ["z", "Z"],
    reset: ["r", "R"],
    quit: ["q", "Q"],
  },
};
```

There are no default action bindings. If `actions` omits a key, that key does nothing; if `undo`, `reset`, or `quit` is omitted, that control has no keyboard shortcut. Keys are matched against `KeyboardEvent.key` exactly. Event filtering and runtime gating are covered in [chapter 11](./11-runtime-and-input.md).

## A complete presentation

```ts
const presentation: Presentation<MyState, MyAction> = {
  projection: fixedProjection({ cellSize: 48 }),
  entityVisuals: {
    player: { texture: "player", size: 1, order: 4 },
    box: { texture: "box", size: 0.95, order: 2 },
  },
  layers: [boardLayer({ fill: 0x1c2940, gridColor: 0x8a9bb0, gridAlpha: 0.2 }), entityLayer()],
  animator: createDefaultAnimator<MyState, MyAction>({
    timing: { move: 0.12, spawn: 0.18, remove: 0.12, ease: "power1.out" },
  }),
  input: {
    actions: { ArrowLeft: "left", ArrowRight: "right" },
    undo: ["z", "Z"],
    reset: ["r", "R"],
    quit: ["q", "Q"],
  },
  lifecycle: {
    solved({ runtime }) {
      // visual celebration, then the runtime runs hooks.solved
    },
  },
};
```

Nothing in a presentation mutates state. `GameRuntime` reads it when mounting, passes a live `VisualContext` to visual and layer factories, creates the animator from `presentation.animator` or the default factory, and keeps the projection synchronized with the viewport.

## Common mistakes

- **Zero-sized container in `play()`.** If the host element has no CSS size, resize measurements are zero. Give it explicit dimensions.
- **Forgetting `setViewport`.** `GameRuntime` does not watch the window; call `setViewport(rect)` when the host layout changes. `play()` tracks resizes unless an explicit viewport is supplied.
- **Expecting a missing view to draw something.** Entity types without an entry in `entityVisuals` draw nothing; the framework does not invent placeholder graphics.
- **Putting colors, fonts, or timings in a global theme.** Those belong to the specific layer options, entity visuals, animator options, and host page CSS.
