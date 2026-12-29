# 12. Lifecycle hooks and presentation callbacks

Hooks are the host's window into a runtime's lifecycle. They update HUDs, log transitions, persist progress, or navigate away. Visual-only lifecycle work — entrance animations, solved celebration, exit animation — belongs in `Presentation.lifecycle`, so scenes and the workbench can reuse it without duplicating code.

## The hook interface

```ts
interface GameContext<S extends GameState, A> {
  session: Session<S, A>;
  runtime: GameRuntime<S, A>;
}

interface GameHooks<S extends GameState, A> {
  start?(ctx: GameContext<S, A>): Awaitable<void>;
  transition?(transition: Transition<S, A>, ctx: GameContext<S, A>): Awaitable<void>;
  solved?(transition: Transition<S, A>, ctx: GameContext<S, A>): Awaitable<void>;
  quit?(ctx: GameContext<S, A>): Awaitable<void>;
  closed?(ctx: GameContext<S, A>): Awaitable<void>;
}
```

Hooks are optional, may be synchronous or return a promise, and are passed on `GameRuntimeOptions` (and through `play()`'s options). `mountWorkbench` does not accept host hooks; its internal host hooks drive its status bar and return-to-editor flow.

The runtime wraps hooks so failures are logged with `console.error("rigidity: <name> hook failed", error)` and do not abort the pipeline. A failing `transition` hook still allows presentation `solved` and `hooks.solved`; a failing `quit` hook still tears down and runs `closed`.

## Presentation lifecycle callbacks

```ts
interface PresentationLifecycle<S extends GameState, A> {
  enter?(ctx: GameContext<S, A>): Awaitable<void>;
  solved?(ctx: GameContext<S, A>): Awaitable<void>;
  leave?(ctx: GameContext<S, A>): Awaitable<void>;
}
```

These callbacks belong to the game's `Presentation` and are shared by every host (scenes, `play`, workbench):

- `enter` — visual entrance after the scene is built, mounted, and input attached, before `hooks.start` and before input becomes ready. Also runs when a level runtime is mounted from a restored history.
- `solved` — solved presentation; runs after `hooks.transition` and before `hooks.solved`, and only for a `step` transition that leaves the session solved.
- `leave` — visual exit before teardown; runs on both `quit()` and `unmount()`.

Lifecycle failures are logged as `rigidity: presentation <name> failed` and isolated just like hooks.

## Exact ordering

```text
mount():
  build layers/visuals, compute projection, mount root, attach input
  await presentation.lifecycle.enter
  await hooks.start
  ready = true

transition pipeline:
  reconcile visuals/hosts/projection/layers (after state + transition)
  await animator.play(transition)
  cleanup (destroy removed hosts, update layers)
  await hooks.transition(transition)
  if transition.kind === "step" and session.status === "solved":
    await presentation.lifecycle.solved
    await hooks.solved(transition)
  busy = false

quit():
  begin closing (disable actions, detach input, cancel animation)
  start hooks.quit and presentation.lifecycle.leave
  await both
  destroy scene
  await hooks.closed

unmount():
  begin closing (disable actions, detach input, cancel animation)
  await presentation.lifecycle.leave
  destroy scene
  await hooks.closed
```

## Hook timing details

### `start(ctx)`

Runs after the scene is built, input is attached, and presentation `enter` has settled, before `inputEnabled` becomes true. Actions attempted inside `start` return `null`. Awaiting a promise delays readiness. Use it for host HUD initialization or readiness hints; preload assets before mounting rather than doing long loading in `start`.

### `transition(transition, ctx)`

Runs after animation and cleanup for every accepted `step`, `undo`, and `reset`. It receives the full transition (`kind`, `action` for steps, `before`, `after`, `deltas`) and context. Typical uses: update HUD text, analytics, score, host messages.

The runtime awaits it before proceeding; actions remain locked until it settles. It does not run for rejected actions or after teardown begins. Because presentation `solved` runs after this hook, a host can update solved-adjacent state here before a visual celebration begins, while `presentation.solved` is the place for board-level win animation.

### `solved(transition, ctx)`

Runs only when `transition.kind === "step"` and `session.status === "solved"`, after `hooks.transition` and after `presentation.lifecycle.solved` finishes. It does not fire for undo or reset even if those land on a solved state. It fires again if a later step re-solves after an undo or reset.

Use it for host analytics, unlocking a next-level button, or navigating away. The runtime does not automatically quit; the player can still undo, reset, or quit. In a scene host, calling `ctx.runtime.quit()` from `solved` is a common choice after the win presentation.

### `quit(ctx)`

`quit()` cancels any active transition and disables input, then invokes `hooks.quit` and `presentation.lifecycle.leave` concurrently. Both are awaited before the scene is destroyed. `ctx` has session and runtime; no transition is passed. Use `quit` for host-side leaving work (navigation, audio, persistence) and `leave` for visual exit animation.

`unmount()` is the silent host teardown path; it runs `leave` and `closed` without `quit`.

### `closed(ctx)`

Runs after input is detached, visuals and layers are destroyed, and the runtime root is removed from the stage. It runs for both `quit()` and `unmount()`. Use it for host cleanup, re-enabling a menu, or replacing a scene.

In `play()`, the wrapper composes `closed` so that after the caller's hook it stops resize tracking, destroys the app, and calls `onClosed`. In the workbench, the internal `closed` hook returns to the editor.

## Async behavior and supersession

Hooks and lifecycle callbacks are awaited. An async `transition` hook, presentation `solved`, or `solved` hook keeps `inputEnabled` false and delays idle. An async `start` delays readiness. Async `quit` and `leave` delay teardown; async `closed` delays the promise returned by `quit()`, `unmount()`, or `destroy()`.

Undo or reset can start while an earlier async transition or hook is pending. The runtime increments its generation, cancels animation, and ignores the older pipeline's later stages. A pending hook promise is not forcibly aborted; its side effects after the await may still occur, so keep long async callbacks tolerant of supersession or avoid long work in them.

Errors from hooks and lifecycle are caught and logged; they do not stop subsequent stages. A callback that awaits forever will keep the runtime busy or closing indefinitely, which is a bug in the callback rather than a framework pause mechanism.

## Patterns

### HUD outside the board

```ts
const statusEl = document.getElementById("status")!;
const hooks: GameHooks<MyState, MyAction> = {
  start() {
    statusEl.textContent = "Playing";
  },
  transition(transition, { session }) {
    statusEl.textContent =
      session.status === "solved" ? "Solved!" : `Turn ${session.historyLength}`;
  },
  solved() {
    console.log("Solved!");
  },
  quit() {
    statusEl.textContent = "Closing…";
  },
  closed() {
    statusEl.textContent = "Closed";
  },
};
```

### Shared visual animation in lifecycle

A game can put entrance, win, and exit animations in its `Presentation`:

```ts
const presentation: Presentation<MyState, MyAction> = {
  // ...
  lifecycle: {
    enter({ runtime }) {
      animateEntrance(runtime);
    },
    async solved({ runtime }) {
      await animateWin(runtime);
    },
    async leave({ runtime }) {
      await animateExit(runtime);
    },
  },
};
```

Use `runtime.entity(entity.id)` to reach visual handles. Host hooks then concentrate on status, audio, navigation, and data.

## Common pitfalls

- **Doing board animation in a hook that should be presentation lifecycle.** Scene and workbench hosts would duplicate it; put visual enter/solved/leave in `Presentation.lifecycle`.
- **Expecting `solved` to run after solved presentation ordering is reversed.** The order is transition hook → presentation solved → solved hook.
- **Thinking `solved` fires on undo/reset.** It requires a step transition into solved status.
- **Expecting `closed` before scene destruction.** It runs after destruction; the context and session are still available, but visuals are gone.
- **Ignoring async duration.** Slow hooks keep actions locked or delay teardown; keep them purposeful.
