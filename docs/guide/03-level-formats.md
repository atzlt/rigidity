# 3. Levels and text formats

Level text is input for a parser. The parser returns the initial game state that rules and sessions use. Keeping this conversion in one place lets people edit readable text while the game logic works with structured data.

## Two representations

A level can be represented as text or as game state:

1. **Text** is a string edited by a person, such as an ASCII board.
2. **State** is a `GameState` object used by rules, with a map, entities, and game-specific fields.

The parser may use temporary data while converting the text. The game receives only the resulting state.

```text
text ──format.parse──▶ initial game state S ──GameRuntime/play──▶ rules/runtime
```

The parser itself lives in the host or alongside the game code. The workbench receives it as a `LevelFormat<S>` value from the `@atzlt/rigidity/editor` entry:

```ts
interface LevelFormat<S extends GameState = GameState> {
  parse(text: string): S;
  stringify?(state: S): string;
}
```

`parse(text)` builds the initial game state. The workbench calls it when a user runs a level; a host can call the same function when loading level text. `stringify(state)` is optional and converts an initial state back to canonical text for tools or round-trip tests. Import `LevelFormat<S>` as a type when using the workbench; that type-only import does not add CodeMirror to the gameplay bundle. A game without the workbench can use an ordinary parser function and does not need this interface.

`Rules`, `Session`, `play`, and the Pixi runtime never see text or a `LevelFormat`. They only see `S`.

## Writing `parse`

A parser has two jobs: convert the text structure and construct valid state.

### Converting the text

For an ASCII push-puzzle level, we can define a small state shape and parse each tile directly:

```ts
import { Point } from "pixi.js";
import { addEntity, type Entity, type GameState, type Grid } from "@atzlt/rigidity/core";

interface PushState extends GameState {
  map: Grid<boolean>;
  entities: Entity[];
  playerId: number;
}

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
      if (ch === "#") {
        row.push(false);
        continue;
      }
      if (!".@+$*G".includes(ch)) {
        throw new Error(`Line ${y + 1}, column ${x + 1}: unknown tile "${ch}"`);
      }
      row.push(true);
      if ("+*G".includes(ch)) goals.push(new Point(x, y));
      if ("$*".includes(ch)) boxes.push(new Point(x, y));
      if ("@+".includes(ch)) {
        if (player) throw new Error("Level must contain exactly one player");
        player = new Point(x, y);
      }
    }
    map.push(row);
  }

  if (!player) throw new Error("Level must contain exactly one player");
  if (boxes.length === 0) throw new Error("Level must contain at least one box");
  if (goals.length === 0) throw new Error("Level must contain at least one goal");

  const state: PushState = { map, entities: [], playerId: 0 };
  for (const goal of goals) addEntity(state, { type: "goal", pos: goal.clone() });
  for (const box of boxes) addEntity(state, { type: "box", pos: box.clone() });
  const created = addEntity(state, { type: "player", pos: player.clone() });
  state.playerId = created.id;
  return state;
}
```

Good parser behavior follows from this shape:

- **Normalize newlines.** Replace `\r\n` and `\r` with `\n` before splitting.
- **Trim outer blank lines** but not meaningful interior ones.
- **Validate every tile.** Throw with line and column numbers.
- **Enforce semantic constraints early** (one player, required entities). Throwing from `parse` gives fast feedback in the editor before gameplay mounts.
- **Support overlapping tiles** where the syntax allows it (`+` is a player on a goal, `*` is a box on a goal). Record both facts as entities in the state rather than losing one.

The parser constructs the state at the end from fresh points. The session clones the returned state into the first history snapshot and clones each later draft, so the parser does not need to hand out session-owned snapshots. Build fresh arrays and points anyway; do not share mutable containers between states we create.

If a game needs programmatic levels in tests or tools, skip text: construct the same state object directly and pass it to `createSession`. Text parsing is only needed when a human or workbench edits text.

### A note on `stringify`

```ts
import { entitiesOfType, entityById } from "@atzlt/rigidity/core";

export function stringifyPushLevel(state: PushState): string {
  const player = entityById(state, state.playerId);
  const boxes = entitiesOfType(state, "box");
  const goals = entitiesOfType(state, "goal");
  // Walk state.map and choose the character for each cell using entity positions.
  // ...
}
```

`stringify` is the inverse of `parse`. It reads the state's map and entities, not any hidden parser intermediate. Write it from the same state the parser returns so round-trip tests exercise the real representation. Keep formatting deterministic (trailing newline, tile choice for overlaps) to avoid noisy diffs.

If a format cannot be inverted cleanly, omit `stringify`. The built-in workbench only calls `parse`, so editing and running levels still works.

## Errors and the workbench

Parse errors are ordinary exceptions. When `mountWorkbench.run()` runs:

1. It calls `format.parse(text)`.
2. It calls `play(game, parsedState, ...)`, which creates the session from `game.rules` and the initial state.
3. If parsing, session creation, or mounting fails, the error is displayed in the status bar with error styling and the editor stays available for correction.

Use human-readable `Error` messages with line and column details where applicable. Do not use `alert`, custom error codes that callers must inspect, or UI-specific formatting in the parser. Validation that does not depend on text structure can live in the state builder before it returns; errors thrown there surface in the workbench status bar the same way.

## Where level text comes from

A host can supply level text in several ways:

- **Bundled static levels:** `import levelText from "./levels/01.sdb?raw"` bundles text into the main JavaScript, avoiding per-level network requests.
- **Lazy level chunks:** dynamic imports per level or chapter if initial bundle size matters more than request count.
- **Runtime fetch:** a host API or relative file fetch followed by `format.parse(responseText)`.
- **Workbench drafts:** `localStorage` storage via `storageKey`, with optional export or save logic in the host.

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

Also test overlaps (`+` and `*`), trimming of outer blank lines, CRLF input, every semantic validation we enforce, and that separately parsed states do not share mutable arrays or points.

For rule tests, bypass text entirely and construct the small initial states each test needs. This keeps rule tests independent of parser syntax and makes failures easier to read.

## Things to watch for

- **Leaving text or parser-only data in game state.** The state should contain only what rules need: map, entities, and game fields. Keep temporary parser structures local to `parse`.
- **Losing overlapping tile information.** A cell that is both a goal and contains a box must add both entities.
- **Mutating shared arrays or points across parses.** Build fresh `map` rows and `Point` clones per parsed state.
- **Hard-coding block characters in rules.** The parser translates text to state; rules operate on entities and `map`, never ASCII.
- **Unclear error messages.** `"Invalid level"` wastes time; `Line 4, column 7: unknown tile "X"` saves it.
- **Calling `parse` with text that produces duplicate `id` values.** Use `addEntity` and its returned entity so `id` values are unique and stable.
