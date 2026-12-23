import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_MAIN_PANEL_WIDTH,
  MIN_SIDEBAR_WIDTH,
  clampSidebarWidth,
  getEffectiveMaxSidebarWidth,
} from "./sidebarWidth.ts";

describe("sidebarWidth", () => {
  it("clamps widths to min and max bounds when no viewport constraint applies", () => {
    assert.equal(clampSidebarWidth(120), MIN_SIDEBAR_WIDTH);
    assert.equal(clampSidebarWidth(320), 320);
    assert.equal(clampSidebarWidth(700), MAX_SIDEBAR_WIDTH);
  });

  it("rounds fractional widths and handles non-finite values", () => {
    assert.equal(clampSidebarWidth(287.6), 288);
    assert.equal(clampSidebarWidth(Number.NaN), DEFAULT_SIDEBAR_WIDTH);
    assert.equal(clampSidebarWidth(Number.POSITIVE_INFINITY), DEFAULT_SIDEBAR_WIDTH);
  });

  it("caps effective max width so the main panel keeps its minimum width", () => {
    assert.equal(getEffectiveMaxSidebarWidth(1200), MAX_SIDEBAR_WIDTH);
    assert.equal(
      getEffectiveMaxSidebarWidth(MIN_MAIN_PANEL_WIDTH + 300),
      300
    );
    assert.equal(clampSidebarWidth(450, MIN_MAIN_PANEL_WIDTH + 300), 300);
    // Even on an extremely narrow viewport, never go below MIN_SIDEBAR_WIDTH.
    assert.equal(getEffectiveMaxSidebarWidth(500), MIN_SIDEBAR_WIDTH);
    assert.equal(clampSidebarWidth(350, 500), MIN_SIDEBAR_WIDTH);
  });
});
