import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchAppShortcut } from "./shortcuts.ts";

describe("matchAppShortcut", () => {
  it("matches Ctrl+S and Cmd+S regardless of key casing", () => {
    assert.equal(
      matchAppShortcut({ key: "s", ctrlKey: true, metaKey: false, altKey: false }),
      "save"
    );
    assert.equal(
      matchAppShortcut({ key: "S", ctrlKey: false, metaKey: true, altKey: false }),
      "save"
    );
  });

  it("matches Ctrl+Enter and Cmd+Enter", () => {
    assert.equal(
      matchAppShortcut({
        key: "Enter",
        ctrlKey: true,
        metaKey: false,
        altKey: false,
      }),
      "send"
    );
    assert.equal(
      matchAppShortcut({
        key: "Enter",
        ctrlKey: false,
        metaKey: true,
        altKey: false,
      }),
      "send"
    );
  });

  it("ignores unmodified keys and extra modifiers", () => {
    assert.equal(
      matchAppShortcut({
        key: "Enter",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
      }),
      null
    );
    assert.equal(
      matchAppShortcut({
        key: "s",
        ctrlKey: true,
        metaKey: false,
        altKey: true,
      }),
      null
    );
    assert.equal(
      matchAppShortcut({
        key: "s",
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: true,
      }),
      null
    );
    assert.equal(
      matchAppShortcut({
        key: "Enter",
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: true,
      }),
      null
    );
    assert.equal(
      matchAppShortcut({
        key: "k",
        ctrlKey: true,
        metaKey: false,
        altKey: false,
      }),
      null
    );
  });
});
