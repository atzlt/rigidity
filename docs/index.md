---
layout: home
hero:
  name: Rigidity
  text: A puzzle game framework that just works
  tagline: Write rules and immediately get a playable prototype with out-of-the-box visuals, animations, and a built-in editor workbench.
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
    details: Rigidity is split into a small headless core, a Pixi presentation layer, and an optional editor. A game takes only the parts it needs.
  - title: Flexibility
    details: Almost every visual choice has a replacement path. Change the projection, visuals, layers, animation, input, or hosting without rewriting the game logic.
  - title: Out-of-the-box experience
    details: Start with rules and sprites, and Rigidity fills in sessions with undo, reset, sensible default visuals and animation, a resize-aware player, and a workbench for trying levels in the browser. Swap out the defaults any time the game calls for it.
---

Rigidity is a small TypeScript framework for grid-based, turn-based puzzle games. It provides the reusable pieces of level-based puzzle games while leaving rules, art, page styling, and host UI in your hands.

The framework is split into three entry points:

| Entry point       | What it contains                                                                 |
| ----------------- | -------------------------------------------------------------------------------- |
| `rigidity/core`   | State, entities, core helpers, typed rules, deltas, and sessions.                |
| `rigidity/pixi`   | Projection, entity visuals, layers, animator, runtime, explicit input, `play()`. |
| `rigidity/editor` | An optional CodeMirror workbench for editing and running level text.             |

Read the [tutorial](./tutorial/index.md) for a complete small game built from scratch, the [advanced tour](./advanced-tour/index.md) for a concise look at custom layers and multi-level sessions in the second example, the [guide](./guide/index.md) for the main features and design model, or browse the generated [API reference](./reference/index.md).
