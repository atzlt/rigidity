---
layout: home
hero:
  name: Rigidity
  text: Grid-based, turn-based puzzle games
  tagline: Write the rules and a level format; get a playable board, animation, undo/reset, input, and a level workbench.
  actions:
    - theme: brand
      text: Start the tutorial
      link: /tutorial/
    - theme: alt
      text: Read the guide
      link: /guide/
    - theme: alt
      text: API reference
      link: /reference/
features:
  - title: Rules are plain functions
    details: setup, step, and isSolved operate on cloneable state and return ordered delta objects. Core has no rendering or DOM dependency.
  - title: Presentation stays replaceable
    details: Drive visuals with sprite specs or Pixi factories, then compose animator handlers onto a shared GSAP timeline.
  - title: Built for iteration
    details: Headless sessions make rule tests easy, while the optional CodeMirror workbench lets you edit and play levels in place.
---

Rigidity is a small TypeScript framework for grid-based, turn-based puzzle games. It gives you the pieces that are usually repeated in every level-based puzzle game, while leaving rules and art entirely in your hands.

The framework is split into three entry points:

| Entry point       | What it contains                                                        |
| ----------------- | ----------------------------------------------------------------------- |
| `rigidity/core`   | State, entities, geometry helpers, rules, deltas, and sessions.         |
| `rigidity/pixi`   | Theme, views, overlays, layers, animator, runtime, input, and `play()`. |
| `rigidity/editor` | An optional CodeMirror workbench for editing and running level text.    |

Read the [tutorial](./tutorial/index.md) for a complete small game, the [guide](./guide/index.md) for the main features and design model, or browse the generated [API reference](./reference/index.md).
