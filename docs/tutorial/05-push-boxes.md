# 5. Push boxes and reject moves

Walking onto a box is only legal if the box can move one cell farther in the same direction. In this chapter you will add that check, update both entities, and return their deltas in order.

## Add the box check

In `src/rules.ts`, add `entitiesOfType` and `samePos` to the imports and update `step`:

```ts
import {
  defineRules,
  entitiesOfType,
  entityById,
  isDirection,
  isWalkable,
  samePos,
  stepPos,
  type Delta,
} from "rigidity/core";

// ... the rest of src/rules.ts stays the same ...

  step(draft, action) {
    if (!isDirection(action)) return null;

    const player = entityById(draft, draft.playerId);
    if (!player) return null;

    const target = stepPos(player.pos, action);
    if (!isWalkable(draft.map, target)) return null;

    const boxes = entitiesOfType(draft, "box");
    const box = boxes.find((entity) => samePos(entity.pos, target));
    const deltas: Delta[] = [{ type: "transition", id: player.id, to: { pos: target } }];

    if (box) {
      const beyond = stepPos(target, action);
      if (!isWalkable(draft.map, beyond)) return null;
      if (boxes.some((entity) => samePos(entity.pos, beyond))) return null;

      box.pos = beyond;
      deltas.push({ type: "transition", id: box.id, to: { pos: beyond } });
    }

    player.pos = target;
    return deltas;
  },
```

There are three cases:

- **Open destination.** No box is at `target`; the player moves and there is one delta.
- **Pushable box.** A box is at `target`, `beyond` is walkable, and no other box occupies `beyond`. Both positions are changed in the draft before the function returns. The returned deltas are `[player transition, box transition]`.
- **Blocked push.** A wall or a second box is beyond the first box. We return `null`. Nothing has been committed yet; the session discards the entire draft, so the earlier checks and in-memory changes in this function do not matter.

The order of the delta array is deliberate. Deltas are the ordered script the animator walks. Player first, then box, makes the player's move lead the push. State mutation order (`box.pos` before `player.pos`) is irrelevant to the animation; only the returned delta order is.

## Update the tests

Replace the earlier single movement test with tests that describe both branches of the push rule:

```ts
describe("pushing boxes", () => {
  it("pushes a box when the cell behind it is free", () => {
    const session = freshSession();
    const box = entitiesOfType(session.state, "box").find(
      (entity) => entity.pos.x === 3 && entity.pos.y === 1,
    )!;

    const transition = session.dispatch("right");

    expect(transition).not.toBeNull();
    expect(transition?.deltas).toHaveLength(2);
    expect(transition?.deltas[0]).toMatchObject({
      type: "transition",
      id: session.state.playerId,
      to: { pos: { x: 3, y: 1 } },
    });
    expect(transition?.deltas[1]).toMatchObject({
      type: "transition",
      id: box.id,
      to: { pos: { x: 4, y: 1 } },
    });
    expect(entityById(session.state, box.id)?.pos).toMatchObject({ x: 4, y: 1 });
    expect(entityById(session.state, session.state.playerId)?.pos).toMatchObject({
      x: 3,
      y: 1,
    });
  });

  it("rejects a push when the box would hit a wall", () => {
    const session = freshSession();
    session.dispatch("right");

    expect(session.dispatch("right")).toBeNull();

    const box = entitiesOfType(session.state, "box").find(
      (entity) => entity.pos.x === 4 && entity.pos.y === 1,
    );
    expect(box).toBeDefined();
    expect(entityById(session.state, session.state.playerId)?.pos).toMatchObject({
      x: 3,
      y: 1,
    });
    expect(session.historyLength).toBe(1);
  });
});
```

Run `npm test`. Note that the first dispatch moves the box onto the goal at `(4, 1)`, and the second dispatch is rejected because `(5, 1)` is a wall. The box's final position is still `(4, 1)`, and only one accepted action is in history.

## Try it yourself

Add a test that checks a box cannot be pushed into another box. You can pass a custom level text to `parsePushLevel` with two adjacent boxes and a free cell behind the player. Confirm the second push returns `null` and neither box moved.

## Checkpoint

- [ ] `npm test` passes all parser, initial-session, movement, push, and rejection tests.
- [ ] Pushing a box produces two transition deltas in a predictable order.
- [ ] Rejected pushes leave state and history unchanged.

The core rules now move and push correctly. Next, finish the level condition and exercise undo and reset.
