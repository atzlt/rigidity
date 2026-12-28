# 6. Presentation, theme, and layout

`Presentation<S>` is the single object a game passes to `GameRuntime` or `play()` to describe how its board looks and behaves. This chapter covers the top-level shape, themes and defaults, viewport layout and scaling, stacking bands, and fallback behavior. The next chapters zoom into entity views, overlays, layers, and animation.

## The presentation object

```ts
interface Presentation<S extends GameState = GameState> {
  theme?: ThemeInput;
  views?: Record<string, EntityViewDefinition<S>>;
  overlays?: CellOverlay<S>[];
  layers?: LayerSpec<S>[];
  animator?: AnimatorFactory<S>;
  fallback?: "placeholder" | "none";
  keymap?: KeymapInput;
}
```

Every field is optional:

- `theme` partially overrides the default board theme and animation timing.
- `views` maps entity `type` to a sprite spec or a custom view factory.
- `overlays` are full-cell masks painted above entities and layers.
- `layers` are custom Pixi containers added to the board.
- `animator` replaces the default delta animator; it can also wrap `createDefaultAnimator` to compose handlers.
- `fallback` chooses what happens when an entity type has no view: draw placeholders (`"placeholder"`, the default) or nothing (`"none"`).
- `keymap` partially overrides keyboard bindings (merging actions and replacing undo/reset/quit lists).

The presentation doesn't hold state or rules. It is immutable configuration read by the runtime and the factories it calls. Views, layers, and animators can keep runtime-local mutable resources in their own closures or in `ViewContext.shared`.

## Theme and defaults

`ThemeInput` is a partial theme with partial timing:

```ts
interface Theme {
  cellWidth: number;
  fit: boolean;
  maxScale: number;
  background: ColorSource;
  backgroundAlpha: number;
  floor: ColorSource;
  gridColor: ColorSource;
  gridAlpha: number;
  fontFamily: string;
  textColor: ColorSource;
  timing: ThemeTiming;
}

interface ThemeTiming {
  move: number;
  spawn: number;
  remove: number;
  ease: string;
}
```

`DEFAULT_THEME` provides a readable dark board:

| Key               | Default                   | Purpose                                                    |
| ----------------- | ------------------------- | ---------------------------------------------------------- |
| `cellWidth`       | `40`                      | Base cell size in board-local pixels at scale 1.           |
| `fit`             | `true`                    | Scale the board to fit the viewport, capped at `maxScale`. |
| `maxScale`        | `2`                       | Maximum scale factor in fit mode.                          |
| `background`      | `0x0b1220`                | Background fill behind the board/viewport.                 |
| `backgroundAlpha` | `1`                       | Background opacity; `0` disables it.                       |
| `floor`           | `0x1c2940`                | Fill for walkable floor cells.                             |
| `gridColor`       | `0x8a9bb0`                | Grid line color.                                           |
| `gridAlpha`       | `0.2`                     | Grid line opacity; `0` disables grid lines.                |
| `fontFamily`      | `"system-ui, sans-serif"` | Font for placeholder tiles.                                |
| `textColor`       | `0xf0eada`                | Text color for placeholder tiles.                          |
| `timing.move`     | `0.1`                     | Default position/property tween duration.                  |
| `timing.spawn`    | `0.18`                    | Fade-in duration for spawned views.                        |
| `timing.remove`   | `0.12`                    | Fade-out duration for removed views.                       |
| `timing.ease`     | `"power1.out"`            | Default GSAP ease.                                         |

`resolveTheme(input?)` merges both levels of partial data over `DEFAULT_THEME`. The runtime resolves the theme once on construction and passes the resolved object to views/layers through `ViewContext.theme` and to animators through `AnimatorContext.theme`.

Some theme fields are visual-only defaults for the development placeholder; `fontFamily` and `textColor` do not affect custom views unless you use them yourself. `cellWidth`, `background*`, `floor`, `grid*`, `fit`, and `maxScale` are consumed by the runtime's board drawing and layout.

## Board layout and viewports

`GameRuntime` mounts a root container with:

- a background `Graphics` rectangle, positioned inside the requested viewport;
- a `board` container containing the floor, grid, y-sorted entity layer, custom layers, and overlays.

The board is drawn at cell coordinates relative to its own top-left: a cell `(x, y)` occupies `(x * cellWidth, y * cellWidth)` to `((x + 1) * cellWidth, (y + 1) * cellWidth)`. `ViewContext.cellToWorld(x, y)` returns the top-left of a cell in board-local pixels and `cellCenter(x, y)` its center.

The runtime places the board inside a **viewport rectangle** in stage-local pixels: `{ x, y, width, height }`. This is not necessarily the full stage. A host can reserve the left or center of a window for the board and put a HUD panel beside it.

Layout in `applyLayout` works like this:

```text
background rect covers viewport (x, y, width, height) with backgroundAlpha
boardWidth  = gridWidth(map) * cellWidth
boardHeight = gridHeight(map) * cellWidth
if fit and board and viewport have positive size:
    scale = min(viewport.width / boardWidth, viewport.height / boardHeight, maxScale)
    if scale is not finite or <= 0: scale = 1
else:
    scale = 1
board.scale = scale
board.position = (
  viewport.x + (viewport.width  - boardWidth  * scale) / 2,
  viewport.y + (viewport.height - boardHeight * scale) / 2
)
```

In words: the board is centered in the viewport and either kept at cell-size pixels (`fit: false`) or scaled uniformly to fit, but never above `maxScale`. With `fit: true`, an empty/invalid viewport falls back to scale 1; with a zero-size viewport the background isn't drawn and the board just gets centered by the formula (no division problem because the guard uses only positive sizes).

`setViewport(rect)` stores a copy of the rectangle and re-applies layout immediately if the scene is mounted. `currentViewport` returns the current rectangle. The map geometry itself is drawn once during mount; layout changes scale and position the whole board, they do not rebuild the map.

`play()` defaults the viewport to the full application screen and keeps it in sync with window resizes or an element `resizeTo` target unless you pass an explicit `viewport`. `GameRuntime` expects the host to call `setViewport()` whenever its reserved area changes. See [chapter 11](./11-runtime-and-input.md) for hosting details.

### When `fit` is not what you want

- Use `fit: false` plus an explicit `cellWidth` for a fixed-size board where cell size must remain exact (pixel art, crisp tiles, deterministic screen layout).
- Use `fit: true` for prototypes and responsive layouts.
- `maxScale` prevents huge cells on high-resolution displays where you want the board to remain physically small.
- Layout scaling is uniform; non-uniform stretching isn't supported by the theme. If you need letterboxing, choose the viewport rectangle accordingly.

## Stacking bands and y-sorting

The board is a Pixi `Container` with `sortableChildren = true`; the entity layer is also sortable. Rigidity exports bands so custom layers and overlays can be placed predictably:

| Constant            | Value    | It sits at                              |
| ------------------- | -------- | --------------------------------------- |
| `FLOOR_Z`           | `-20000` | Floor graphics.                         |
| `GRID_Z`            | `-19000` | Grid graphics.                          |
| `BACKDROP_Z`        | `-18000` | Recommended below-entity custom layers. |
| `ENTITY_LAYER_Z`    | `0`      | Entity layer.                           |
| `LAYER_Z_DEFAULT`   | `1000`   | Default custom layer z-index.           |
| `OVERLAY_Z_DEFAULT` | `2000`   | Default overlay z-index.                |
| `FOREGROUND_Z`      | `10000`  | Recommended above-overlay tools.        |

Inside the entity layer every managed view's `zIndex` is computed as:

```text
pos.y * ENTITY_Z_PER_ROW + view.zBias(entity, state)
```

`ENTITY_Z_PER_ROW` is `1000`. This is y-sorting: lower rows draw above higher rows, giving a 2.5D overlap where entities farther down the board appear in front. `zBias` breaks ties within the same row. A goal at bias 1, a box at 2, and a player at 4 means a player standing on a goal or box draws over it while still moving behind entities in lower rows.

Factory views can return a `zBias(entity, state)` function (dynamic if needed). Sprite specs accept `zBias` as a literal or a function. Views with `managed: false` are not placed or z-sorted by the runtime; they own their position and z-index.

## Fallback tiles

If an entity's type is missing from `views`, the runtime creates either:

- a debug placeholder view, when `fallback` is `"placeholder"` (the default): a rounded, tinted square with the uppercase first letter of the entity type, using `fontFamily` and `textColor`; or
- an empty `Container`, when `fallback` is `"none"`.

Placeholders exist so a rules-only prototype is visible immediately. They are not meant as an art system; real games define views for their entity types or set `fallback: "none"` to hide unknown types. If you omit `presentation` entirely, the runtime uses defaults with the placeholder fallback and the default board theme.

## Keymap in presentation

`Presentation.keymap` accepts a partial `KeymapInput`:

```ts
const presentation: Presentation<MyState> = {
  keymap: {
    actions: { k: "up" },
    undo: ["u"],
    reset: ["b"],
    quit: ["Escape"],
  },
};
```

`actions` entries merge over defaults (arrows/WASD to `up`/`down`/`left`/`right`), while `undo`, `reset`, and `quit` replace their key lists. Input policy and event handling are covered in [chapter 11](./11-runtime-and-input.md).

## Putting the fields together

A fuller presentation might look like this:

```ts
const presentation: Presentation<MyState> = {
  theme: {
    cellWidth: 48,
    fit: true,
    maxScale: 2.5,
    background: 0x031121,
    gridColor: 0x8a9bb0,
    gridAlpha: 0.15,
    timing: { move: 0.12, ease: "power1.out" },
  },
  views,
  overlays: [
    {
      color: 0x000000,
      alpha: 0.5,
      mask: (state) => state.darkness,
    },
  ],
  layers: [
    {
      zIndex: FOREGROUND_Z,
      create(ctx) {
        /* trace or tooltip layer */
      },
    },
  ],
  animator: createMyAnimator,
  fallback: "none",
  keymap: { actions: { e: "interact" } },
};
```

Nothing here mutates state. `GameRuntime` reads the presentation on construction/mount, passes `ViewContext` to factories, creates the animator from `presentation.animator` or `createDefaultAnimator`, and keeps the resolved theme for the lifetime of the runtime.

## Common mistakes

- **Zero-sized container in `play()`.** If `#app` has no CSS size, `resizeTo` measures zero and the canvas has nowhere to draw. Give the container explicit dimensions. With `GameRuntime` into a host stage, make sure the viewport rectangle has positive width and height.
- **Forgetting `setViewport` on resize.** `GameRuntime` does not watch the window; call `setViewport(rect)` from your resize handler. `play()` tracks resizes unless you supplied an explicit viewport.
- **Expecting the floor/grid to update mid-level.** The map is read when the scene mounts. Changing `state.map` mid-level will not rebuild the board.
- **Using `fallback: "placeholder"` in production.** It's fine during development, but real games should define views and probably set `"none"` so missing art is visible as a gap rather than a debug tile.
- **Sorting entity containers yourself while `managed` is true.** The runtime overwrites `position` and `zIndex` on update; use `zBias`, `visual`, or `managed: false`.

Next, [chapter 7](./07-entity-views.md) goes deep into the view definitions and the `EntityView` contract.
