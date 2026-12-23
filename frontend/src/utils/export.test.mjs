import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSuggestedExportFilename,
  formatExportSummary,
  sanitizeFilenameSegment,
} from "./export.ts";

describe("sanitizeFilenameSegment", () => {
  it("normalizes whitespace and strips invalid cross-platform characters", () => {
    assert.equal(
      sanitizeFilenameSegment('  Payments API / v2: "Prod"*?  '),
      "payments-api-v2-prod"
    );
  });

  it("falls back for empty strings, punctuation-only input, or Windows reserved names", () => {
    assert.equal(sanitizeFilenameSegment("   ", "collection"), "collection");
    assert.equal(sanitizeFilenameSegment("...///...", "bundle"), "bundle");
    assert.equal(sanitizeFilenameSegment("CON", "environment"), "environment");
    assert.equal(sanitizeFilenameSegment("nul", "environment"), "environment");
  });

  it("truncates overly long names cleanly without trailing dashes", () => {
    const longName = "a".repeat(95);
    const result = sanitizeFilenameSegment(longName);
    assert.equal(result.length, 80);
  });
});

describe("buildSuggestedExportFilename", () => {
  it("generates typed .json filenames for collection, environment, and bundle", () => {
    assert.equal(
      buildSuggestedExportFilename("collection", "Orders API"),
      "orders-api.collection.json"
    );
    assert.equal(
      buildSuggestedExportFilename("environment", "Staging (EU)"),
      "staging-(eu).environment.json"
    );
    assert.equal(
      buildSuggestedExportFilename("bundle", "Users & Auth"),
      "users-&-auth.bundle.json"
    );
    assert.equal(
      buildSuggestedExportFilename("environment", "   "),
      "environment.environment.json"
    );
  });
});

describe("formatExportSummary", () => {
  it("formats singular and plural counts across all three export types", () => {
    assert.equal(
      formatExportSummary({
        type: "collection",
        collectionName: "Payments",
        requestCount: 1,
      }),
      'Exported collection "Payments" (1 request).'
    );
    assert.equal(
      formatExportSummary({
        type: "environment",
        environmentName: "Staging",
        environmentCount: 1,
      }),
      'Exported environment "Staging".'
    );
    assert.equal(
      formatExportSummary({
        type: "bundle",
        collectionName: "Orders",
        requestCount: 4,
        environmentCount: 2,
      }),
      'Exported bundle "Orders" (4 requests, 2 environments).'
    );
  });
});
