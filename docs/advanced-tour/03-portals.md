# 3. Portals, global undo, and local reset

The rules in `examples/advanced/rules.ts` only handle one room at a time. An ordinary move changes the player’s position and returns a `transition` delta for the slide and the background color tween. Stepping onto a portal adds a `portal` delta naming the destination level:

```ts
player.pos = target;
const deltas: Delta[] = [{ type: "transition", id: player.id, to: { pos: target } }];

const portal = entitiesOfType(draft, "portal").find((entity) => samePos(entity.pos, target));
if (portal) {
  const portalDelta: PortalDelta = { type: "portal", id: player.id, toLevel: portal.toLevel };
  deltas.push(portalDelta);
}
return deltas;
```

That is all the rules do at a portal. They leave the current level, report the destination, and let the runtime animate the player sliding onto the portal cell. The host game decides what happens next.

## Each level keeps its own history

A session records an array of state snapshots. The first state is the level's initial state, the last is current, and earlier states can be restored with undo. Reset appends the initial state; undo removes the current state. The rules are stored separately from this history.

`examples/advanced/game.ts` exports the plain `game` definition and an `AdvancedGame` controller. The controller keeps the current runtime handle, the active level id, and one stack of portal checkpoints:

```ts
interface PortalCheckpoint {
  levelId: number;
  history: SessionHistory<LevelState>;
}

export class AdvancedGame {
  private handle: GameHandle<LevelState, AdvancedAction> | null = null;
  private levelId = 0;
  private readonly portalHistory: PortalCheckpoint[] = [];
  private switching = false;
  private disposed = false;
  private generation = 0;
  private task: Promise<void> | null = null;
```

Moves go straight to the active level runtime. Its own session records them, so the host does not keep a snapshot for every move. If the accepted step includes a `portal` delta, the host marks the controller as switching at once:

```ts
move(action: AdvancedAction): void {
  if (!this.handle || this.switching || this.disposed) return;
  const transition = this.handle.runtime.dispatch(action);
  if (!transition) return;

  const portal = transition.deltas.find((delta) => delta.type === "portal");
  if (portal && typeof portal.toLevel === "number") {
    this.switching = true;
  }
}

undo(): void {
  if (!this.handle || this.switching || this.disposed) return;
  if (this.handle.session.canUndo) {
    this.handle.runtime.undo();
    return;
  }
  const checkpoint = this.portalHistory.pop();
  if (!checkpoint) return;
  this.switching = true;
  this.switchTo(checkpoint.levelId, checkpoint.history, game);
}

reset(): void {
  if (!this.handle || this.switching || this.disposed) return;
  this.handle.runtime.reset();
}
```

`switching` is the host’s level-switch lock. It is set as soon as the portal step is accepted, or when undo starts restoring a previous checkpoint, and it stays set while the old runtime finishes and the next one mounts. Every host control checks it before touching the active runtime. A portal move is therefore atomic: pressing reset or undo while the player is sliding onto the portal is ignored, so no reset entry can be inserted after the portal step and no undo can pull the player back off the portal cell. Once the crossing finishes, the lock is released and the new room accepts controls.

The host passes a transition hook to each level runtime. When the slide has finished and the hook sees the `portal` delta, it clones the active session’s history—minus the final portal step—and saves it with the level id, then schedules the level change:

```ts
private hooksFor(generation: number): GameHooks<LevelState, AdvancedAction> {
  return {
    transition: (transition, ctx) => {
      if (this.disposed || generation !== this.generation) return;
      const portal = transition.deltas.find((delta) => delta.type === "portal");
      if (!portal || typeof portal.toLevel !== "number") return;

      // Discard the step onto the portal: restoring this room puts the
      // player back at the state before that crossing.
      this.portalHistory.push({
        levelId: this.levelId,
        history: cloneDeep(ctx.session.history.slice(0, -1)),
      });
      const target = portal.toLevel;
      setTimeout(() => {
        if (this.disposed || generation !== this.generation) return;
        this.switchTo(target, [createLevelState(target)], game);
      }, 0);
    },
  };
}
```

The portal hook runs after the portal step has been applied, so the live session’s last entry is the player standing on the portal cell. The host discards that final entry before cloning: returning to the room should put the player back in the state before stepping onto the portal, not on the portal cell. The checkpoint’s last entry is therefore the state before the crossing, and its earlier entries are the moves that led there. Cloning gives the host an independent array; later changes to the live session cannot alter the checkpoint.

`switchTo` runs `enterLevel`, which tears down the current runtime before mounting the next one:

```ts
private async enterLevel(
  levelId: number,
  history: SessionHistory<LevelState>,
  definition: Game<LevelState, AdvancedAction>,
): Promise<void> {
  const generation = ++this.generation;
  const previous = this.handle;
  this.handle = null;
  if (previous) await previous.destroy();
  if (this.disposed || generation !== this.generation) return;

  const handle = await play(definition, history[0], {
    container: this.options.container,
    resizeTo: this.options.container,
    history,
    background: 0x0b1220,
    keyboard: false,
    hooks: this.hooksFor(generation),
  });
  this.handle = handle;
  this.levelId = levelId;
  this.switching = false;
  this.options.onLevel?.(levelId);
}
```

The second argument to `play` is the initial state, and `history` supplies the full array from that initial state to the current state. When `history` is present, the runtime builds its session with `restoreSession(game.rules, history)`, which clones each snapshot, keeps the last one as the current state, keeps the earlier ones available to undo, and recomputes solved status. A fresh room passes a one-element history containing its initial state. The rules object is shared and never cloned.

Let’s trace one crossing. The old runtime finishes the player’s slide and runs the host’s transition hook. The hook saves room 1’s history and starts a switch. `previous.destroy()` runs the old presentation’s `leave` lifecycle and destroys its scene and Pixi application. Only then does a fresh `play` mount room 2 from its initial state, run its `enter` lifecycle, and report the new level through `onLevel`. The generation counter guards against stale async work; a later switch or quit invalidates an older one.

## Undo and reset

The host’s undo first uses the active session’s own history. Only when that history has no earlier state does it pop a portal checkpoint and restore the previous room:

```ts
undo(): void {
  if (!this.handle || this.switching || this.disposed) return;

  if (this.handle.session.canUndo) {
    this.handle.runtime.undo();
    return;
  }

  const checkpoint = this.portalHistory.pop();
  if (!checkpoint) return;
  this.switching = true;
  this.switchTo(checkpoint.levelId, checkpoint.history, game);
}
```

Undo within a room runs in place: the runtime is not destroyed and the board does not flicker. Undoing past the first state of a room crosses back through the portal and restores the saved history of the previous room. That restored runtime receives the saved history with its current state and earlier states intact, so the next undo continues through the previous room’s local history. It mounts through the same `game` definition as any other room, so the restored room plays its entrance animation too.

Reset delegates to the active runtime, so it restores this room's initial state without changing portal checkpoints:

```ts
reset(): void {
  if (!this.handle || this.switching || this.disposed) return;
  this.handle.runtime.reset();
}
```

The session appends a clone of its initial state to its history, so reset runs in place and is immediately undoable. For one room, the sequence is:

```text
L1 initial state
L1 before portal
L1 before portal, L2 initial state
L1 before portal, L2 modified state
reset  → L1 before portal, L2 initial state (the modified state is still the last undone state)
undo   → L1 before portal, L2 modified state
undo   → L1 before portal, L2 initial state
undo   → L1 before portal
reset  → L1 initial state
```

At the last step, the second undo has exhausted room 2’s local history and restored room 1 at the portal checkpoint; the reset then resets room 1 in place. Reset never affects another room.

`isSolved` returns `false` for this example; it is a playground for portals and layers rather than a scored puzzle, so every move remains available.
