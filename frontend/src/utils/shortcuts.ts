export interface KeyEventLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey?: boolean;
}

export type AppShortcut = "save" | "send" | null;

/**
 * Matches global editor keyboard shortcuts:
 * - Ctrl/Cmd+S -> "save"
 * - Ctrl/Cmd+Enter -> "send"
 */
export function matchAppShortcut(event: KeyEventLike): AppShortcut {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) {
    return null;
  }

  const key = event.key.toLowerCase();
  if (key === "s") {
    return "save";
  }
  if (key === "enter") {
    return "send";
  }
  return null;
}
