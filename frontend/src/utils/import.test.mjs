import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  collectImportRenameNotices,
  formatImportSummary,
} from "./import.ts";

describe("formatImportSummary", () => {
  it("formats singular and plural counts across collection, environment, and bundle", () => {
    assert.equal(
      formatImportSummary({
        type: "collection",
        collection: { name: "Payments", requestCount: 1 },
        environments: [],
      }),
      'Imported collection "Payments" (1 request).'
    );

    assert.equal(
      formatImportSummary({
        type: "environment",
        collection: null,
        environments: [{ name: "Staging", variableCount: 3 }],
      }),
      'Imported environment "Staging" (3 variables).'
    );

    assert.equal(
      formatImportSummary({
        type: "environment",
        collection: null,
        environments: [{ name: "Local", variableCount: 1 }],
      }),
      'Imported environment "Local" (1 variable).'
    );

    assert.equal(
      formatImportSummary({
        type: "bundle",
        collection: { name: "Orders (imported)", requestCount: 4 },
        environments: [
          { name: "Local", variableCount: 2 },
          { name: "Prod (imported)", variableCount: 5 },
        ],
      }),
      'Imported bundle "Orders (imported)" (4 requests, 2 environments).'
    );
  });
});

describe("collectImportRenameNotices", () => {
  it("returns empty list when no items were renamed", () => {
    assert.deepEqual(
      collectImportRenameNotices({
        type: "bundle",
        collection: {
          name: "Orders",
          originalName: "Orders",
          renamed: false,
          requestCount: 1,
        },
        environments: [
          {
            name: "Local",
            originalName: "Local",
            renamed: false,
            variableCount: 1,
          },
        ],
      }),
      []
    );
  });

  it("collects notices for renamed collection and environments", () => {
    assert.deepEqual(
      collectImportRenameNotices({
        type: "bundle",
        collection: {
          name: "Orders (imported)",
          originalName: "Orders",
          renamed: true,
          requestCount: 2,
        },
        environments: [
          {
            name: "Local",
            originalName: "Local",
            renamed: false,
            variableCount: 1,
          },
          {
            name: "Staging (imported 2)",
            originalName: "Staging",
            renamed: true,
            variableCount: 3,
          },
        ],
      }),
      [
        'Collection "Orders" was renamed to "Orders (imported)" to avoid overwriting an existing collection.',
        'Environment "Staging" was renamed to "Staging (imported 2)" to avoid overwriting an existing environment.',
      ]
    );
  });
});
