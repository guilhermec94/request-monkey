import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  collectImportRenameNotices,
  collectImportWarnings,
  formatCollectionCounts,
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

    assert.equal(
      formatImportSummary({
        type: "collection",
        sourceFormat: "postman-v2.1",
        collection: { name: "Petstore", requestCount: 5 },
        environments: [],
      }),
      'Imported Postman collection "Petstore" (5 requests).'
    );

    assert.equal(
      formatImportSummary({
        type: "bundle",
        sourceFormat: "postman-v2.1",
        collection: { name: "My First Collection", requestCount: 1 },
        environments: [{ name: "My First Collection", variableCount: 1 }],
      }),
      'Imported Postman collection "My First Collection" (1 request, 1 environment).'
    );

    assert.equal(
      formatImportSummary({
        type: "environment",
        sourceFormat: "postman-environment",
        collection: null,
        environments: [{ name: "Production", variableCount: 4 }],
      }),
      'Imported Postman environment "Production" (4 variables).'
    );

    assert.equal(
      formatImportSummary({
        type: "environment",
        sourceFormat: "postman-environment",
        collection: null,
        environments: [{ name: "Local", variableCount: 1 }],
      }),
      'Imported Postman environment "Local" (1 variable).'
    );

    assert.equal(
      formatCollectionCounts(4, 2),
      "2 folders, 4 requests"
    );
    assert.equal(
      formatCollectionCounts(1, 1),
      "1 folder, 1 request"
    );
    assert.equal(
      formatImportSummary({
        type: "collection",
        sourceFormat: "postman-v2.1",
        collection: { name: "Nested Service", requestCount: 4, folderCount: 3 },
        environments: [],
      }),
      'Imported Postman collection "Nested Service" (3 folders, 4 requests).'
    );
    assert.equal(
      formatImportSummary({
        type: "bundle",
        sourceFormat: "postman-v2.1",
        collection: { name: "API Suite", requestCount: 6, folderCount: 2 },
        environments: [{ name: "API Suite", variableCount: 3 }],
      }),
      'Imported Postman collection "API Suite" (2 folders, 6 requests, 1 environment).'
    );
  });
});

describe("collectImportWarnings", () => {
  it("returns empty array when warnings are missing or blank", () => {
    assert.deepEqual(
      collectImportWarnings({ type: "collection", warnings: null }),
      []
    );
    assert.deepEqual(
      collectImportWarnings({ type: "collection", warnings: ["", "   "] }),
      []
    );
  });

  it("trims and returns non-empty skipped feature warnings", () => {
    assert.deepEqual(
      collectImportWarnings({
        type: "collection",
        sourceFormat: "postman-v2.1",
        warnings: [
          " Collection-level auth (bearer) was skipped. ",
          "",
          "GraphQL body was skipped in 1 request: Query Users.",
        ],
      }),
      [
        "Collection-level auth (bearer) was skipped.",
        "GraphQL body was skipped in 1 request: Query Users.",
      ]
    );

    assert.deepEqual(
      collectImportWarnings({
        type: "environment",
        sourceFormat: "postman-environment",
        warnings: [
          "  Postman secret values were imported as plain text in 1 variable: api_secret.  ",
        ],
      }),
      [
        "Postman secret values were imported as plain text in 1 variable: api_secret.",
      ]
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
