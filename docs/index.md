---
layout: home
hero:
  name: Rigidity
  text: Build turn-based grid puzzles
  tagline: Define game rules and state; add Pixi visuals, animation, input, and an optional in-browser level editor.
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
  - title: Modularity
    details: Rigidity is split into a small headless core, a Pixi presentation layer, and an optional editor. A game takes only the parts it needs, and could easily swap out any module it wants to replace.
  - title: Out-of-the-box experience
    details: Start with rules and sprites. Rigidity supplies sessions with undo and reset, default visuals and animation, resize-aware board layout, and an optional browser workbench. Replace each default when your game needs different behavior.
  - title: Well documented
    details: Carefully and thoroughly documented, with guides and tours of various depths. Whether trying to get your hands on, or looking for technical details, the docs have you covered.
---

Rigidity is a small TypeScript framework for grid-based, turn-based puzzle games. It provides the reusable pieces of level-based puzzle games while leaving rules, art, page styling, and host UI in your hands.

The framework is split into three entry points:

| Entry point              | What it contains                                                                 |
| ------------------------ | -------------------------------------------------------------------------------- |
| `@atzlt/rigidity/core`   | State, entities, core helpers, typed rules, deltas, and sessions.                |
| `@atzlt/rigidity/pixi`   | Projection, entity visuals, layers, animator, runtime, explicit input, `play()`. |
| `@atzlt/rigidity/editor` | An optional CodeMirror workbench for editing and running level text.             |

Read the [tutorial](./tutorial/index.md) for a complete small game built from scratch, the [advanced tour](./advanced-tour/index.md) for a concise look at custom layers and multi-level sessions in the second example, the [guide](./guide/index.md) for the main features and design model, or browse the generated [API reference](./reference/index.md).
