/**
 * Maps keyboard keys to game actions and runtime controls. No keys are bound
 * by default. Keys are matched against `KeyboardEvent.key` exactly, so `"w"`
 * and `"W"` are separate bindings. Action keys dispatch only while the runtime
 * accepts game actions; undo, reset, and quit remain available during an
 * animation so they can interrupt it.
 *
 * Events from text fields, with modifier keys, or already handled by another
 * listener are ignored. Matching control keys are checked in quit, undo, then
 * reset order.
 *
 * @see Presentation.input
 * @see InputBindings.actions
 * @see GameRuntime
 *
 * @example
 * import type { Direction } from "@atzlt/rigidity/core";
 * import type { InputBindings } from "@atzlt/rigidity/pixi";
 *
 * const input: InputBindings<Direction> = {
 *   actions: {
 *     ArrowLeft: "left",
 *     ArrowRight: "right",
 *     w: "up",
 *     a: "left",
 *   },
 *   undo: ["z", "Z"],
 *   reset: ["r", "R"],
 *   quit: ["q", "Q"],
 * };
 */
export interface InputBindings<A> {
  /** `KeyboardEvent.key` values mapped to typed actions; action keys only dispatch while the runtime accepts game actions (`inputEnabled`). */
  actions?: Record<string, A>;
  /** Keys that call `undo()`. Undo remains available while mounted and not closing, even during animations. */
  undo?: readonly string[];
  /** Keys that call `reset()`. Reset remains available while mounted and not closing, even during animations. */
  reset?: readonly string[];
  /** Keys that call `quit()`. */
  quit?: readonly string[];
}

/** @internal Runtime keyboard-event filter. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}
