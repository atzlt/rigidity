export interface Keymap {
  /** KeyboardEvent.key → action string. */
  actions: Record<string, string>;
  undo: string[];
  reset: string[];
  quit: string[];
}

export interface KeymapInput {
  actions?: Record<string, string>;
  undo?: string[];
  reset?: string[];
  quit?: string[];
}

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

export const DEFAULT_KEYMAP: Readonly<Keymap> = {
  actions: { ...DEFAULT_ACTIONS },
  undo: ["z", "Z"],
  reset: ["r", "R"],
  quit: ["q", "Q"],
};

/** Merges a partial keymap over the framework defaults. */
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
