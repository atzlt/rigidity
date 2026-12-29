# 11. Runtime and input

`GameRuntime<S, A>` runs one game session on a Pixi stage. It creates the projection, layers, and entity visuals; handles transitions, input, and lifecycle callbacks; and updates the session. It does not create the Pixi `Application` or manage the host's background, HUD, or resize events. Use `play()` when you want Rigidity to create the application too.

## `Game` and the two host styles

A game is one object combining rules and presentation:

```ts
interface Game<S extends GameState, A> {
  readonly rules: Rules<S, A>;
  readonly presentation: Presentation<S, A>;
}
```

The game object owns no runtime resources; the same definition can be mounted by several runtimes or used across levels.

### Host-owned application with `GameRuntime`

Use `GameRuntime` when the host already created a Pixi `Application` and needs to manage the stage, HUD, or resize events:

```ts
import { GameRuntime } from "@atzlt/rigidity/pixi";

const runtime = new GameRuntime<MyState, MyAction>({
  game: myGame,
  initialState,
  stage: app.stage,
  viewport: { x: 0, y: 0, width: 640, height: 480 },
  hooks,
  keyboard: true,
  keyboardTarget: window,
});

await runtime.mount();
window.addEventListener("resize", () => {
  runtime.setViewport(computeBoardRect(app.screen));
});
```

The runtime creates its session in the constructor with `createSession(game.rules, initialState)`, or with `restoreSession(game.rules, history)` when a saved `history` is supplied. A restored session keeps its current state, undo stack, and recomputed status; `initialState` is still required by the options type but is ignored. Session creation is synchronous in the constructor and throws before mounting when the history is empty or `rules.clone`/`rules.isSolved` fails.

After construction, the runtime adds only its own scene root to `stage`; it never resizes the application or removes unrelated stage children. The host owns application lifecycle, assets, HUD, menus, and everything outside the viewport.

Options:

| Option           | Required | Meaning                                                                                        |
| ---------------- | -------- | ---------------------------------------------------------------------------------------------- |
| `game`           | yes      | Complete `{ rules, presentation }` definition.                                                 |
| `initialState`   | yes      | State passed to `createSession`; cloned by the session and ignored when `history` is supplied. |
| `history`        | no       | Saved session history from initial to current; restores the session when supplied.             |
| `stage`          | yes      | Host `Container` the scene mounts into.                                                        |
| `viewport`       | yes      | Stage-local pixel rectangle reserved for the board projection.                                 |
| `hooks`          | no       | Runtime lifecycle callbacks.                                                                   |
| `keyboard`       | no       | Attach keyboard listener; defaults to `true`.                                                  |
| `keyboardTarget` | no       | Event target for keyboard listeners; defaults to `window` when available.                      |

### `play()` wrapper

`play(game, initialState, options)` creates a Pixi application, builds a runtime with the full app screen as the default viewport, mounts it, and returns a handle:

```ts
import { play } from "@atzlt/rigidity/pixi";

const handle = await play(myGame, initialState, {
  container: document.getElementById("app")!,
  resizeTo: window, // default; element; or null for fixed 800×600
  background: 0x0b1220,
  hooks,
  onClosed() {
    // after runtime teardown and app.destroy
  },
});

handle.runtime.dispatch("up");
await handle.destroy();
```

`PlayOptions` inherits `history`, `hooks`, `keyboard`, and `keyboardTarget` from `GameRuntimeOptions`, omits `game`, `initialState`, `stage`, and `viewport`, and adds:

- `container?: HTMLElement` — element the canvas is appended to; defaults to `document.body`.
- `resizeTo?: Window | HTMLElement | null` — resize target; defaults to `window`, or `null` for fixed 800×600.
- `viewport?: RectangleLike` — explicit board area in app pixels, using Pixi's `{ x, y, width, height }` shape; defaults to the full app screen. Supplying it disables automatic resize tracking.
- `background?: ColorSource` — host-owned canvas background passed to Pixi's `Application.init`.
- `onClosed?: () => void` — called after teardown and app destruction, after any `hooks.closed` callback.

The returned `GameHandle<S, A>` exposes `app`, `session`, `runtime`, and an idempotent `destroy()` that calls `runtime.unmount()` and destroys the app. Because `destroy()` uses `unmount()`, it runs `hooks.closed` but not `hooks.quit`; call `runtime.quit()` when the player-facing quit path is needed.

Resize behavior:

- Default `resizeTo: window`: listens to window resize and measures `innerWidth`/`innerHeight`.
- Element target: measures `clientWidth`/`clientHeight`, also listens for window resize, and uses `ResizeObserver` when available to call `app.resize()` and resync the viewport.
- `resizeTo: null`: uses `app.screen` dimensions (a fixed 800×600 canvas).
- Explicit `viewport`: no resize listeners are installed; the host calls `handle.runtime.setViewport(rect)` itself.

## Runtime state and controls

`GameRuntime` exposes:

- `session` — the underlying typed `Session<S, A>`.
- `state`, `status` — proxies for `session.state` and `session.status`.
- `inputEnabled` — true while a game action would be accepted (mounted, started, idle, not closing, unsolved).
- `currentViewport` — current viewport rectangle.
- `projection` — active `Projection` (logical cell to pixel rect).
- `entity(id)` — live `EntityHandle<S, A>` `{ id, host, visual }`, including pending removals during animation; `undefined` when no entity layer matched the entity.
- `dispatch(action: A)`, `undo()`, `reset()` — update the session synchronously, start the asynchronous transition, and return the `Transition<S, A>` or `null`.
- `mount()`, `unmount()`, `quit()`, `setViewport(rect)`.

### `mount()`, `unmount()`, and `quit()`

`mount()` is idempotent. It builds layers and visuals, computes the projection, adds the scene root to the stage, attaches input, awaits presentation lifecycle `enter`, then awaits `hooks.start` before setting `inputEnabled = true`. Repeated calls return the same promise; calling `mount()` after close resolves immediately. Scene construction failures clean up and rethrow.

`unmount()` is host-facing teardown: it disables work, detaches input, cancels animation, runs presentation lifecycle `leave`, destroys visuals and layers, removes the root, and then awaits `hooks.closed`. It does not run `hooks.quit` and does not destroy the host stage.

`quit()` is player-facing: it begins closing, cancels animation, runs `hooks.quit` and presentation lifecycle `leave` concurrently, waits for both, then destroys the scene and runs `hooks.closed`. `quit()` and `unmount()` share the close promise and are idempotent.

### Control return values

`dispatch`, `undo`, and `reset` return immediately:

- `dispatch` returns `null` if the runtime cannot accept actions or the session rejects the action.
- `undo` returns `null` if the runtime cannot be controlled or history is empty.
- `reset` returns `null` only if the runtime cannot be controlled; the session reset always produces a transition.
- Wait for animation and hooks through `hooks` or by observing `runtime.inputEnabled`.

## Action locking and interruption

- While a transition animates, runs hooks, or awaits presentation `solved`, `inputEnabled` is false and `dispatch` returns `null`. Keyboard action keys do nothing.
- Undo, reset, and quit remain available while busy. Starting undo or reset cancels the current animation, increments the runtime generation, and starts the new transition; the superseded transition skips remaining cleanup and hooks. A pending async hook is not forcibly aborted, so its side effects after an await may still occur.
- Async `transition`, presentation `solved`, or `solved` hooks keep actions locked until they settle.
- `quit()` cancels animation and suppresses pending transition and solved stages through closing and generation checks.
- An animator `play()` promise that never resolves locks game actions indefinitely by design; fix the animator rather than treating it as pause.

Host controls calling `dispatch` should check the returned transition for `null` or inspect `inputEnabled`.

## Keyboard input

`Presentation.input` is explicit and typed; there are no implicit defaults:

```ts
interface InputBindings<A> {
  actions?: Record<string, A>; // KeyboardEvent.key -> typed action
  undo?: readonly string[];
  reset?: readonly string[];
  quit?: readonly string[];
}
```

Example:

```ts
input: {
  actions: {
    ArrowUp: "up",
    ArrowDown: "down",
    ArrowLeft: "left",
    ArrowRight: "right",
    w: "up",
    W: "up",
    s: "down",
    S: "down",
    a: "left",
    A: "left",
    d: "right",
    D: "right",
  },
  undo: ["z", "Z"],
  reset: ["r", "R"],
  quit: ["q", "Q"],
}
```

Keys are matched exactly against `KeyboardEvent.key`. If `actions` is omitted, action keys do nothing; omitted undo, reset, or quit lists leave those controls without keyboard shortcuts. The bindings only supply key lists; the runtime applies a fixed event policy in `handleKeyDown`:

1. Already `defaultPrevented` events are ignored.
2. Unmounted or closing runtimes ignore events.
3. `ctrlKey`, `metaKey`, or `altKey` ignore events (no modifier chords).
4. Editable targets (`input`, `textarea`, `select`, contenteditable) are ignored.
5. Quit keys are checked first, then undo, then reset; a match calls `preventDefault()` and starts the control action.
6. Otherwise, only when actions are accepted, an action key match calls `preventDefault()` and dispatches the typed action.
7. Unhandled keys and action keys while locked are not prevented.

Auto-repeat keydown events are accepted; there is no repeat suppression. Scope multiple runtimes with `keyboardTarget` or disable keyboard (`keyboard: false`) and drive `dispatch` from host UI. There are no configurable input-policy flags beyond bindings and `keyboard`/`keyboardTarget`.

For host-driven controls:

```ts
const runtime = new GameRuntime({ ..., keyboard: false });
button.addEventListener("click", () => {
  if (!runtime.dispatch("interact")) {
    // rejected or busy; reflect runtime.inputEnabled if useful
  }
});
```

## Projection and viewport responsibilities

The host chooses the board viewport and projection behavior. It passes the board area as `viewport` and calls `setViewport(rect)` on layout changes; the runtime then computes the projection from viewport and grid extent, calls `layout(projection)` on layers and visuals, repositions entity hosts, and re-sorts rows. The host keeps HUD and menus outside that rectangle. The runtime never fills the canvas or page background and draws no global theme; board floor and grid come from layers.

With `play()`:

- The canvas fills its container or configured size; ensure host CSS gives it nonzero dimensions.
- For a sub-region, pass an explicit `viewport` and call `handle.runtime.setViewport()` on resize ourselves, because default `play()` resize tracking is disabled when `viewport` is supplied.
- If using an element `resizeTo`, make sure it has a stable CSS size.

`play()` sets `app.canvas.style.display = "block"` and appends the canvas to the container or document body.

## Multiple levels and sessions

A runtime drives one session and one level. To move to another level, create a new runtime and unmount the previous one, or reset and undo within the current session. Await `unmount()`, `destroy()`, or `quit()` before reusing a stage or removing its container. Cross-level history and progression belong in host state; a host can save a cloned session history before switching and pass it as `history` when restoring that level later.

## Testing runtimes

- After `runtime.mount()`, `inputEnabled` is true only after presentation `enter` and `hooks.start` settle.
- Dispatch an action and check immediate state synchronously; wait for `inputEnabled` to become true again before asserting final positions and alpha. Assert pixel positions through `cellRect(runtime.projection, x, y)`.
- Test rejected actions return `null` without locking input.
- Test interruption with a gated animator: dispatch undo or reset while busy, release or cancel, and assert the superseded pipeline skips cleanup and hooks.
- Test input with `keyboardTarget` and bubbling `KeyboardEvent`s, including defaultPrevented, modifiers, editable targets, and repeats.

## Things to watch for

- **Dispatching before mount or start finishes.** Returns `null`; await mount and/or `inputEnabled`.
- **Assuming implicit WASD, arrow, or undo/reset/quit keys.** Bind them in `Presentation.input`; there are no defaults.
- **Calling `runtime.dispatch` inside a transition hook.** The runtime is still busy; schedule after idle.
- **Leaving keyboard listeners attached.** Use `unmount()` or `quit()`, or disable keyboard with `keyboard: false`.
- **Forgetting `setViewport`.** Projection stays at the old rectangle after layout changes.
- **Destroying the app before unmounting the runtime.** Use `handle.destroy()` or await runtime teardown first.
- **Expecting a theme background.** Canvas background color is a host or Pixi app option; board floor and grid are layers.
