---
layout: home
hero:
  name: Rigidity
  text: Grid-based, turn-based puzzle games
  tagline: Write typed rules and a level format; get a screen-space Pixi presentation, projection, layers, animation, undo/reset, explicit input, and a level workbench.
  actions:
    - theme: brand
      text: Start the tutorial
      link: /tutorial/
    - theme: alt
      text: Tour the advanced example
      link: /advanced-tour/
    - theme: alt
      text: Read the guide
      link: /guide/
    - theme: alt
      text: API reference
      link: /reference/
features:
  - title: Rules are plain functions
    details: Typed actions and cloneable state; step returns ordered deltas or null. Core has no rendering or DOM dependency.
  - title: Presentation is composed in pixels
    details: Projection maps logical cells to screen pixels. Entity visuals, ordered layers, an extensible default animator, and explicit input are all replaceable and have sensible defaults.
  - title: Built for iteration
    details: Headless sessions make rule tests easy, while the optional CodeMirror workbench edits text, runs the complete game, and leaves styling to the host.
---

Rigidity is a small TypeScript framework for grid-based, turn-based puzzle games. It provides the reusable pieces of level-based puzzle games while leaving rules, art, page styling, and host UI in your hands.

The framework is split into three entry points:

| Entry point       | What it contains                                                                 |
| ----------------- | -------------------------------------------------------------------------------- |
| `rigidity/core`   | State, entities, core helpers, typed rules, deltas, and sessions.                |
| `rigidity/pixi`   | Projection, entity visuals, layers, animator, runtime, explicit input, `play()`. |
| `rigidity/editor` | An optional CodeMirror workbench for editing and running level text.             |

Read the [tutorial](./tutorial/index.md) for a complete small game built from scratch, the [advanced tour](./advanced-tour/index.md) for a concise look at custom layers and multi-level sessions in the second example, the [guide](./guide/index.md) for the main features and design model, or browse the generated [API reference](./reference/index.md).
