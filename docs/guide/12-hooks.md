# 12. Lifecycle hooks

Hooks are the host's window into a runtime's lifecycle. They are how a game updates an external HUD, logs transitions, plays host animations, persists progress, or navigates away. This chapter covers every hook, its exact timing, async/error behavior, and the edge cases around interruption and teardown.

## The hook interface

```ts
interface GameContext<S> {
  session: Session<S>;
  runtime: GameRuntime<S>;
}

interface GameHooks<S> {
  start?(ctx: GameContext<S>): Awaitable<void>;
  transition?(transition: Transition<S>, ctx: GameContext<S>): Awaitable<void>;
  solved?(transition: Transition<S>, ctx: GameContext<S>): Awaitable<void>;
  quit?(ctx: GameContext<S>): Awaitable<void>;
  closed?(ctx: GameContext<S>): Awaitable<void>;
}
```

Hooks are optional and may return `Promise<void>` or be `async`. They are passed on `GameRuntimeOptions` (so `play()` accepts them via its options, and `mountWorkbench` accepts them for embedded gameplay).

The runtime runs hooks inside a wrapper that catches errors, logs them with `console.error("rigidity: <name> hook failed", error)`, and continues. That isolation means a failing `transition` hook does not block `solved` or teardown, and a failing `quit` hook does not prevent `closed`/cleanup.

## Hook order and timing

```text
mount():
  build scene, add root, attach keyboard
  await hooks.start
  ready = true (inputEnabled via canAct)

transition pipeline:
  reconcile / update overlays+layers(after, transition)
  await animator.play(transition)
  finalize (destroy removed, snap survivors, update overlays+layers(after, undefined))
  await hooks.transition(transition)
  if transition.kind === "step" && session.status === "solved":
    await hooks.solved(transition)
  busy = false

quit():
  begin closing (prevent actions, detach input, cancel animation)
  await hooks.quit
  destroy scene, stage detach...
  await hooks.closed

unmount():
  begin closing (prevent actions, detach input, cancel animation)
  destroy scene...
  await hooks.closed
```

The exact timing of each hook:

### `start(ctx)`

Runs after the board is built and attached to the host stage, after keyboard listeners are attached (if enabled), and before the runtime marks itself ready. `inputEnabled` is false during `start`; actions queued/attempted from inside `start` (e.g. `ctx.runtime.dispatch`) return `null`. Awaiting a promise in `start` delays input readiness and therefore delays the first game action. Use it to reveal host UI, initialize a HUD, focus something, or wait for a quick host-side readiness step. Do not use it for long asset loading; preload assets before mounting.

### `transition(transition, ctx)`

Runs after the animation has resolved and finalize has snapped the board, for every step, undo, and reset transition. It receives the full transition so it can inspect `kind`, `action`, `before`, `after`, and `deltas`. Typical uses:

- update host UI (score, turn counter, status text, move list) from the new state;
- log/analytics on actions;
- show a host-side message in response to a custom delta;
- persist state occasionally (though high frequency actions may make debouncing wise).

Because the board has finalized by this point, the UI sees the stable after-state. The runtime awaits this hook before clearing `busy`; actions remain locked until it settles. It is not called for rejected actions or after teardown has begun.

### `solved(transition, ctx)`

Runs after `transition` for a session that just became solved. The condition is specifically `transition.kind === "step"` and `session.status === "solved"`. It does not fire on undo or reset, even if an undo/reset lands on a solved state, because `kind` is not `"step"`. It runs once for a step that crosses into solved status; further game actions are refused while solved, so it won't fire again unless an undo/reset makes the level unsolved and a later step solves it again.

Typical uses: show a completion overlay, record completion, play a host celebration animation, prepare a "next level" action. The runtime does **not** automatically quit or unmount after solved; the player can still undo/reset/quit. If you show UI that should be dismissible, wire its buttons to `runtime.undo()`/`reset()`/`quit()` or host navigation as appropriate.

Nuance: if a level is solved, then the player repeats? dispatch is locked; the next way to become unsolved is undo/reset; undo/reset hook `transition` fires but not `solved`. If later the level is solved again by a step, `solved` fires again for that step. "Fires once per solving step", not once per session lifetime.

### `quit(ctx)`

Runs immediately when `quit()` is requested, after input/action gating is disabled and an active animation has been cancelled, but before the scene is destroyed. `ctx` has session and runtime; no transition is passed. Use it for navigation that should begin immediately (route change, hide host UI), or for recording an intentional quit. The runtime awaits `quit` before tearing down. `unmount()` does not run `quit`; it is the silent host teardown path.

While `quit` is pending, `closed` has not run and the scene may still exist (though input is off and animation stopped). A host `unmount()` called in this window waits for the quit flow to complete before running/waiting `closed`.

### `closed(ctx)`

Runs after input is detached, views/layers/overlays are destroyed, the root is removed from the stage, and cleanup is complete. It also runs on `unmount()`, not just on `quit()`. Use it for host resource cleanup, re-enabling a menu, or replacing a scene. In `play()`, the wrapper wraps `closed` so that after your hook (and after cleanup) it removes resize listeners, destroys the app, and calls `onClosed`. In the workbench, `closed` handling returns to the editor.

`closed` is awaited by teardown; calling `mount()` after closed resolves immediately (a closed runtime does not remount).

## Async hooks

All hooks are awaited one at a time in the order above. An async `transition` hook delays action readiness for its duration; during that time `inputEnabled` is false and keyboard action keys do nothing, but undo/reset/quit remain available (starting one supersedes the generation/clears pending work as described in chapter 11). An async `start` delays readiness; an async `quit` delays teardown/closed; an async `closed` delays the cleanup promise callers await.

Because errors are caught/logged, a rejected promise from a hook does not break the pipeline; the runtime continues after logging. Still, keep hooks purposeful: a hook that awaits an indefinite promise will keep the runtime busy (for transition/solved) or closing pending. If you need long-running work not related to gameplay, start it without awaiting or handle it host-side outside the hook.

For an uninterrupted transition, hooks run one at a time in the order above. However, because undo/reset can start while a transition or its hooks are pending, an older async `transition`/`solved` hook may still be unresolved when a new transition begins; the runtime does not abort the hook promise, and the old pipeline ignores its later stages via the generation check. Keep side effects in long async hooks tolerant of being superseded (or avoid long work in them). For ordinary host UI updates this is not a concern.

## Hooks, transitions, and state

A transition hook gets `transition.before`/`after` snapshots; `ctx.session.state` should equal `transition.after` at that point. If an undo/reset superseded another transition, hooks of the superseded one may have already run if they happened before the interruption; a new transition's hooks will run later. Specifically, if a step's `transition` hook is pending when the player triggers undo, the runtime still lets undo start; the old hook promise continues but the old runtime pipeline will not proceed to `solved` or further finalize due to generation checks. Do not rely on cleanup within a superseded hook for correctness.

`transition.deltas` are the ordered effects from the step or diff. Hooks are a good place to inspect them without altering animation (which has already completed): e.g. detecting a custom `"achievement"` delta or logging what kind of move occurred.

## Patterns

### HUD outside the board

Keep HUD DOM outside the canvas and update it from hooks:

```ts
const statusEl = document.getElementById("status")!;
const hooks: GameHooks<MyState> = {
  start() {
    statusEl.textContent = "Playing";
  },
  transition(transition, { session }) {
    statusEl.textContent =
      session.status === "solved" ? "Solved!" : `Turn ${session.historyLength}`;
    statusEl.dataset.kind = transition.kind;
  },
  solved() {
    statusEl.classList.add("celebrate");
  },
};
```

This decouples host UI from board internals; the session is available for state inspection, and the transition tells you why it changed.

### Completion overlay and next level

```ts
hooks: {
  solved(_transition, { runtime }) {
    showOverlay({
      onUndo: () => runtime.undo(),
      onNext: async () => {
        await runtime.quit(); // or unmount; run quit hook/navigation if needed
        await startLevel(nextLevel);
      },
    });
  },
  quit() {
    hideOverlay();
  },
}
```

If `onNext` awaits `quit()`, note that `quit` runs the `quit` hook (hideOverlay) and teardown; `closed` also runs. If the host instead calls `runtime.unmount()` for silent teardown, the `quit` hook is skipped, so don't put required navigation there unless using `quit()`.

### Navigating on quit

A host route may treat `quit` as "back to menu":

```ts
hooks: {
  quit(ctx) {
    ctx.runtime.unmount? // Don't call unmount inside quit; runtime does teardown after hook.
    navigate("/menu");
  },
}
```

Better: call `navigate` directly in `quit`; the runtime continues its teardown after the hook resolves. Or do navigation in `closed` after cleanup if you want the board gone first. Avoid calling `runtime.quit()` recursively inside hooks.

### Analytics / debugging

Log `transition.kind`, `action`, delta types, and session statuses in `transition`. For performance, don't stringify entire state snapshots in production.

## Common pitfalls

- **Treating `transition` as pre-animation.** It is post-finalize. Use views/layers/animator for in-animation work; use hooks for after-state host reactions.
- **Expecting `solved` on every transition once solved.** It only fires for a solving `step`, after that step's `transition` hook. Undo/reset don't call it, even if they land on a solved state.
- **Assuming hooks run concurrently or in parallel.** They are awaited sequentially. A slow `transition` hook delays the next action.
- **Doing long async work in hooks without intending to lock input.** `transition`/`solved` await blocks `busy`, so gameplay pauses until resolved. Launch background work without awaiting if it shouldn't block, or do it in host logic.
- **Relying on hooks during `unmount()`.** `quit` is skipped for silent unmount; only `closed` always runs at teardown. Use `closed` for unavoidable cleanup.
- **Mutating state or calling dispatch in hooks.** State mutation belongs to rules; dispatch during `transition`/`solved`/`quit` returns `null` because the runtime is busy/closing. Schedule follow-up actions after idle if truly needed.
- **Throwing from a hook and expecting teardown to stop.** Errors are caught and logged; the pipeline/teardown continues. If you need to signal host failure, handle it inside your hook/host code rather than throwing across the boundary.
- **Forgetting `play()`'s `onClosed` distinction.** `hooks.closed` runs while the runtime is still around before the app is destroyed; `onClosed` runs after app destruction. Use the former for runtime/host cleanup, the latter if you need to wait until Pixi app is gone.

## Summary

- Hooks: `start` before readiness, `transition` after each animated/finalized transition, `solved` after a solving step's transition hook, `quit` before teardown, `closed` after cleanup/teardown.
- All hooks are optional, sequential, awaitable, and their errors are logged in isolation.
- `solved` fires per solving step, not for undo/reset; `quit` is skipped by `unmount`; `closed` runs on both paths.
- Hooks are for host-side reactions after finalize; views/layers/animators handle what happens during animation.
- Keep hooks purposeful because transition/solved hooks hold the action lock while pending.

Next, [chapter 13](./13-workbench.md) covers the CodeMirror level workbench.
