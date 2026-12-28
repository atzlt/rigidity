# 1. How a game runs a turn

The goal of this chapter is to give you a complete mental model of one action. Once you can hold the whole sequence in your head, every other chapter is a detailed look at one link in the chain.

We will follow one accepted action from a key press to a settled board, then look at the rejection path, interruption, and the reasoning behind Rigidity's flat delta model.

## The cast

Five kinds of values move through a turn:

| Value                          | Produced by                                                           | Consumed by                             |
| ------------------------------ | --------------------------------------------------------------------- | --------------------------------------- |
| **State** `S`                  | The host/parser builds the initial state; `Rules.step` mutates drafts | `Session`, views/layers, hooks.         |
| **Delta**                      | `Rules.step`; `Session` for undo/reset                                | Animator, hooks.                        |
| **Transition** `Transition<S>` | `Session.dispatch`, `undo`, `reset`                                   | `GameRuntime`, animator, hooks.         |
| **Presentation**               | The host/game author                                                  | `GameRuntime`, views, layers, animator. |
| **Transition result**          | `Animator.play` resolves, views snap                                  | Runtime gating, hooks.                  |

A state is plain data: a map, entities, and any game-specific fields. A delta is a tagged plain object describing one effect. A transition packages one accepted change. A presentation defines how the runtime draws and animates it.

## A step, in slow motion

Suppose a player presses the right arrow and the game has a push-puzzle rule. The call path is:

```text
keydown "ArrowRight"
  → runtime.handleKeyDown reads keymap.actions["ArrowRight"] → "right"
  → runtime.dispatch("right")
      → session.dispatch("right")
          → draft = clone(current)
          → deltas = rules.step(draft, "right")
          → if deltas === null: discard, return null
          → history.push(current); current = draft
          → solved = rules.isSolved(draft)
          → return Transition { kind: "step", action: "right", before, after, deltas }
      → runtime.runTransition(transition) starts
```

Inside `step`, the rule has full freedom over the draft, but it must obey one contract:

- If it returns `null`, nothing changes in the session.
- If it returns an array (even an empty one), the draft is accepted and its ordered deltas are the animation script.

The returned deltas are not a diff. They are the rule's explicit description of what happened. For a simple move that might be one `transition` delta; for a push it might be two, in the order the rule wants them presented. Two different actions can reach the same end state while returning different deltas, and that is a feature: animation can express _how_ the state changed, not only _that_ it changed.

For `undo` and `reset`, there is no rule action, so the session computes deltas by diffing the before and after states. That difference is covered in [chapter 4](./04-sessions-and-history.md); for now the key point is that undo and reset produce ordinary transitions entering the same runtime pipeline.

## The runtime's four phases

Once a transition exists, `GameRuntime` applies it in this order:

### 1. Reconcile

The runtime matches existing views to entities by `id`, using `transition.before` and `transition.after`:

- An entity only in `after` gets a newly created view at its after-state position.
- An entity in both states keeps its view. `view.update(entity, after, transition)` is called with after-state props, but its container **keeps its before position**. This is what gives the animator a starting point for movement.
- An entity only in `before` keeps its view alive temporarily. It will fade out and be destroyed at finalize.
- If an entity kept the same id but changed `type`, the old view is destroyed and a new view is created from the new type's definition.
- Overlays and layers are updated with `(afterState, transition)`.

Why update after-state props before animating? Because views are supposed to derive their canonical appearance from `(entity, state)`. A sprite's texture, tint, visibility, or a custom drawing should reflect the new state immediately. Only spatial/tweened properties are then driven backwards to their before values by the animator.

### 2. Animate

The runtime calls `animator.play(transition)` and awaits its promise. The animator receives the whole transition: `kind`, `action`, `before`, `after`, and `deltas`. The default animator builds a GSAP timeline from the deltas; a custom animator can do anything asynchronous as long as it resolves its promise when finished or cancelled.

### 3. Finalize

After the animator settles, the runtime:

1. Destroys views for entities removed from the after state.
2. Snaps every surviving view to its after-state position and props by calling `view.update(entity, after, undefined)` and placing the container at the entity's cell.
3. Calls overlays and layers with `(afterState, undefined)`.

Movement for a `step` is animated only from emitted deltas. If a rule changes an entity's `pos` but forgets to emit a matching delta, the entity snaps at finalize rather than animating. Conversely, if a tween or a custom view leaves a display object somewhere strange, finalize restores the canonical state through `update`.

### 4. Run hooks

Finally the runtime calls `hooks.transition(transition, context)`. If the transition was a `step` whose session state is now solved, it then calls `hooks.solved(transition, context)`. Hooks may be async; while they run, the transition is still busy and game actions remain locked.

The full sequence, with input gating, looks like this:

```text
action accepted (canAct)
  ├─ reconcile views / update overlays+layers(after, transition)
  ├─ await animator.play(transition)
  ├─ finalize: destroy removed, snap surviving, update overlays+layers(after, undefined)
  ├─ await hooks.transition(transition)
  ├─ if solved step: await hooks.solved(transition)
  └─ busy = false → next action can be accepted
```

## The stability contract

The pipeline rests on one rule for view authors:

> **`view.update(entity, state)` must be able to reproduce the canonical look of a view from the current state.**

The default animator and custom animations are temporary deviations from that look. Finalize calls `update` again with the after state, so anything the view owns that `update` sets is restored. This is why:

- A view that scales a container during a custom effect must reset that scale in `update`.
- A sprite view re-applies texture, anchor, alpha, tint, size, and visibility on every `update`.
- A view that manages `container.alpha` itself sets `preserveAlpha: true`; otherwise the runtime resets alpha to `1` on mount and snap as a safety default for tweenable views.
- A view that leaves `managed: true` (the default) lets the runtime place the container and compute its z-index; `update` doesn't need to set `position`.

You can still break the contract deliberately for a custom view, but then you are responsible for restoration yourself. The runtime cannot infer which display objects correspond to which state fields.

## Rejection, locking, and interruption

Not every key press becomes a transition. `runtime.dispatch(action)` returns `null` without calling the session when any of these are true:

- the runtime is not mounted or `start` has not finished;
- a transition, its animation, or its hooks are still running (`busy`);
- the runtime is closing;
- the session is already solved.

Inside the session, `dispatch` also returns `null` when the rules reject the action or the level is solved. In that case no history is recorded and nothing is animated.

Two different permission checks matter:

| Capability                                | Requires                                             |
| ----------------------------------------- | ---------------------------------------------------- |
| **Game action** (`dispatch`, action keys) | Mounted, started, idle, not closing, level unsolved. |
| **Control** (`undo`, `reset`, `quit`)     | Mounted, not closing.                                |

The control gate is deliberately weaker. A player can always undo, reset, or quit while a transition is animating or while a hook is pending. Starting an undo or reset while a transition is active:

1. increments the runtime's transition generation;
2. calls `animator.cancel?.()`, which should kill in-flight work and resolve the old `play()` promise;
3. starts a new transition immediately.

The old transition checks the generation after every awaited point and returns early, skipping its remaining finalize and hooks. The new transition reconciles and eventually finalizes against its own after state. This is why an animator's `cancel()` **must** resolve its pending promise: if it never settles, the old async function stays parked forever, although the new transition can still proceed.

A promise from `play()` that never resolves has a different effect: game actions remain locked forever because `busy` never clears. Undo, reset, and quit still work, so a player is not trapped on the board, but ordinary moves stop. Treat a stuck animator promise as a bug, not a pause mechanism.

Quit is slightly different from undo/reset: it prevents new work, detaches input, cancels an active animation, runs `hooks.quit`, destroys the scene, and then runs `hooks.closed`. Pending transition/solved hooks from the cancelled animation are suppressed by the generation/closing check.

## What is a `Transition` used for?

A transition is both a state record and an animation request:

- **State record:** `before` and `after` are complete snapshots. A view or layer can inspect both, and tests can compare them directly.
- **Animation request:** `deltas` carries the ordered effects from this action, or the diff-derived effects for undo/reset.
- **Event payload:** hooks receive the transition so a host HUD or analytics layer can react without polling session state.
- **History entry:** the session returns the same shape for `step`, `undo`, and `reset`, so callers and the runtime need no special cases beyond `kind`.

Undo and reset are not separate visual event types. They are transitions with `kind: "undo" | "reset"` and ordinary deltas. A custom animator can branch on `kind` when it wants different animation, but the rest of the pipeline treats them uniformly.

## Why flat, terminal deltas?

Many animation systems model motion as a tree or graph: sequences, groups that run in parallel, delays, reusable sub-templates, and nodes that expand into child effects. Rigidity deliberately does not include such a **non-terminal motion model**. A delta is a terminal description of an effect; it does not contain child motions. Ordering is expressed by array order, and choreography is composed in the animator.

This is a tradeoff. On one side, a motion tree could make complex multi-stage effects expressible in rules and reusable across games. On the other side, the framework would need to define:

- traversal and expansion rules (what is a node, how are children flattened, when is a tree evaluated?);
- serialization and validation of authored motion trees;
- how cancellation and interruption cut through nested effects;
- how authored motions interact with undo and reset, whose transitions are derived by diffing state rather than written by a rule;
- an extension contract for custom motion nodes and their renderers.

For a framework whose core value is "rules are pure state transitions and sessions are easy to test", those concepts are a lot of surface area. Instead, Rigidity keeps rules as ordinary TypeScript functions that can share helper functions and build delta arrays, and puts composition where it is already expressive: the presentation layer. Games can add a domain-specific motion compiler on top of deltas if they want one; the output is still an ordered `Delta[]`, so `Session` and `GameRuntime` need no changes.

A similar philosophy applies to rule organization. Rigidity's `Rules` is a single object with `step` and `isSolved` (plus optional `clone`). Splitting a large rule set into modules is normal TypeScript code organization inside those functions; the framework does not prescribe a rule-set class hierarchy. This keeps the core small and lets a game choose its own decomposition.

## Invariants and consequences

A few consequences follow from the model and recur throughout the guide:

- **State must be plain, cloneable data.** No display objects, DOM, or functions; rules see only a draft.
- **Entity ids are stable within a session.** Views match entities by id; deleting and re-adding an entity creates a new identity. Games that keep entities for a whole level can hide them through views instead.
- **Map geometry is static after mount.** Board size and walkability are drawn once; rules may read `map` but mid-level growth/shrink is not a supported geometry update.
- **Only solved or unsolved.** There is no loss state. A game that wants failure can model it as an unsolved condition or host interaction; the session status stays two-valued.
- **History is per-session and unbounded.** A session is one level's history. Host-level progression or cross-level undo belongs outside.
- **Rules emit deltas; the runtime never invents state changes.** Presentation reads state and transitions but does not mutate `session.state`.
- **The host owns the environment.** `GameRuntime` mounts into a host stage; `play()` is a convenience wrapper, not a full game framework.

## Try it yourself

With the tutorial project running, temporarily change the theme's `timing.move` to `0` and make a move. Even with zero-duration motion, the transition still goes through reconcile, `play()` (which resolves immediately when its timeline length is zero), finalize, and hooks. Nothing is skipped semantically; only visible tweening disappears.

Then make a rejected action: try pushing a box into a wall. Confirm that no status change, history entry, or hook call occurs. The rejection happens before a transition exists.

## Where to next

You now have the complete lifecycle. [Chapter 2](./02-rules-and-state.md) goes into the state and rule side in detail; if you would rather study presentation first, jump to [chapter 6](./06-presentation-and-theme.md).
