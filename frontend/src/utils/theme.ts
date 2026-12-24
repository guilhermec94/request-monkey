export type ThemeMode = "dark" | "light";

export const DEFAULT_THEME: ThemeMode = "dark";
export const THEME_STORAGE_KEY = "rogue-monkey:theme";
export const LEGACY_THEME_STORAGE_KEY = "request-monkey:theme";

export function normalizeTheme(value: unknown): ThemeMode {
  if (typeof value !== "string") {
    return DEFAULT_THEME;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === "light") {
    return "light";
  }
  if (normalized === "dark") {
    return "dark";
  }
  return DEFAULT_THEME;
}

export function toggleTheme(current: ThemeMode): ThemeMode {
  return current === "dark" ? "light" : "dark";
}

interface StorageReader {
  getItem(key: string): string | null;
}

interface StorageWriter {
  setItem(key: string, value: string): void;
}

export function readCachedTheme(
  storage?: StorageReader | null
): ThemeMode {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    if (!target) {
      return DEFAULT_THEME;
    }
    const stored =
      target.getItem(THEME_STORAGE_KEY) ??
      target.getItem(LEGACY_THEME_STORAGE_KEY);
    return normalizeTheme(stored);
  } catch {
    return DEFAULT_THEME;
  }
}

export function writeCachedTheme(
  theme: ThemeMode,
  storage?: StorageWriter | null
): void {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    if (!target) {
      return;
    }
    target.setItem(THEME_STORAGE_KEY, normalizeTheme(theme));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

export function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === "undefined") {
    return;
  }
  const normalized = normalizeTheme(theme);
  document.documentElement.setAttribute("data-theme", normalized);
  document.documentElement.style.colorScheme = normalized;
}
