# 7. Where to take it further

We have toured the whole example. Here are a few natural experiments that build directly on its structure.

## Add more rooms

A new room is one more pattern in `LEVEL_TEXTS` in `level.ts`. The parser gives each new room its own `LevelState`, and portal targets are computed with `(levelIndex + 1) % LEVEL_TEXTS.length`, so the rooms continue in a cycle. `createLevelState` already works for any index between 0 and `LEVELS.length - 1`, and `AdvancedGame` can mount it without changes.

## Make portals lead to a chosen room

Portal entities already carry `toLevel`, and the rules copy it into the portal delta. To let one room have portals leading to different places, give each portal in the level text an explicit target instead of always using `(levelIndex + 1) % LEVEL_TEXTS.length`. The host transition hook reads `portal.toLevel` from the delta, so choosing the destination stays a parser-and-rules change.

## Add a portal animation

The rules return a `portal` delta alongside the player’s `transition` delta. Inside the animator factory in `animator.ts`, we can register a `portal` motion next to the `transition` motion:

```ts
animator.register("portal", (delta, api) => {
  if (typeof delta.id !== "number") return;
  const handle = api.entity(delta.id);
  if (!handle) return;
  api.timeline.to(
    visualContent(handle.visual),
    { pixi: { scale: 1.4 }, duration: api.timing.move, yoyo: true, repeat: 1 },
    "<",
  );
});
```

The motion shares the transition timeline with the slide and finishes before `hooks.transition` tells the host to switch levels. A motion can also tween a layer handle stored through `ctx.shared`, just as the player’s `transition` motion tweens the backdrop.

## Give pieces their own drawings

The player and portal use sprite specs. Use an [`EntityVisualFactory`](/reference/pixi/visual/EntityVisualFactory) when they need a custom Pixi display tree; its returned [`EntityVisual`](/reference/pixi/visual/EntityVisual) owns those objects and can redraw projection-sized geometry in `layout(projection)`. See the [entity visual guide](../guide/07-entity-views.md) for the factory and returned visual. If an animation scales the root, set its pivot and position so it scales around the intended point.

## Explore the guide

- [Presentation, projection, and layers](../guide/06-presentation-and-theme.md)
- [Entity visuals and bindings](../guide/07-entity-views.md)
- [Layers and shared context](../guide/08-overlays-and-layers.md)
- [Custom animation and motions](../guide/10-custom-animation.md)
- [Runtime and input](../guide/11-runtime-and-input.md)
- [Lifecycle hooks and presentation callbacks](../guide/12-hooks.md)
- [Generated API reference](../reference/index.md)

For the step-by-step build of the smaller game, return to the [first tutorial](../tutorial/index.md).
