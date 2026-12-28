# Next experiments

## Give boxes a glow tween

Add a numeric `glow` field to boxes (`1` on a goal, `0` otherwise) and recompute it in `step`. In `createBoxVisual`:

```ts
tween: {
  glow: {
    target: root,
    property: "alpha",
    map: (value) => 0.75 + 0.25 * value,
  },
},
update(next, nextState) {
  // ...
  root.alpha = 0.75 + 0.25 * (next as BoxEntity).glow;
},
```

Any delta naming the box animates the alpha change automatically.

## Change the projection

Import `fixedProjection`, `translateProjection`, `scaleProjection`, or `reflectProjection` from `rigidity/pixi` and set `presentation.projection`. Visuals with `layout` rebuild their pixel geometry automatically.

```ts
projection: reflectProjection(fixedProjection({ cellSize: 48 }), "x"),
```

## Split entity layers

Add a custom layer between two `entityLayer` entries:

```ts
import { boardLayer, entityLayer } from "rigidity/pixi";

layers: [
  boardLayer(),
  entityLayer({ include: (entity) => entity.type === "goal" }),
  myOverlayLayer,
  entityLayer({ include: (entity) => entity.type !== "goal" }),
],
```

Each entity must match at most one entity layer. A second match throws on mount.

## Add an entrance animation

Use `Presentation.lifecycle`:

```ts
import { gsap } from "gsap";
import { visualContent } from "rigidity/pixi";

lifecycle: {
  enter({ runtime }) {
    const nodes = runtime.session.state.entities.flatMap((entity) => {
      const handle = runtime.entity(entity.id);
      return handle ? [visualContent(handle.visual)] : [];
    });
    gsap.from(nodes, { duration: 0.35, pixi: { scale: 0 }, stagger: 0.05 });
  },
},
```

`solved` and `leave` callbacks follow the same pattern. In workbench runs they reuse the same game presentation automatically.

## Add a level picker

Keep several `starterLevelText` strings. Call `play(game, parseLevel(text), options)` for the chosen level, or `await handle.destroy()` before mounting another. Each session keeps its own unbounded history.

## References

- [Guide: projection and layers](../guide/06-presentation-and-theme.md)
- [Guide: entity visuals and bindings](../guide/07-entity-views.md)
- [Guide: layers and shared context](../guide/08-overlays-and-layers.md)
- [Guide: default animator](../guide/09-animation.md)
- [Guide: custom animation](../guide/10-custom-animation.md)
- [Generated API reference](../reference/index.md)
