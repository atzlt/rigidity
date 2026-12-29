# Next experiments

Our game works, and we have seen how the pieces fit together. Here are a few directions we can explore to make it our own.

## Change the projection

By default, Rigidity fits the grid into the available board area. Maybe we want fixed-size cells, or a mirrored board. The `projection` decides where each logical board cell appears in pixels:

```ts
projection: reflectProjection(fixedProjection({ cellSize: 48 }), "x"),
```

We can import `fixedProjection`, `translateProjection`, `scaleProjection`, and `reflectProjection` from `@atzlt/rigidity/pixi`. Our custom box visual already redraws in `layout`, so it adapts automatically when the projection changes.

## Split entity layers

Normally, one entity layer draws all our entity visuals. Imagine adding a decorative layer that should sit above goals but below the player and boxes. We can split entities into two entity layers and place our custom layer between them:

```ts
layers: [
  boardLayer(),
  entityLayer({ include: (entity) => entity.type === "goal" }),
  myDecorativeLayer,
  entityLayer({ include: (entity) => entity.type !== "goal" }),
],
```

Each entity may belong to at most one entity layer. If two layers both claim the same entity, Rigidity reports a configuration error when mounting instead of silently drawing it twice.

## Add an entrance animation

When a level begins, it would feel nicer if the pieces grew into place. Board-level animations belong in `Presentation.lifecycle` so that both the normal game and the workbench share them:

```ts
import { gsap } from "gsap";
import { visualContent } from "@atzlt/rigidity/pixi";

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

The `solved` and `leave` callbacks work the same way: they receive the running game, can look up entity visuals, and play any board-wide animation we want.

## Add a level picker

We can keep several `starterLevelText` strings and let the page choose one. Calling `play(game, parseLevel(text), options)` starts the selected level; to switch levels, we await `handle.destroy()` on the old game before mounting the next one. Each running level keeps its own undo history, so starting a new level naturally starts a fresh history.

## Further reading

- [Guide: projection and layers](../guide/06-presentation-and-theme.md)
- [Guide: entity visuals and bindings](../guide/07-entity-views.md)
- [Guide: layers and shared context](../guide/08-overlays-and-layers.md)
- [Guide: default animator](../guide/09-animation.md)
- [Guide: custom animation](../guide/10-custom-animation.md)
- [Generated API reference](../reference/index.md)
