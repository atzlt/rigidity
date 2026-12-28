# Tour the advanced example

This advanced tour is based on the `advanced` example, and looks at the wider parts of Rigidity, covering custom layers, separate sessions for multiple levels, portal checkpoints, and an entrance animation. It contains two small rooms joined by portals:

```text
#######         ########
#rgb..#         #@...y.#
#.....#         #.##.#.#
#..@P.#         #.rg.P.#
#yb..p#         #..b...#
#######         ########
```

Our map symbols are:

- `#` wall, `.` floor
- `@` player, `P` portal
- `r`, `g`, `b`, `y`, `p` colored floor cells

Walking over a colored cell changes the background tint to match it. A portal asks the host game to tear down the current room and mount the next one, `Z` undoes across portals and resets, and `R` resets only the room we are standing in.

1. [Start the advanced example](./01-run.md)
2. [Give every level its own state](./02-levels.md)
3. [Portals, global undo, and local reset](./03-portals.md)
4. [Draw a colored board with a custom layer](./04-board.md)
5. [Let the background follow the player](./05-background.md)
6. [Assemble the presentation and page](./06-assembly.md)
7. [Where to take it further](./07-next.md)
