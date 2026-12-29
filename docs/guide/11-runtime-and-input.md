# 11. Runtime and input

`GameRuntime<S, A>` connects a `Game<S, A>` definition, an initial state or saved history, a Pixi stage, typed input, and lifecycle hooks. It owns projection, the ordered layer stack, entity visual reconciliation, animation, presentation lifecycle, and input gating, but not the whole application. `play()` is a convenience wrapper that creates a Pixi `Application` and mounts a runtime over a container.

## `Game` and the two host styles

A game is one object combining rules and presentation:

```ts
interface Game<S extends GameState, A> {
  readonly rules: Rules<S, A>;
  readonly presentation: Presentation<S, A>;
}
```

### Host-owned application with `GameRuntime`

Use `new GameRuntime({...})` when the host already has a Pixi `Application`, stage, HUD, panels, or menus:

```ts
import { GameRuntime } from "rigidity/pixi";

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

The runtime creates the session from `game.rules` and `initialState` with `createSession`, or from a supplied `history` with `restoreSession` so a restored level keeps its current state and undo stack. When `history` is supplied, `initialState` is still required by the options type but is ignored. The runtime adds its scene root to the stage and never resizes the application or removes unrelated stage children. The host owns application lifecycle, assets, HUD, menus, and everything outside the viewport.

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

If session construction fails (`rules.clone` or `rules.isSolved` throws, or `history` is empty), the runtime constructor throws before mounting.

### `play()` wrapper

`play(game, initialState, options)` creates a Pixi application, builds a runtime with the full app screen as the default viewport, mounts it, and returns a handle:

```ts
import { play } from "rigidity/pixi";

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
- `viewport?: Rect` — explicit board area in app pixels; defaults to the full app screen. Supplying it disables automatic resize tracking.
- `background?: ColorSource` — host-owned canvas background passed to Pixi's `Application.init`.
- `onClosed?: () => void` — called after teardown and app destruction, after any `hooks.closed` callback.

The returned `GameHandle<S, A>` exposes `app`, `session`, `runtime`, and an idempotent `destroy()` that calls `runtime.unmount()` and destroys the app. Because it uses `unmount()`, `destroy()` runs `hooks.closed` but not `hooks.quit`; call `runtime.quit()` when the player-facing quit path is needed.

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
- `projection` — active `Projection` (logical cell → pixel rect).
- `entity(id)` — live `EntityHandle<S, A>` `{ id, host, visual }`, including pending removals during animation.
- `dispatch(action: A)`, `undo()`, `reset()` — update the session synchronously, start the asynchronous transition, and return the `Transition<S, A>` or `null`.
- `mount()`, `unmount()`, `quit()`, `setViewport(rect)`.

### `mount()`, `unmount()`, and `quit()`

`mount()` is idempotent. It builds the scene from the presentation layers and defaults, computes the projection, creates visuals, mounts the root, attaches input, awaits presentation lifecycle `enter`, then awaits `hooks.start` before setting `inputEnabled = true`. Repeated calls return the same promise; calling `mount()` after close resolves immediately. Scene construction failures clean up and rethrow.

`unmount()` is host-facing teardown: it disables work, detaches input, cancels animation, runs presentation lifecycle `leave`, destroys visuals and layers, removes the root, and then awaits `hooks.closed`. It does not run `hooks.quit` and does not destroy the host stage.

`quit()` is player-facing: it begins closing, cancels animation, runs `hooks.quit` and presentation lifecycle `leave` concurrently, waits for both (they may be async), then destroys the scene and runs `hooks.closed`. `quit()` and `unmount()` share the close promise; both are idempotent.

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

Keys are matched exactly against `KeyboardEvent.key`. If `actions` is omitted, action keys do nothing; omitted undo, reset, or quit lists leave those controls without keyboard shortcuts.

Fixed event policy in `handleKeyDown`:

1. Already `defaultPrevented` events are ignored.
2. Unmounted or closing runtimes ignore events.
3. `ctrlKey`, `metaKey`, or `altKey` ignore events (no modifier chords).
4. Editable targets (`input`, `textarea`, `select`, contenteditable) are ignored.
5. Quit keys are checked first, then undo, then reset; a match calls `preventDefault()` and starts the control action.
6. Otherwise, only when actions are accepted, an action key match calls `preventDefault()` and dispatches the typed action.
7. Unhandled keys and action keys while locked are not prevented.

Auto-repeat keydown events are accepted; there is no repeat suppression. Scope multiple runtimes with `keyboardTarget` or disable keyboard (`keyboard: false`) and drive `dispatch` ourselves. There are no configurable input-policy flags beyond bindings and `keyboard`/`keyboardTarget`.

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

The host chooses the board viewport and projection behavior:

- Pass the board area as `viewport`.
- On layout changes, call `setViewport(rect)`; the runtime computes the projection from viewport and grid extent, calls `layout(projection)` on layers and visuals, repositions entity hosts, and re-sorts rows.
- Keep HUD and menus outside that rectangle. The runtime never fills the canvas or page background and draws no global theme; board floor and grid come from layers.

With `play()`:

- The canvas fills its container or configured size; ensure host CSS gives it nonzero dimensions.
- For a sub-region, pass explicit `viewport` and call `handle.runtime.setViewport()` on resize ourselves, because default `play()` resize tracking is disabled when `viewport` is supplied.
- If using an element `resizeTo`, make sure it has a stable CSS size.

`play()` sets `app.canvas.style.display = "block"` and appends the canvas to the container or document body.

## Multiple levels and sessions

A runtime drives one session and one level. To move to another level, create a new runtime and unmount the previous one, or reset and undo within the current session. Await `unmount()`, `destroy()`, or `quit()` before reusing a stage or removing its container. Cross-level history and progression belong in host state; a host can save a cloned session history before switching and pass it as `history` when restoring that level later. See [chapter 4](./04-sessions-and-history.md).

## Testing runtimes

- After `runtime.mount()`, `inputEnabled` is true only after presentation `enter` and `hooks.start` settle.
- Dispatch an action and check immediate state synchronously; wait for `inputEnabled` to become true again before asserting final positions and alpha. Assert pixel positions through `cellRect(runtime.projection, x, y)`.
- Test rejected actions return `null` without locking input.
- Test interruption with a gated animator: dispatch undo or reset while busy, release or cancel, and assert the superseded pipeline skips cleanup and hooks.
- Test input with `keyboardTarget` and bubbling `KeyboardEvent`s, including defaultPrevented, modifiers, editable targets, and repeats.

## Common pitfalls

- **Dispatching before mount or start finishes.** Returns `null`; await mount and/or `inputEnabled`.
- **Assuming implicit WASD, arrow, or undo/reset/quit keys.** Bind them in `Presentation.input`; there are no defaults.
- **Calling `runtime.dispatch` inside a transition hook.** The runtime is still busy; schedule after idle.
- **Leaving keyboard listeners attached.** Use `unmount()` or `quit()`, or disable keyboard with `keyboard: false`.
- **Forgetting `setViewport`.** Projection stays at the old rectangle after layout changes.
- **Destroying the app before unmounting the runtime.** Use `handle.destroy()` or await runtime teardown first.
- **Expecting a theme background.** Canvas background color is a host or Pixi app option; board floor and grid are layers.
