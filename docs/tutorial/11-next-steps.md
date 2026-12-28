# Next experiments

## Give boxes a glow tween

Let's give boxes a numeric `glow` field (`1` on a goal, `0` otherwise) and recompute it in `step`. We also teach the default animator to animate it with a `tween` binding. In `createBoxVisual`, we add:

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

When a delta names the box, Rigidity automatically tweens the alpha between the old and new values.

## Change the projection

We can import `fixedProjection`, `translateProjection`, `scaleProjection`, or `reflectProjection` from `rigidity/pixi` and set `presentation.projection`. Our custom visual already redraws in `layout`, so it adapts automatically.

```ts
projection: reflectProjection(fixedProjection({ cellSize: 48 }), "x"),
```

## Split entity layers

We can place a custom layer between two `entityLayer` entries:

```ts
import { boardLayer, entityLayer } from "rigidity/pixi";

layers: [
  boardLayer(),
  entityLayer({ include: (entity) => entity.type === "goal" }),
  myOverlayLayer,
  entityLayer({ include: (entity) => entity.type !== "goal" }),
],
```

Each entity may match at most one entity layer. If two layers match the same entity, Rigidity throws an error when mounting.

## Add an entrance animation

We can use `Presentation.lifecycle`:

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

The `solved` and `leave` callbacks follow the same pattern. Both the game and the workbench reuse our presentation automatically.

## Add a level picker

We can keep several `starterLevelText` strings and call `play(game, parseLevel(text), options)` for the chosen level, or `await handle.destroy()` before mounting another. Each running level keeps its own undo history.

## Further reading

- [Guide: projection and layers](../guide/06-presentation-and-theme.md)
- [Guide: entity visuals and bindings](../guide/07-entity-views.md)
- [Guide: layers and shared context](../guide/08-overlays-and-layers.md)
- [Guide: default animator](../guide/09-animation.md)
- [Guide: custom animation](../guide/10-custom-animation.md)
- [Generated API reference](../reference/index.md)
