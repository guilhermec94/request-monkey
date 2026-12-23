import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { APP_TITLE, formatWindowTitle } from "./windowTitle.ts";

describe("formatWindowTitle", () => {
  it("returns base app title for a clean empty request", () => {
    assert.equal(
      formatWindowTitle({ activeRequestName: null, isDirty: false }),
      APP_TITLE
    );
    assert.equal(
      formatWindowTitle({ activeRequestName: "   ", isDirty: false }),
      APP_TITLE
    );
  });

  it("shows dirty indicator for an unsaved scratchpad request", () => {
    assert.equal(
      formatWindowTitle({ activeRequestName: null, isDirty: true }),
      "• Unsaved Request — Request Monkey"
    );
  });

  it("shows saved request name with and without dirty indicator", () => {
    assert.equal(
      formatWindowTitle({ activeRequestName: "List Users", isDirty: false }),
      "List Users — Request Monkey"
    );
    assert.equal(
      formatWindowTitle({ activeRequestName: "List Users", isDirty: true }),
      "• List Users — Request Monkey"
    );
  });
});
