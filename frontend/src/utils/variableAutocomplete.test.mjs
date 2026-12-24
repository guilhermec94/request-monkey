import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildVariableResolutionContext } from "./interpolation.ts";
import {
  applyVariableSuggestion,
  buildVariableSuggestions,
  detectVariableTrigger,
  filterVariableSuggestions,
  truncateSuggestionPreview,
} from "./variableAutocomplete.ts";

describe("detectVariableTrigger", () => {
  it("detects empty and partial queries immediately after {{", () => {
    assert.deepEqual(detectVariableTrigger("{{", 2), {
      start: 0,
      end: 2,
      query: "",
      hasClosingBraces: false,
    });

    assert.deepEqual(detectVariableTrigger("https://{{base", 14), {
      start: 8,
      end: 14,
      query: "base",
      hasClosingBraces: false,
    });

    assert.deepEqual(detectVariableTrigger("token-{{$u", 10), {
      start: 6,
      end: 10,
      query: "$u",
      hasClosingBraces: false,
    });
  });

  it("detects trailing }} immediately after the cursor without matching a single }", () => {
    assert.deepEqual(detectVariableTrigger("{{}}", 2), {
      start: 0,
      end: 2,
      query: "",
      hasClosingBraces: true,
    });

    assert.deepEqual(detectVariableTrigger('{"url":"{{ba}}"}', 12), {
      start: 8,
      end: 12,
      query: "ba",
      hasClosingBraces: true,
    });

    assert.deepEqual(detectVariableTrigger('{"id":{{$r}', 10), {
      start: 6,
      end: 10,
      query: "$r",
      hasClosingBraces: false,
    });
  });

  it("returns null outside an active {{ trigger", () => {
    assert.equal(detectVariableTrigger("https://example.com", 19), null);
    assert.equal(detectVariableTrigger("{single", 7), null);
    assert.equal(detectVariableTrigger("{{done}}", 8), null);
    assert.equal(detectVariableTrigger("{{half}", 7), null);
    assert.equal(detectVariableTrigger("{{has space", 11), null);
    assert.equal(detectVariableTrigger("{{line1\nline2", 13), null);
    assert.equal(detectVariableTrigger("{{", 1), null);
    assert.equal(detectVariableTrigger("{{", -1), null);
    assert.equal(detectVariableTrigger("{{", 99), null);
  });

  it("handles triple braces, multiple placeholders on one line, and multiline documents", () => {
    assert.deepEqual(detectVariableTrigger("{{{host", 7), {
      start: 1,
      end: 7,
      query: "host",
      hasClosingBraces: false,
    });

    assert.deepEqual(detectVariableTrigger("{{a}}/{{b", 9), {
      start: 6,
      end: 9,
      query: "b",
      hasClosingBraces: false,
    });

    assert.deepEqual(detectVariableTrigger("{\n  \"k\": \"{{val", 15), {
      start: 10,
      end: 15,
      query: "val",
      hasClosingBraces: false,
    });
  });
});

describe("buildVariableSuggestions", () => {
  it("orders enabled env vars, then built-in dynamic vars, then disabled env vars", () => {
    const ctx = buildVariableResolutionContext("Staging", [
      { key: "base_url", value: "https://staging.example.com", enabled: true },
      { key: "disabled_secret", value: "s3cr3t", enabled: false },
      { key: "empty_var", value: "", enabled: true },
      { key: "disabled_empty", value: "", enabled: false },
    ]);

    const suggestions = buildVariableSuggestions(ctx);

    assert.deepEqual(
      suggestions.map((s) => ({
        name: s.name,
        kind: s.kind,
        badgeLabel: s.badgeLabel,
        isEmptyValue: s.isEmptyValue,
      })),
      [
        {
          name: "base_url",
          kind: "enabled",
          badgeLabel: undefined,
          isEmptyValue: false,
        },
        {
          name: "empty_var",
          kind: "enabled",
          badgeLabel: undefined,
          isEmptyValue: true,
        },
        {
          name: "$uuid",
          kind: "dynamic",
          badgeLabel: "Dynamic",
          isEmptyValue: false,
        },
        {
          name: "$timestamp",
          kind: "dynamic",
          badgeLabel: "Dynamic",
          isEmptyValue: false,
        },
        {
          name: "$isoTimestamp",
          kind: "dynamic",
          badgeLabel: "Dynamic",
          isEmptyValue: false,
        },
        {
          name: "$randomInt",
          kind: "dynamic",
          badgeLabel: "Dynamic",
          isEmptyValue: false,
        },
        {
          name: "disabled_secret",
          kind: "disabled",
          badgeLabel: "Disabled",
          isEmptyValue: false,
        },
        {
          name: "disabled_empty",
          kind: "disabled",
          badgeLabel: "Disabled",
          isEmptyValue: true,
        },
      ]
    );

    assert.equal(suggestions[0].preview, "https://staging.example.com");
    assert.equal(suggestions[1].preview, "(empty)");
    assert.equal(suggestions[6].preview, "s3cr3t");
    assert.equal(suggestions[7].preview, "(empty)");
  });

  it("always includes built-in dynamic variables when no environment is active", () => {
    for (const ctx of [null, undefined, buildVariableResolutionContext(null, null)]) {
      const suggestions = buildVariableSuggestions(ctx);
      assert.deepEqual(
        suggestions.map((s) => s.name),
        ["$uuid", "$timestamp", "$isoTimestamp", "$randomInt"]
      );
      assert.ok(suggestions.every((s) => s.kind === "dynamic"));
      assert.ok(suggestions.every((s) => s.badgeLabel === "Dynamic"));
    }
  });

  it("deduplicates env variables shadowed by built-in dynamic vars or duplicate keys", () => {
    const ctx = buildVariableResolutionContext("Local", [
      { key: "$uuid", value: "custom-override-ignored", enabled: true },
      { key: "$timestamp", value: "disabled-override", enabled: false },
      { key: "api_key", value: "old-disabled", enabled: false },
      { key: "api_key", value: "new-enabled", enabled: true },
      { key: "legacy_key", value: "first-disabled", enabled: false },
      { key: "legacy_key", value: "last-disabled", enabled: false },
    ]);

    const suggestions = buildVariableSuggestions(ctx);
    const names = suggestions.map((s) => s.name);
    assert.equal(names.filter((n) => n === "$uuid").length, 1);
    assert.equal(names.filter((n) => n === "$timestamp").length, 1);
    assert.equal(names.filter((n) => n === "api_key").length, 1);
    assert.equal(names.filter((n) => n === "legacy_key").length, 1);

    const apiKey = suggestions.find((s) => s.name === "api_key");
    assert.equal(apiKey?.kind, "enabled");
    assert.equal(apiKey?.preview, "new-enabled");

    const legacyKey = suggestions.find((s) => s.name === "legacy_key");
    assert.equal(legacyKey?.kind, "disabled");
    assert.equal(legacyKey?.preview, "last-disabled");
  });
});

describe("filterVariableSuggestions", () => {
  const ctx = buildVariableResolutionContext("Dev", [
    { key: "api_token", value: "tok1", enabled: true },
    { key: "token", value: "tok2", enabled: true },
    { key: "my_token_alt", value: "tok3", enabled: true },
    { key: "token_disabled", value: "tok4", enabled: false },
    { key: "time_zone", value: "UTC", enabled: true },
  ]);
  const all = buildVariableSuggestions(ctx);

  it("preserves original ordering when query is empty", () => {
    assert.deepEqual(
      filterVariableSuggestions(all, "").map((s) => s.name),
      all.map((s) => s.name)
    );
  });

  it("ranks exact match before prefix match before substring match (case-insensitively)", () => {
    const filtered = filterVariableSuggestions(all, "TOKEN");
    assert.deepEqual(
      filtered.map((s) => ({ name: s.name, kind: s.kind })),
      [
        { name: "token", kind: "enabled" },
        { name: "token_disabled", kind: "disabled" },
        { name: "api_token", kind: "enabled" },
        { name: "my_token_alt", kind: "enabled" },
      ]
    );
  });

  it("breaks ties within the same match tier by kind (enabled -> dynamic -> disabled) then name", () => {
    const filtered = filterVariableSuggestions(all, "time");
    assert.deepEqual(
      filtered.map((s) => ({ name: s.name, kind: s.kind })),
      [
        { name: "time_zone", kind: "enabled" },
        { name: "$isoTimestamp", kind: "dynamic" },
        { name: "$timestamp", kind: "dynamic" },
      ]
    );
  });

  it("filters dynamic variables cleanly on $ prefix and returns empty array on no match", () => {
    assert.deepEqual(
      filterVariableSuggestions(all, "$").map((s) => s.name),
      ["$isoTimestamp", "$randomInt", "$timestamp", "$uuid"]
    );
    assert.deepEqual(filterVariableSuggestions(all, "does_not_exist"), []);
  });
});

describe("truncateSuggestionPreview", () => {
  it("normalizes whitespace and truncates long previews with an ellipsis", () => {
    assert.equal(truncateSuggestionPreview("line1\n  line2\tline3", 40), "line1 line2 line3");
    assert.equal(truncateSuggestionPreview("abcdefghij", 10), "abcdefghij");
    assert.equal(truncateSuggestionPreview("abcdefghijk", 10), "abcdefghi…");
  });
});

describe("applyVariableSuggestion", () => {
  it("inserts {{name}} and places cursor right after }} when no trailing }} exists", () => {
    const text = "https://{{ba/items";
    const trigger = detectVariableTrigger(text, 12);
    assert.ok(trigger);

    assert.deepEqual(applyVariableSuggestion(text, trigger, "base_url"), {
      value: "https://{{base_url}}/items",
      cursor: 20,
    });
  });

  it("avoids duplicating }} when }} already immediately follows the cursor", () => {
    const emptyText = '{"url":"{{}}"}';
    const emptyTrigger = detectVariableTrigger(emptyText, 10);
    assert.ok(emptyTrigger);
    assert.equal(emptyTrigger.hasClosingBraces, true);

    assert.deepEqual(
      applyVariableSuggestion(emptyText, emptyTrigger, "base_url"),
      {
        value: '{"url":"{{base_url}}"}',
        cursor: 20,
      }
    );

    const partialText = "Bearer {{tok}}";
    const partialTrigger = detectVariableTrigger(partialText, 12);
    assert.ok(partialTrigger);
    assert.equal(partialTrigger.hasClosingBraces, true);

    assert.deepEqual(
      applyVariableSuggestion(partialText, partialTrigger, "api_token"),
      {
        value: "Bearer {{api_token}}",
        cursor: 20,
      }
    );
  });

  it("preserves a single trailing } such as a closing JSON object brace", () => {
    const jsonText = '{"n":{{$r}';
    const trigger = detectVariableTrigger(jsonText, 9);
    assert.ok(trigger);
    assert.equal(trigger.hasClosingBraces, false);

    assert.deepEqual(applyVariableSuggestion(jsonText, trigger, "$randomInt"), {
      value: '{"n":{{$randomInt}}}',
      cursor: 19,
    });
  });
});
