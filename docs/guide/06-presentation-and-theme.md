# 6. Presentation, projection, and layers

`Presentation<S, A>` configures how a game is drawn and controlled. It selects a projection, entity visuals, layers, animation, key bindings, and visual lifecycle callbacks. The runtime creates these parts when it mounts and owns them until teardown. Presentation code does not change session state.

## The presentation object

```ts
interface Presentation<S extends GameState, A> {
  projection?: ProjectionFactory;
  entityVisuals?: EntityVisuals<S, A>;
  layers?: LayerDefinition<S, A>[];
  animator?: AnimatorFactory<S, A>;
  input?: InputBindings<A>;
  lifecycle?: PresentationLifecycle<S, A>;
}
```

`entityVisuals` has one entry per entity `type`. Use a union of entity interfaces with literal `type` fields when a visual needs type-specific data; TypeScript then checks each visual against its matching entity kind.

Every field is optional and has a default:

- `projection` is a factory that builds the logical-to-pixel projection for a viewport and grid extent. The default `fitProjection()` fits and centers the grid in the viewport.
- `entityVisuals` maps each literal entity `type` to its sprite spec or factory. Declare `state.entities` as a discriminated union so each definition is checked against the matching entity subtype. Missing types draw nothing; there is no placeholder fallback.
- `layers` is the ordered, bottom-to-top stack of layer definitions, each of which creates one layer's root container. The default is `[boardLayer(), entityLayer()]`; `layers: []` paints no layers.
- `animator` is an animator factory invoked once per runtime mount. The default handles movement, property tweens, spawn, and despawn.
- `input` maps `KeyboardEvent.key` values to typed actions and optional undo, reset, and quit keys. There are no implicit key bindings.
- `lifecycle` holds optional visual callbacks — `enter`, `solved`, and `leave` — shared by every host.

There is no global theme, overlay list, z-index band table, or placeholder art. Colors, fonts, and board style belong to layer options or custom layers; sprite geometry belongs to visual definitions; animation timing belongs to the animator factory; canvas background and page CSS belong to the host. Per-runtime scratch handles belong in `VisualContext.shared`.

## Projection: cells to pixels

Visual positions and sizes use pixels relative to the Pixi stage. A projection converts a cell's grid coordinates into a screen position and rectangle. Viewports use Pixi's `RectangleLike` shape (`x`, `y`, `width`, `height`); points use its `PointData` shape (`x`, `y`):

```ts
import type { PointData, RectangleLike } from "pixi.js";

interface ProjectionLayout {
  viewport: RectangleLike; // board area in stage-local pixels
  columns: number; // grid columns
  rows: number; // grid rows
}
```

A `ProjectionFactory` calculates a `Projection` from the current viewport and map dimensions. A viewport is the stage-pixel rectangle available to the board. Use `fitProjection()` to fit and center the grid, or `fixedProjection({ cellSize })` to choose a fixed cell size and center the grid. Assign the factory to `Presentation.projection`; the runtime calls it at mount and when the viewport or map dimensions change:

```ts
const presentation: Presentation<MyState, MyAction> = {
  projection: fitProjection({ padding: 12 }),
};
```

Write a custom factory only when the built-in sizing and placement rules do not match your layout. For example, this one uses 32-pixel cells and leaves a 24-pixel margin from the viewport's top-left:

```ts
import { createProjection, type ProjectionFactory } from "@atzlt/rigidity/pixi";

const paddedBoard: ProjectionFactory = ({ viewport }) => {
  return createProjection({ x: viewport.x + 24, y: viewport.y + 24 }, 32, 32);
};

const presentation: Presentation<MyState, MyAction> = {
  projection: paddedBoard, // The runtime evaluates it; do not call it yourself.
};
```

Here, the runtime passes the viewport object to `paddedBoard`. The factory adds the margin to that viewport's origin and returns a projection with 32-pixel cells. The `columns` and `rows` are not needed for this particular rule; a factory that centers a fixed-size board would use them to calculate `origin`. The runtime reevaluates the function when the viewport or map dimensions change.

The returned `Projection` is plain data. `origin` gives the pixel position of grid boundary `(0, 0)`; `scaleX` and `scaleY` give the pixel advance per cell. Negative scales reverse an axis. `cellRect` normalizes the resulting bounds, but a projection does not transform a Pixi container or mirror artwork; apply a display-object transform separately if the art itself should flip.

```ts
interface Projection {
  origin: PointData; // pixel position of cell boundary (0, 0)
  scaleX: number; // cell advance in pixels; negative mirrors horizontally
  scaleY: number; // cell advance in pixels; negative mirrors vertically
  readonly cellWidth: number; // derived: Math.abs(scaleX)
  readonly cellHeight: number; // derived: Math.abs(scaleY)
}

type ProjectionFactory = (layout: ProjectionLayout) => Projection;

function cellRect(projection: Projection, x: number, y: number): RectangleLike;
function cellCenter(projection: Projection, x: number, y: number): PointData;
```

`createProjection(origin, scaleX, scaleY)` builds projection data and derives `cellWidth` and `cellHeight` from the absolute scales. For a cell at `(x, y)`, `cellRect` returns the rectangle between its two projected x and y boundaries, with positive width and height—even when an axis has a negative scale. Use `cellCenter` when a drawing needs the projected center point instead.

The built-in factories are usually all a game needs:

- `fitProjection(options?)` computes one uniform cell size that fits the viewport, centers the grid, and accepts optional `padding` and `maxCellSize`.
- `fixedProjection({ cellSize, x?, y? })` uses a fixed pixel cell size. It centers the grid unless an explicit cell `(0, 0)` origin is supplied. It throws `RangeError` when `cellSize` is not a positive finite number.

Projection combinators wrap another factory and return a new one:

```ts
projection: reflectProjection(
  translateProjection(scaleProjection(fixedProjection({ cellSize: 48 }), 1.25), { x: 16, y: 8 }),
  "x",
);
```

- `translateProjection(factory, { x, y })` adds to the base `origin`.
- `scaleProjection(factory, factor, pivot?)` multiplies `scaleX` and `scaleY`, scaling `origin` around a pixel pivot that defaults to the viewport center. It throws unless `factor` is positive and finite.
- `reflectProjection(factory, "x" | "y", pivot?)` mirrors along that axis by negating the corresponding scale and reflecting `origin` across the axis through the pivot (default: viewport center).

Visuals and layers must derive every cell rectangle from the active projection through helpers such as `cellRect`; they must not bake cell pixels into their own state.

## Viewport and layout

`GameRuntime` mounts one scene root into the host stage. Its `viewport` is the stage-pixel rectangle reserved for the board; it can be smaller than the stage when the host needs room for a HUD.

The runtime owns layout timing. When the scene mounts, when the host calls `setViewport(rect)`, and when a transition changes the map's column or row count, the runtime automatically:

1. evaluates the projection factory for the current viewport and grid extent;
2. calls `layout(projection)` on custom layers and entity visuals;
3. moves each entity host to the projected cell rectangle origin;
4. re-sorts entity hosts using projected rows.

Neither layers nor visuals should call `layout` themselves on resize, and there is no scaled board container or baked `cellWidth` in views. Layers and visuals only implement `layout` to rebuild their pixel geometry when the runtime invokes it.

`play()` uses the full application screen as the viewport and tracks window or element resizes by default. With `GameRuntime`, the host calls `setViewport(rect)` from its own resize handler. Passing an explicit `viewport` to `play()` also leaves resize tracking to the host.

## The layer stack

`Presentation.layers` is an ordered array painted bottom to top. The first root is drawn behind later roots; array order replaces exported z-index constants and separate overlay concepts. The default stack is:

```ts
layers: [
  boardLayer(), // draws walkable floor cells and grid lines
  entityLayer(), // mounts entity visuals
];
```

Both are ordinary layer definitions. Custom entries — a light mask, trace, background pattern, or tooltip — are layers placed at the stack position where they belong, including between multiple entity layers.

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

No keys are bound unless listed. If `actions` omits a key, that key does nothing; if `undo`, `reset`, or `quit` is omitted, that control has no keyboard shortcut. Keys are matched against `KeyboardEvent.key` exactly. The runtime, not the presentation, applies event filtering and action gating.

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

The runtime reads this object when mounting, passes a live `VisualContext` to visual and layer factories, creates the animator from `presentation.animator` or the default factory, and keeps the projection synchronized with the viewport.

## Things to watch for

- **Zero-sized container in `play()`.** If the host element has no CSS size, resize measurements are zero. Give it explicit dimensions.
- **Forgetting `setViewport`.** `GameRuntime` does not watch the window; call `setViewport(rect)` when the host layout changes. `play()` tracks resizes unless an explicit viewport is supplied.
- **Expecting a missing visual to draw something.** Entity types without an entry in `entityVisuals` draw nothing; the framework does not invent placeholder graphics.
- **Putting colors, fonts, or timings in a global theme.** Those belong to the specific layer options, entity visuals, animator options, and host page CSS.
