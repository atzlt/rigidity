# Let's build a push puzzle

We are building this small push puzzle:

```text
######
#.@$G#
#..$G#
######
```

- `#` wall, `.` floor
- `@` player, `+` player on a goal
- `$` box, `*` box on a goal
- `G` goal

Every move steps the player one cell. A box in the destination is pushed one cell farther when the cell behind it is free. Every box on a goal solves the level.

1. [Create a Vite project](./01-setup.md)
2. [Turn a map into state](./02-state.md)
3. [Move the player](./03-rules.md)
4. [Push boxes](./04-push-boxes.md)
5. [Win when every box reaches a goal](./05-solved.md)
6. [Put the board on screen](./06-play.md)
7. [Give a box a real visual](./07-visuals.md)
8. [Update the HUD with hooks](./08-hooks.md)
9. [Add a bump animation](./09-animator.md)
10. [Edit levels in the browser](./10-workbench.md)
11. [Next experiments](./11-next-steps.md)

When we are ready for custom layers, entrance animation, portals, and multi-level history, the separate [advanced tour](../advanced-tour/index.md) reads the second example.
