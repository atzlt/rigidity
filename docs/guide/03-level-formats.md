# 3. Levels and text formats

Levels have two representations: an editable text string and the initial game state that rules and sessions consume. A parser converts the text directly into that initial state. This chapter explains how to build and test the conversion.

## Two representations

A level exists in two forms in Rigidity's model:

1. **Text**, for a human or an editor (the workbench). It is a string such as an ASCII board or a custom DSL.
2. **State**, for the core. It is the `GameState` your `Rules` operate on, including the map, entities, and any game-specific fields.

A host may use intermediate data structures inside a parser or level builder — arrays of points, a JSON schema, a grid — but those are implementation details. The framework APIs only see the resulting state.

```text
text ──format.parse──▶ initial game state S ──GameRuntime/play──▶ rules/runtime
```

The parser itself lives in the host (or alongside the game code). The workbench receives it as a `LevelFormat<S>` value from the `rigidity/editor` entry:

```ts
interface LevelFormat<S extends GameState = GameState> {
  parse(text: string): S;
  stringify?(state: S): string;
}
```

- `parse(text)` builds the initial game state. It is called when the workbench runs a level and by a host loading level text.
- `stringify(state)` is optional. It converts an initial state back to canonical text for editor tools and round-trip tests.
- `LevelFormat<S>` is exported by `rigidity/editor`; type-only import from there does not bring CodeMirror into a gameplay bundle. A host that only parses levels outside the workbench can define its own equivalent function type or import this type.

`Rules`, `Session`, `play`, and the Pixi runtime never see text or a `LevelFormat`. They only see `S`.

## Writing `parse`

A parser has two jobs: convert the text structure and construct valid state.

### Converting the text

For an ASCII grid:

```ts
export function parsePushLevel(text: string): PushState {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  while (lines.length > 0 && lines[0].trim() === "") lines.shift();
  while (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop();
  if (lines.length === 0) throw new Error("Level is empty");

  const map: boolean[][] = [];
  const boxes: Point[] = [];
  const goals: Point[] = [];
  let player: Point | null = null;

  for (let y = 0; y < lines.length; y++) {
    const line = lines[y];
    const row: boolean[] = [];
    for (let x = 0; x < line.length; x++) {
      const ch = line[x];
      const onGoal = GOAL_TILES.has(ch);
      if (ch === WALL) {
        row.push(false);
        continue;
      }
      if (!KNOWN_TILES.has(ch)) {
        throw new Error(`Line ${y + 1}, column ${x + 1}: unknown tile "${ch}"`);
      }
      row.push(true);
      if (onGoal) goals.push(new Point(x, y));
      if (PLAYER_TILES.has(ch)) {
        if (player) throw new Error("Level must contain exactly one player");
        player = new Point(x, y);
      }
      if (BOX_TILES.has(ch)) boxes.push(new Point(x, y));
    }
    map.push(row);
  }

  if (!player) throw new Error("Level must contain exactly one player");
  if (boxes.length === 0) throw new Error("Level must contain at least one box");
  if (goals.length === 0) throw new Error("Level must contain at least one goal");
  // ... build and return the initial PushState (next section)
}
```

Good parser behavior:

- **Normalize newlines.** Replace `\r\n` and `\r` with `\n` before splitting.
- **Trim outer blank lines** but not meaningful interior ones.
- **Validate every tile.** Throw with line and column numbers.
- **Enforce semantic constraints early** (one player, required entities). Throwing from `parse` gives fast feedback in the editor before gameplay mounts.
- **Support overlapping tiles** where the syntax allows it (`+` = player on a goal, `*` = box on a goal). Record both facts as entities in the state rather than losing one.

### Building the initial state

At the end of parsing, construct the `S` value directly. Use `addEntity` for stable `id` values, clone points or create fresh ones, and initialize game fields:

```ts
const state: PushState = { map, entities: [], playerId: 0 };
for (const goal of goals) addEntity(state, { type: "goal", pos: goal.clone() });
for (const box of boxes) addEntity(state, { type: "box", pos: box.clone() });
const created = addEntity(state, { type: "player", pos: player.clone() });
state.playerId = created.id;
return state;
```

The returned value is the initial state passed to `createSession(rules, state)` in headless code or as `initialState` to `GameRuntime`/`play(game, state, ...)`. The session clones it into the first history snapshot and clones each later draft, so the parser does not need to hand out session-owned snapshots. Build fresh arrays and points anyway; do not share mutable containers between states you create.

If a game needs programmatic levels in tests or tools, skip text: construct the same state object directly and pass it to `createSession`. Text parsing is only needed when a human or workbench edits text.

### A note on `stringify`

```ts
export function stringifyPushLevel(state: PushState): string {
  const player = entityById(state, state.playerId);
  const boxes = entitiesOfType(state, "box");
  const goals = entitiesOfType(state, "goal");
  // Walk state.map and choose the character for each cell using entity positions.
  // ...
}
```

`stringify` is the inverse of `parse`. It reads the state's map and entities, not any hidden parser intermediate. Write it from the same state the parser returns so round-trip tests exercise the real representation. Keep formatting deterministic (trailing newline, tile choice for overlaps) to avoid noisy diffs.

If a format cannot be inverted cleanly, omit `stringify`; the workbench only calls `parse`.

## Errors and the workbench

Parse errors are ordinary exceptions. When `mountWorkbench.run()` runs:

1. It calls `format.parse(text)`.
2. It calls `play(game, parsedState, ...)`, which creates the session from `game.rules` and the initial state.
3. If parsing or session creation (for example a custom `clone`/`isSolved` throw) fails, the error is displayed in the status bar with error styling and gameplay does not mount; the editor stays visible.

Use human-readable `Error` messages with line/column details where applicable. Do not use `alert`, custom error codes that callers must inspect, or UI-specific formatting in the parser. Validation that does not depend on text structure can also live in the state builder before it returns; throwing there surfaces in the workbench as a session-creation error.

## Where level text comes from

A host can supply level text in several ways:

- **Bundled static levels:** `import levelText from "./levels/01.sdb?raw"` bundles text into the main JS, avoiding per-level network requests.
- **Lazy level chunks:** dynamic imports per level/chapter if initial bundle size matters more than request count.
- **Runtime fetch:** a host API or relative file fetch followed by `format.parse(responseText)`.
- **Workbench drafts:** `localStorage` storage via `storageKey`, with optional export/save logic in the host.

Regardless of source, the flow into Rigidity is:

```ts
const text = await loadLevelText(id); // host concern
const initialState = format.parse(text);
const session = createSession(rules, initialState);
```

`play(game, initialState, options)` creates the application and session internally. If parsing or session construction fails, catch the promise rejection and show the error in host UI (or use `mountWorkbench`, which does this in its status bar). If a host needs to validate an initial state before creating an app, create a throwaway `createSession(game.rules, initialState)` first and then pass the same initial state to `play`; the runtime tracks its own session handle.

## Testing parsers and initial states

Useful tests:

```ts
it("parses the starter level into an initial state", () => {
  const state = parsePushLevel(starterLevelText);
  expect(entityById(state, state.playerId)?.pos).toMatchObject({ x: 2, y: 1 });
  expect(entitiesOfType(state, "box")).toHaveLength(2);
  expect(entitiesOfType(state, "goal")).toHaveLength(2);
});

it("reports an unknown tile with its coordinates", () => {
  expect(() => parsePushLevel("###\n#X#\n###")).toThrow(/Line 2, column 2/);
});

it("round-trips through stringify", () => {
  expect(stringifyPushLevel(parsePushLevel(starterLevelText))).toBe(starterLevelText);
});

it("rejects a level without a player", () => {
  expect(() => parsePushLevel("###\n#.#\n###")).toThrow(/exactly one player/);
});
```

Also test overlaps (`+` and `*`), trimming of outer blank lines, CRLF input, every semantic validation you enforce, and that separately parsed states do not share mutable arrays/points.

For rule tests, bypass text entirely and construct the small initial states each test needs. This keeps rule tests independent of parser syntax and makes failures easier to read.

## Common pitfalls

- **Leaving text or parser-only data in game state.** The state should contain only what rules need: map, entities, and game fields. Keep temporary parser structures local to `parse`.
- **Losing overlapping tile information.** A cell that is both a goal and contains a box must add both entities.
- **Mutating shared arrays or points across parses.** Build fresh `map` rows and `Point` clones per parsed state.
- **Hard-coding block characters in rules.** The parser translates text to state; rules operate on entities and `map`, never ASCII.
- **Unclear error messages.** `"Invalid level"` wastes time; `Line 4, column 7: unknown tile "X"` saves it.
- **Calling `parse` with text that produces duplicate `id` values.** Use `addEntity` or `nextEntityId` so `id` values are unique and stable.

## Summary

- Text is for humans/editors; core consumes only the initial game state `S`.
- `LevelFormat<S>` lives in `rigidity/editor` and has `parse(text): S` plus optional `stringify(state): string`.
- A parser validates the text and builds the initial state directly; intermediate structures are private implementation details.
- Rule tests can construct states programmatically; parser tests cover text conversion, semantic validation, and round-trips.

Next, [chapter 4](./04-sessions-and-history.md) moves from an initial state to sessions, transitions, and history.
