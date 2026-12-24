import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_THEME,
  LEGACY_THEME_STORAGE_KEY,
  THEME_STORAGE_KEY,
  normalizeTheme,
  readCachedTheme,
  toggleTheme,
  writeCachedTheme,
} from "./theme.ts";

describe("theme", () => {
  it("normalizes supported theme strings case-insensitively and falls back to dark", () => {
    assert.equal(normalizeTheme("dark"), "dark");
    assert.equal(normalizeTheme("light"), "light");
    assert.equal(normalizeTheme("  LIGHT  "), "light");
    assert.equal(normalizeTheme("DaRk"), "dark");
    assert.equal(normalizeTheme(""), DEFAULT_THEME);
    assert.equal(normalizeTheme("solarized"), DEFAULT_THEME);
    assert.equal(normalizeTheme(null), DEFAULT_THEME);
    assert.equal(normalizeTheme(undefined), DEFAULT_THEME);
    assert.equal(normalizeTheme(123), DEFAULT_THEME);
  });

  it("toggles cleanly between dark and light", () => {
    assert.equal(toggleTheme("dark"), "light");
    assert.equal(toggleTheme("light"), "dark");
  });

  it("reads and writes cached themes safely via storage", () => {
    const store = new Map();
    const fakeStorage = {
      getItem(key) {
        return store.has(key) ? store.get(key) : null;
      },
      setItem(key, value) {
        store.set(key, value);
      },
    };

    assert.equal(readCachedTheme(fakeStorage), DEFAULT_THEME);

    writeCachedTheme("light", fakeStorage);
    assert.equal(store.get(THEME_STORAGE_KEY), "light");
    assert.equal(readCachedTheme(fakeStorage), "light");

    writeCachedTheme("dark", fakeStorage);
    assert.equal(readCachedTheme(fakeStorage), "dark");

    // Corrupt values in storage normalize back to default.
    store.set(THEME_STORAGE_KEY, "invalid-value");
    assert.equal(readCachedTheme(fakeStorage), DEFAULT_THEME);

    // Falls back to legacy request-monkey:theme key when new key is unset.
    store.clear();
    store.set(LEGACY_THEME_STORAGE_KEY, "light");
    assert.equal(readCachedTheme(fakeStorage), "light");
  });

  it("handles missing or throwing storage gracefully", () => {
    assert.equal(readCachedTheme(null), DEFAULT_THEME);
    assert.doesNotThrow(() => writeCachedTheme("light", null));

    const throwingStorage = {
      getItem() {
        throw new Error("storage blocked");
      },
      setItem() {
        throw new Error("storage blocked");
      },
    };

    assert.equal(readCachedTheme(throwingStorage), DEFAULT_THEME);
    assert.doesNotThrow(() => writeCachedTheme("light", throwingStorage));
  });
});
