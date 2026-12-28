# 8. Overlays, layers, and shared context

Some visuals don't belong to a single entity: darkness masks, reachable-cell hints, traces, tooltips, background patterns, or board-attached instruments. Rigidity provides two board-wide extension points — **overlays** and **layers** — and a per-runtime **shared context** to let them coordinate with views and animators.

## Overlays

An overlay paints full cells above entities and layers:

```ts
interface CellOverlay<S> {
  mask?: (state: S) => boolean[][]; // rows of columns; true = cover
  cells?: (state: S) => Iterable<Point>; // explicit cells to cover
  color: ColorSource;
  alpha?: number;
  zIndex?: number;
}
```

Example: a darkness mask driven by state:

```ts
const overlays: CellOverlay<MyState>[] = [
  {
    color: 0x000000,
    alpha: 0.5,
    mask: (state) => state.darkness,
    zIndex: OVERLAY_Z_DEFAULT,
  },
];
```

Overlays are created once during mount with `createCellOverlay(spec, theme)`. On creation and on every update it draws a rectangle for each covered cell into one Pixi `Graphics`:

- If `mask` is provided, it iterates rows/columns and covers cells where the boolean is `true`.
- If `cells` is provided, it covers each yielded `Point`.
- Both may be supplied; cells from both are included.
- Non-finite coordinates are ignored.
- Fill uses `spec.color` and `spec.alpha ?? 1` when at least one cell was drawn.
- The graphics container is added to the board with `spec.zIndex ?? OVERLAY_Z_DEFAULT` (default 2000, above default layers and entities; see [chapter 6](./06-presentation-and-theme.md#stacking-bands-and-y-sorting)).

Update timing is the same as layers:

- On mount, `update(initialState, undefined)` is called once after creating the overlay.
- During reconcile before animation, `update(afterState, transition)` is called.
- During finalize, `update(afterState, undefined)` is called again.

`CellOverlayHandle` also exposes `container`, `update(state, transition?)`, and `destroy()`. Overlay `destroy` removes and destroys the Graphics. If a game needs partial redraws, animated overlays, or per-cell custom graphics instead of one homogeneous fill, a layer is usually more flexible.

Overlays are simple and cheap to declare; use them for masks that cover whole cells uniformly (light/darkness, hazard areas, selection highlights, tinted zones). `maskToPoints` can help convert boolean grids read from state into points if you use the `cells` form.

## Layers

A layer is a custom Pixi `Container` attached to the board with a z-index. `LayerSpec<S>`:

```ts
interface LayerSpec<S> {
  zIndex?: number; // defaults to LAYER_Z_DEFAULT (1000)
  create(ctx: ViewContext<S>): LayerInstance<S>;
}

interface LayerInstance<S> {
  container: Container;
  update?(state: S, transition?: Transition<S>): void;
  destroy?(): void;
}
```

A layer can draw anything the game needs using Pixi:

- background/backdrop decorations below entities (`zIndex: BACKDROP_Z`);
- traces, paths, and area indicators between entities and overlays (default or custom band);
- tooltips, cursors, labels, debug panels and other foreground elements (`FOREGROUND_Z`).

### Update contract

The runtime calls `create(ctx)` once during scene build, after the board's floor/grid/entity layer exist and before entities are added? The exact order in `buildScene` is: view context and board drawing, custom layers (`create`, add to board, initial `update(state, undefined)`), overlays (`create`, add, initial update), animator creation, then initial entity views. The layer's container is added to the board and assigned `spec.zIndex ?? LAYER_Z_DEFAULT`.

After that:

- **Reconcile (before animation):** `update(afterState, transition)`.
- **Finalize (after animation, after views snap):** `update(afterState, undefined)`.

This split is important. During reconcile a layer can inspect the transition (`kind`, `deltas`, `before`, `after`) to draw transition-sensitive content, knowing the board is about to animate toward the after-state. At finalize, it receives only the stable after-state and should draw its resting appearance. For most layers, deriving purely from `state` in both calls is enough; the distinct `transition` argument is available when needed.

On teardown, `destroy?.()` is called before the runtime removes and destroys the layer container with its children. If the layer created child display objects itself, destroying the container handles them; use `destroy` for external resources, event listeners, or cleanup of things stored outside the container.

Layers are not entities: they are not matched against state, not y-sorted per entity, and stay alive for the runtime's lifetime. If you need multiple layers, add multiple specs; order among same zIndex follows creation/addition order and Pixi sorting details, so give distinct zIndex values when ordering matters.

### Example: a reachable-cell layer

```ts
import { Container, Graphics, Point } from "pixi.js";
import { bfs, isWalkable } from "rigidity/core";
import { BACKDROP_Z, type LayerInstance, type LayerSpec } from "rigidity/pixi";

const reachableLayer: LayerSpec<MyState> = {
  zIndex: BACKDROP_Z,
  create(ctx): LayerInstance<MyState> {
    const container = new Container();
    const dots = new Graphics();
    container.addChild(dots);

    return {
      container,
      update(state) {
        const start = state.entities.find((e) => e.id === state.playerId)?.pos;
        dots.clear();
        if (!start) return;

        const reachable = bfs({
          starts: [start],
          neighbours: (p) => [
            new Point(p.x + 1, p.y),
            new Point(p.x - 1, p.y),
            new Point(p.x, p.y + 1),
            new Point(p.x, p.y - 1),
          ],
          keyOf: (p) => `${p.x},${p.y}`,
          filter: (p) => isWalkable(state.map, p),
        });

        let drew = false;
        for (const point of reachable.found.values()) {
          if (point.x === start.x && point.y === start.y) continue;
          dots.circle((point.x + 0.5) * ctx.cellSize, (point.y + 0.5) * ctx.cellSize, 2);
          drew = true;
        }
        if (drew) dots.fill({ color: 0x6fc3ff, alpha: 0.5 });
      },
      destroy() {
        // Graphics is owned by container and destroyed with it.
      },
    };
  },
};
```

A note on drawing: Pixi v8 Graphics accumulates path instructions until fill/stroke; the example checks whether anything was added before filling to avoid an empty fill call. For real code, keep drawing logic in a helper and redraw only when state changes if the layer is large.

## The `ViewContext` and shared resources

Factories for entity views, layers, and custom animators all receive a `ViewContext<S>` (or an `AnimatorContext` that exposes it as `context`). It contains:

| Member                    | Description                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------- |
| `theme`                   | Resolved theme (`cellWidth`, colors, timing, fonts).                                  |
| `shared`                  | A per-runtime `Map<unknown, unknown>` shared between views, layers, and the animator. |
| `cellSize`                | Cell size in board-local pixels; equal to `theme.cellWidth`.                          |
| `gridWidth`, `gridHeight` | Board dimensions in cells.                                                            |
| `board`                   | The board `Container` layers are added to.                                            |
| `state`                   | Current session state (getter).                                                       |
| `cellToWorld(x, y)`       | Top-left of a cell in board-local pixels.                                             |
| `cellCenter(x, y)`        | Center of a cell in board-local pixels.                                               |
| `texture(ref)`            | Resolves an asset alias, URL, or `Texture` instance to a Pixi texture.                |

`ViewContext` is a convenient access point for theme/layout information so layers and factories don't have to duplicate grid math or texture resolution.

### Using `shared`

`shared` is runtime-local scratch space. A common use is letting views and layers coordinate without game state:

- A shadow/character view registers a tooltip handle from a foreground layer in `shared`; pointer events on the sprite call show/hide on the handle.
- A foreground layer exposes a `sync()` function; a view calls it after moving.
- A custom animator shares a temporary object or controller with a layer while a transition is playing.

Use a unique key (a `Symbol` or a namespaced string) and clean up on destroy if the value's lifetime is tied to a view/layer:

```ts
// Foreground tooltip layer
const TOOLTIP_KEY = Symbol("tooltip");
ctx.shared.set(TOOLTIP_KEY, { show, hide, sync });

// Entity view
const tooltip = ctx.shared.get(TOOLTIP_KEY) as TooltipHandle | undefined;
sprite.on("pointerover", () => tooltip?.show());
// on destroy: remove listeners; layer's destroy clears the key
```

`shared` is recreated per runtime; never use it for cross-runtime caching or state that must survive level transitions/remounts. It is also not a backdoor for rules: views/layers/animators should still read canonical state from `state` (or `transition.after`) and derive their appearance from it; `shared` holds runtime-local UI/controllers, not authoritative game data.

### Layer and overlay ordering

Both layers and overlays are added directly to `board`, which has `sortableChildren = true`; their zIndex determines draw order relative to floor/grid/entity layers:

```text
FLOOR_Z       -20000   floor graphics
GRID_Z        -19000   grid graphics
BACKDROP_Z    -18000   below-entity custom layers
ENTITY_LAYER_Z 0       entities (y-sorted)
LAYER_Z_DEFAULT 1000   default custom layers
OVERLAY_Z_DEFAULT 2000 overlays
FOREGROUND_Z  10000    foreground custom layers
```

Entity containers are inside `entityLayer`, not directly in `board`, so a custom layer at zIndex 0 does not interleave per-entity with the entity layer; use `BACKDROP_Z` and `FOREGROUND_Z` (or custom values between) to place things below/above all entities. If you need an effect strictly between two entities, draw it as part of a view or custom layer with explicit board interaction rather than relying on zIndex against the entity layer.

## Patterns

### Stateful tools in layers

A board-attached tooltip or trace layer often needs a small API beyond `update`:

```ts
const traceLayer: LayerSpec<MyState> = {
  zIndex: FOREGROUND_Z,
  create(ctx) {
    const container = new Container();
    const pool: Graphics[] = [];
    // ...
    const controls = ctx.shared.get(CONTROLS_KEY) as Controls;
    controls.trace = {
      draw(start, steps) {
        /* ... */
      },
    };
    return {
      container,
      update(state) {
        controls.trace?.draw(state.traceStart, state.trace);
      },
      destroy() {
        controls.trace = undefined;
      },
    };
  },
};
```

The layer owns the pooled Graphics and redraws when state changes; entity views can call the registered handle for interactive updates.

### Transition-dependent layers

A layer can show a temporary highlight or hide something during animation:

```ts
update(state, transition) {
  if (transition?.kind === "step" && transition.deltas.some((d) => d.type === "push")) {
    // draw an indicator while the push animates
  } else {
    // draw resting state
  }
}
```

Remember that overlays/layers are updated before `animator.play` and then again at finalize; if you need changes synced to part of a GSAP timeline, a custom animator can tween their containers too, but layer update calls give you the before/after states rather than per-frame callbacks.

### Debug overlays

A simple debug layer/overlay can visualize entity occupancy, walkable cells, or AI fields. Keep debug UI behind a host flag and pass a presentation variation with the layer included; the rules and runtime don't need to know about it.

## Common pitfalls

- **Mutating state from a layer.** Layers read state and draw; they never change `session.state`. If an interaction should change the game, call the host/runtime API (for example dispatch an action) and let a transition flow back.
- **Assuming overlay updates receive `transition` in finalize.** It is `undefined` at finalize and on mount; always support the stable-state path.
- **Rebuilding huge graphics every frame.** There is no per-frame update loop in Rigidity. Layers update only on mount and transition boundaries; if you need frame animation, use GSAP/custom animator on containers or add a host ticker that reads their own disposable state—not game state mutation.
- **Storing long-lived data in `ViewContext.shared`.** It lives per runtime; use host/game state or module-level host caches for cross-runtime resources, with proper lifecycle.
- **Forgetting `destroy` cleanup.** Layer/overlay containers are auto-destroyed, but listeners, intervals, or entries in `shared` need explicit cleanup.
- **Using `"position"` absolute coordinates without cell math.** Use `ctx.cellToWorld`/`cellCenter` or explicit `(x * cellSize, y * cellSize)` so the layer scales and positions with the board.
- **Pointer events on layers/overlays.** Set `eventMode = "static"` and hit areas on interactive display objects; otherwise Pixi will not route pointer events to them. For overlays that should never intercept input, leave eventMode default (`"passive"`/`"auto"` depending on children) and avoid interactive children.

## Summary

- Overlays draw uniform cell masks above entities/layers using `mask` or `cells`, with color/alpha/zIndex.
- Layers are custom Pixi containers attached to the board with create/update/destroy lifecycle; updates happen on mount, reconcile, and finalize.
- `ViewContext` gives theme/layout/texture access and a per-runtime `shared` map for coordination.
- Use overlays for cell masks, layers for tools/decoration/foreground UI, and views for entity-bound visuals.

Next, [chapter 9](./09-animation.md) goes deep into the default delta animator and how it turns deltas and view bindings into a GSAP timeline.
