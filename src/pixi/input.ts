/**
 * Explicit keyboard bindings owned by a presentation. No keys are bound
 * implicitly, and keys are matched against `KeyboardEvent.key` exactly.
 *
 * This type only supplies bindings; the runtime applies a fixed event policy.
 * Events that are already `defaultPrevented`, come from editable targets
 * (`input`, `textarea`, `select`, contenteditable), or carry `ctrlKey`,
 * `metaKey`, or `altKey` are ignored. Auto-repeated keydowns are accepted.
 * Quit keys are checked before undo keys, then reset keys; a matching control
 * key calls `preventDefault()` and starts the control action. Otherwise an
 * action key calls `preventDefault()` and dispatches only while the runtime
 * accepts game actions (`inputEnabled`); action keys while locked or unbound
 * keys are not prevented.
 *
 * Undo, reset, and quit remain available while mounted and not closing, even
 * during a running transition, so they can interrupt animations. Action keys
 * wait until the transition and its hooks have settled.
 *
 * @example
 * import type { InputBindings } from "rigidity/pixi";
 *
 * const input: InputBindings<MyAction> = {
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

/** True when `target` is an `input`, `textarea`, `select`, or contenteditable element, in which case runtime keyboard handling ignores the event. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}
