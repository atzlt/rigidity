# 11. Runtime and input

`GameRuntime` is the piece that connects a session, a presentation, a Pixi stage, keyboard input, and the lifecycle hooks. It owns view reconciliation, animation, finalization, and input gating but deliberately does not own the whole application. `play()` is a convenience wrapper that owns a Pixi `Application` and mounts a runtime over a container. This chapter covers both hosting styles, control methods, action locking, viewport management, and the keyboard model.

## Two ways to host a board

### `GameRuntime` with a host-owned application

Use `new GameRuntime({...})` when the host already has a Pixi `Application` and `stage`, a HUD, panels, or menu layout:

```ts
import { createSession } from "rigidity/core";
import { GameRuntime } from "rigidity/pixi";

const session = createSession(rules, initialState);

const runtime = new GameRuntime({
  session,
  stage: app.stage,
  presentation,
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

The host owns the application lifecycle, asset loading, HUD DOM/UI, menus, and everything outside the `viewport`. The runtime adds a root container to the stage, draws the background/board inside the viewport, and lays out the board based on the map and theme. It never resizes the application or removes unrelated stage children.

`GameRuntimeOptions`:

| Option           | Required | Meaning                                                                                                                                               |
| ---------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session`        | yes      | The session to drive.                                                                                                                                 |
| `stage`          | yes      | Host `Container` the board mounts into.                                                                                                               |
| `presentation`   | no       | Theme, views, overlays, layers, animator, fallback, keymap. Defaults to `{}` (default theme, placeholder fallback, default animator, default keymap). |
| `viewport`       | yes      | Rectangle of the stage reserved for the board (stage-local pixels).                                                                                   |
| `hooks`          | no       | Lifecycle callbacks.                                                                                                                                  |
| `keyboard`       | no       | Attach keyboard listener; defaults to `true`.                                                                                                         |
| `keyboardTarget` | no       | Event target for keyboard listeners; defaults to `window` when available.                                                                             |

### `play()` convenience wrapper

`play()` creates a full Pixi `Application`, creates a session from rules and an initial state (or takes a pre-built session), mounts a runtime over the container, and returns a handle.

```ts
const handle = await play(rules, initialState, {
  presentation,
  container: document.getElementById("app")!,
  resizeTo: window, // default; element; or null for fixed 800×600
  hooks,
  onClosed() {
    // after runtime teardown and app.destroy
  },
});

handle.runtime.dispatch("up");
await handle.destroy();
```

`PlayOptions` extends `GameRuntimeOptions` without `session`, `stage`, and `viewport`, adding:

- `container?: HTMLElement` — element the canvas is appended to; defaults to `document.body`.
- `resizeTo?: Window | HTMLElement | null` — resize target for the app; default `window`, or `null` for a fixed 800×600 app.
- `viewport?: Rect` — explicit viewport in app pixels; defaults to the full app screen.
- `onClosed?: () => void` — called after runtime teardown and app destruction.

Plus `hooks`, `keyboard`, `keyboardTarget`, and `presentation` from the runtime options. `GameHandle` exposes `app`, `session`, `runtime`, and an idempotent `destroy()` that unmounts the runtime and calls `app.destroy({ removeView: true }, { children: true })`.

The `play` overload accepting a session is useful when a host wants to build the initial state before creating the application:

```ts
const session = createSession(rules, parseLevelText(text)); // may throw before app exists
const handle = await play(session, { presentation, container, hooks });
```

`play()` performs resize tracking when no explicit `viewport` is provided:

- For `resizeTo: window` (default), it listens to window `resize` and measures `innerWidth`/`innerHeight`.
- For an element target, it uses `clientWidth`/`clientHeight` plus a `ResizeObserver` (if available) and calls `app.resize()` so Pixi's renderer follows.
- For `null` (fixed app) it uses `app.screen.width/height`.
- If `viewport` is supplied, the runtime still gets an initial rectangle of that size, but `play()` installs no resize listeners; the host must call `setViewport`.

When the runtime closes (including via `destroy()`), the wrapper stops resize tracking, invokes the user's `closed` hook, then cleans up the app and calls `onClosed`. The app destruction is guarded to be idempotent, so calling `destroy()` after `quit()` is safe.

## Runtime state and controls

`GameRuntime` exposes:

- `session` — the underlying session.
- `state`, `status` — proxies for `session.state` and `session.status`.
- `inputEnabled` — true while a game action would be accepted right now (mounted, started, not busy, not closing, unsolved).
- `currentViewport` — read-only copy of the current viewport rectangle.
- `viewOf(entityId)` — live `EntityView` for an entity id, if present.
- `dispatch(action)`, `undo()`, `reset()` — start transitions and return the `Transition` or `null`.
- `mount()`, `unmount()`, `quit()`, `setViewport(rect)`.

### `mount()` and `unmount()`

`mount()` is idempotent: it builds the scene once, lays out the board, adds the root to the stage, attaches keyboard input (if enabled), and awaits `hooks.start`. Only after `start` completes (and the runtime hasn't begun closing) does `inputEnabled` become true. Calling `mount()` again returns the same promise; mounting after close resolves immediately.

`unmount()` tears the runtime down: it prevents new work, detaches input, cancels an active animation, destroys views/layers/overlays, removes the root, and runs `hooks.closed`. It is idempotent and returns a promise. It does not destroy the host stage; the host owns that. (The `play()` wrapper destroys its own app separately.)

### `quit()` versus `unmount()`

`quit()` is the player-facing quit request:

- prevents further actions/control,
- detaches input,
- cancels an in-flight animation,
- runs `hooks.quit` immediately,
- tears down and runs `hooks.closed`.

`unmount()` is the host-facing teardown and skips the `quit` hook. Both are idempotent and share a `closePromise`; if `unmount()` is requested while a `quit` hook is pending, it waits for the quit flow (so `closed` runs after `quit` finishes). Calling `quit()` after `unmount` returns the pending close promise; calling either after closed resolves immediately.

The distinction matters for navigation: `quit` is where a game might navigate away or record an intentional exit; `unmount` is cleanup when a host removes a scene.

### Control return values

`dispatch`, `undo`, and `reset` update the session synchronously and start the asynchronous runtime transition (`reconcile → animate → finalize → hooks`) without waiting. They return the transition object immediately (or `null`):

- `dispatch` returns `null` if the runtime cannot accept game actions or the session rejects/passes on the action.
- `undo` returns `null` if the runtime cannot be controlled or history is empty. `reset` returns `null` only if the runtime cannot be controlled; the session's reset always returns a transition, even if the state already equals the initial state.

If you need to know when animation and hooks finished, use hooks or poll `runtime.inputEnabled`. `quit()` and `unmount()` return promises that settle after teardown/closed hooks.

## Action locking and interruption in practice

The gating rules from [chapter 1](./01-execution-model.md) have concrete effects:

- While a transition is animating, its hooks are running, or a hook is awaiting, `inputEnabled` is false and `dispatch` returns `null`. Keyboard action keys do nothing. If an animator promise never resolves, action input stays locked indefinitely.
- Undo, reset, and quit are available while busy. Starting undo/reset calls `cancelAnimation()` (which calls `animator.cancel?.()`), increments the runtime generation, and starts the new transition. The superseded transition's remaining finalize/hooks are skipped.
- A slow async `transition` or `solved` hook also keeps `busy` true and locks actions until it completes. Keep hooks purposeful; doing heavy work in them directly delays play.
- Starting `quit()` while an animation is running cancels the animation and suppresses its pending transition/solved hooks before teardown.

If you write host code that calls `runtime.dispatch` in response to host events (buttons, gamepad, etc.), check the return value for `null`; don't assume the action was accepted. To prevent double actions, either rely on the runtime's `null` return or disable host controls while `!runtime.inputEnabled`.

## Keyboard input

`GameRuntime` attaches a `keydown` listener to `keyboardTarget` (default `window`) when `mount()` runs, unless `keyboard: false` was passed. The default keymap is:

```ts
const DEFAULT_ACTIONS = {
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
};
const DEFAULT_KEYMAP = {
  actions: DEFAULT_ACTIONS,
  undo: ["z", "Z"],
  reset: ["r", "R"],
  quit: ["q", "Q"],
};
```

`Presentation.keymap` accepts a partial keymap merged by `resolveKeymap`:

- `actions` entries are merged over defaults; existing keys can be overridden, new keys added.
- `undo`, `reset`, `quit`, if provided, **replace** their entire default lists (no merge).
- Keys are matched against `KeyboardEvent.key` exact values (case-sensitive; defaults include both lower and uppercase for letters).

Fixed event policy in the runtime's handler:

1. If the event is already `defaultPrevented`, ignored.
2. If the runtime is not mounted or is closing, ignored.
3. If `ctrlKey`, `metaKey`, or `altKey` is set, ignored (no modifier chords).
4. If the event target is an editable element (`input`, `textarea`, `select`, or contenteditable), ignored.
5. Quit keys are checked first, then undo, then reset; a match calls `preventDefault()` and triggers the control action (regardless of busy/solved, subject to runtime control availability).
6. Otherwise, if game actions are currently accepted (`canAct()`), an action key match calls `preventDefault()` and dispatches the action.
7. Unhandled keys and action keys while locked/not-ready are not prevented, allowing browser/typing behavior.

Repeated keydowns (auto-repeat) are accepted; there is no repeat suppression. Combined with animation locking, holding a direction repeats moves at the speed at which each transition/hook settles. There are no configurable input policy flags; a host that needs different behavior disables keyboard input and drives the runtime itself.

If multiple runtimes are mounted in one page, scope keyboard listeners with `keyboardTarget` to different elements or disable keyboard on all but the active one; otherwise both windows' listeners see `keydown`. For host-driven controls:

```ts
const runtime = new GameRuntime({ ..., keyboard: false });
button.addEventListener("click", () => {
  if (!runtime.dispatch("interact")) {
    // rejected or busy; optionally reflect disabled state using runtime.inputEnabled
  }
});
```

## Viewport and layout responsibilities

The host layout decision is separate from board scaling. With `GameRuntime`:

- Pass the board's area in stage-local pixels as `viewport`.
- On layout changes, compute a new `Rect` and call `setViewport(rect)`.
- Keep HUD, menus, and controls outside that rectangle; the runtime only draws the board background/board inside it.
- The board centers/scales within the viewport based on theme `fit`/`maxScale` ([chapter 6](./06-presentation-and-theme.md#board-layout-and-viewports)).

With `play()`:

- The app canvas fills `container` or the configured size; `#app`/container CSS should give it nonzero dimensions.
- If you want the board to occupy only a sub-region of the app, pass an explicit `viewport` and call `handle.runtime.setViewport()` yourself on layout changes; `play()` won't track resizes in that mode.
- If you provide `resizeTo` as an element, make sure it has a stable client size (CSS) and that `ResizeObserver` exists in the browser (modern browsers do); `play()` also listens to window resize for window targets.

`play()` creates its canvas with `app.canvas.style.display = "block"`. If you append it to a container with other children, canvas is appended last by `play()`; it doesn't wrap or position DOM for you.

## Multiple levels and sessions

A runtime drives one session/level. To move to another level:

- Either create a new `GameRuntime` (or call `play` again) with a new session and mount it, or
- Keep a session and use `reset()`/actions within the same level.

If you tear down the previous runtime, await `unmount()`/`destroy()`/`quit()` before removing its container or reusing the stage; pending animations/hooks should settle or be superseded cleanly. Host-level history/progression across levels is outside the per-level session; see [chapter 4](./04-sessions-and-history.md#common-misunderstandings).

## Testing runtimes

Runtime tests need a DOM/Pixi environment (jsdom with a canvas stub, or a browser test runner). Useful patterns:

- After `runtime.mount()` resolves, `runtime.inputEnabled` is true (unless `start` hook is async; then wait for input).
- Dispatch an action and check the immediate state/transition; wait for `inputEnabled` to become true again before asserting final view positions/alpha.
- Test that a rejected action returns `null` and doesn't lock input.
- Test interruption by starting a long/slow animator and dispatching undo/reset during it; assert the superseded transition's hooks don't run and the new after-state is applied.
- Test keyboard behavior with `keyboardTarget` set to a test element or `window`, dispatching `KeyboardEvent`s and checking prevented state/actions.

## Common pitfalls

- **Dispatching before `mount()` finishes or before `start` hook resolves.** Returns `null`; check `inputEnabled` or await mount.
- **Ignoring the `Transition`/`null` return.** A rejected or busy action is not an exception; host buttons should handle `null`.
- **Calling `runtime.dispatch` from inside a `transition` hook.** The runtime is still busy during hooks, so dispatch returns `null`. If a host needs to chain actions, schedule them after idle or via a state machine outside hooks.
- **Leaving a keyboard listener attached.** Use `runtime.unmount()`/`quit()` or `keyboard: false` with host input; multiple runtimes listening to window will both react.
- **Adding a `keydown` listener that conflicts with page shortcuts.** The runtime ignores modifier chords and editable targets, but action keys are plain letters/WASD; scope with `keyboardTarget` or disable keyboard to avoid pages scrolling/interacting while playing.
- **Forgetting `setViewport` with an explicit viewport.** The board may stay at the old size/position after layout changes.
- **Destroying the app before unmounting the runtime.** Use `handle.destroy()` or await `runtime.unmount()`/`quit()` before removing the stage; otherwise teardown touches destroyed containers.

## Summary

- Use `GameRuntime` with a host stage/viewport for integrated games; use `play()` for prototypes or full-screen mounting.
- Runtime controls split into action gating (mounted/ready/idle/unsolved) and control gating (mounted/not closing); undo/reset/quit cancel and supersede animations.
- `dispatch/undo/reset` return transitions immediately and run asynchronously; hooks signal completion.
- Keyboard policy is fixed: default keymap, merge actions/replace controls, ignore modifiers/editable targets, preventDefault on handled keys, accept repeats.
- Viewports and resize tracking belong to the host or `play()` depending on which entry point you use.

Next, [chapter 12](./12-hooks.md) examines lifecycle hooks in detail.
