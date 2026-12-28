/** Explicit keyboard bindings supplied by a presentation. There are no defaults. */
export interface InputBindings<A> {
  /** `KeyboardEvent.key` values mapped to typed game actions. */
  actions?: Record<string, A>;
  /** Keys that trigger `undo()`. */
  undo?: readonly string[];
  /** Keys that trigger `reset()`. */
  reset?: readonly string[];
  /** Keys that trigger `quit()`. */
  quit?: readonly string[];
}

/** True when keyboard input should be ignored because a text field has focus. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}
