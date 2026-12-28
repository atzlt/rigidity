/** Fully resolved keyboard bindings used by `GameRuntime`. */
export interface Keymap {
  /** KeyboardEvent.key → action string. */
  /** `KeyboardEvent.key` values mapped to action names. */
  actions: Record<string, string>;
  /** Keys that trigger `undo()`. */
  undo: string[];
  /** Keys that trigger `reset()`. */
  reset: string[];
  /** Keys that trigger `quit()`. */
  quit: string[];
}

/** Partial keymap supplied in a `Presentation`; omitted entries keep defaults. */
export interface KeymapInput {
  /** Extra or overriding action bindings merged over the defaults. */
  actions?: Record<string, string>;
  /** Replacement undo keys. */
  undo?: string[];
  /** Replacement reset keys. */
  reset?: string[];
  /** Replacement quit keys. */
  quit?: string[];
}

/** Default action bindings: arrows/WASD to the four grid directions. */
export const DEFAULT_ACTIONS: Readonly<Record<string, string>> = {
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

/** Default keymap: directional actions, `z` undo, `r` reset, `q` quit. */
export const DEFAULT_KEYMAP: Readonly<Keymap> = {
  actions: { ...DEFAULT_ACTIONS },
  undo: ["z", "Z"],
  reset: ["r", "R"],
  quit: ["q", "Q"],
};

/** Resolves a partial keymap over the framework defaults. */
export function resolveKeymap(input?: KeymapInput): Keymap {
  return {
    actions: { ...DEFAULT_ACTIONS, ...input?.actions },
    undo: input?.undo ? [...input.undo] : [...DEFAULT_KEYMAP.undo],
    reset: input?.reset ? [...input.reset] : [...DEFAULT_KEYMAP.reset],
    quit: input?.quit ? [...input.quit] : [...DEFAULT_KEYMAP.quit],
  };
}

/** True when keyboard input should be ignored because a text field has focus. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}
