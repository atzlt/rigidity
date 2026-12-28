# 3. Define the rules and start a session

In this chapter you will define the push puzzle's rules over `PushState` and create a session from an initial state. The rules can start as temporary stubs for `step` and `isSolved`; you will fill them in over the next chapters.

## Define the rules

Create `src/rules.ts`:

```ts
import { defineRules, type Direction } from "rigidity/core";
import type { PushState } from "./state";

export const pushRules = defineRules<PushState, Direction>({
  // Temporary stubs: replaced in chapters 4 and 6.
  step() {
    return null;
  },

  isSolved() {
    return false;
  },
});
```

`Rules<S, A>` needs only `step(draft, action)`, `isSolved`, and optional `clone`. Here `S` is `PushState` and `A` is `Direction`: the framework threads both types through `Session`, `Transition`, `Presentation`, and runtime dispatch, so `step` receives a checked direction directly. Rules do not create or own the initial state; the host/parser supplies one.

`defineRules<S, A>` is an identity typing helper: it returns the same rules object while preserving state and action types.

`Direction` is a built-in union for four-way grid movement. A game with extra actions can define its own union, for example `Direction | "interact"`.

## Start a session from a state

Rules operate through a typed `Session<S, A>`, created with `createSession(rules, initialState)`. The session snapshots that initial state and exposes `dispatch(action: A)`, `undo`, `reset`, `status`, and `state`. `createSession` infers `S` and `A` from `rules`.

Create `src/rules.test.ts` with tests for the initial session:

```ts
import { describe, expect, it } from "vitest";
import { createSession, entitiesOfType, entityById } from "rigidity/core";
import { parsePushLevel, starterLevelText } from "./level";
import { pushRules } from "./rules";

function freshSession() {
  return createSession(pushRules, parsePushLevel(starterLevelText));
}

describe("push puzzle initial state", () => {
  it("starts with goals, boxes, and the player", () => {
    const session = freshSession();
    const player = entityById(session.state, session.state.playerId);

    expect(player).toMatchObject({ type: "player", pos: { x: 2, y: 1 } });
    expect(entitiesOfType(session.state, "goal")).toHaveLength(2);
    expect(entitiesOfType(session.state, "box")).toHaveLength(2);
  });

  it("starts unsolved with no history and a cloned initial state", () => {
    const initial = parsePushLevel(starterLevelText);
    const session = createSession(pushRules, initial);
    const ids = session.state.entities.map((entity) => entity.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(session.status).toBe("unsolved");
    expect(session.canUndo).toBe(false);
    expect(session.historyLength).toBe(0);
    expect(session.state).not.toBe(initial);
    expect(session.state.map).not.toBe(initial.map);
    expect(session.initial).not.toBe(initial);
  });
});
```

A few things are worth noticing:

- `parsePushLevel(starterLevelText)` produces the initial state. It is plain data with `map`, `entities`, and `playerId`.
- `createSession` snapshots the initial state into `session.initial` and works on a separate clone for `session.state`. Mutating the state passed in later cannot corrupt the session.
- The temporary `step` returns `null` (all actions rejected) and `isSolved` returns `false`, allowing TypeScript to accept the rules object while we build incrementally.
- Entity ids are already stable and unique from `addEntity` in the parser.

## Try it yourself

Inspect `session.state.entities` in a test. Goals were added first, then boxes, then the player, so the player has the highest id. Reorder the `addEntity` calls in `parsePushLevel` and confirm the ids follow the order in which entities are added.

## Checkpoint

- [ ] `npm test` passes the parser and initial-session tests.
- [ ] `createSession(pushRules, parsePushLevel(starterLevelText)).dispatch("right")` returns `null` because `step` is still a stub.
- [ ] You can point to where the parser builds the state and where `createSession` snapshots it.

The rules and state exist. Now make one action change the state.
