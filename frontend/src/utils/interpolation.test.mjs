import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildVariableResolutionContext,
  extractPlaceholders,
  findUnresolvedVariables,
  findVariableTokenAtOffset,
  formatVariablePreview,
  normalizeCollectionAuth,
  resolveEffectiveAuth,
  resolveVariableInfo,
  tokenizeVariables,
} from "./interpolation.ts";

function makeDraft(overrides = {}) {
  return {
    url: "",
    params: [],
    headers: [],
    bodyMode: "none",
    rawBody: "",
    formFields: [],
    multipartFields: [],
    auth: {
      type: "none",
      username: "",
      password: "",
      token: "",
    },
    ...overrides,
  };
}

describe("extractPlaceholders", () => {
  it("extracts unique placeholder names in order of first appearance", () => {
    assert.deepEqual(
      extractPlaceholders("{{base_url}}/{{ version }}/items/{{base_url}}"),
      ["base_url", "version"]
    );
  });

  it("ignores empty braces and placeholders containing internal spaces", () => {
    assert.deepEqual(
      extractPlaceholders("{{}} {{ }} {{not a var}} {{valid_1}}"),
      ["valid_1"]
    );
  });
});

describe("findUnresolvedVariables", () => {
  it("resolves enabled environment variables and reports missing or disabled ones across all active fields", () => {
    const draft = makeDraft({
      url: "{{base_url}}/{{missing_path}}",
      params: [
        { key: "{{param_k}}", value: "{{param_v}}", enabled: true },
        { key: "{{disabled_row_k}}", value: "{{disabled_row_v}}", enabled: false },
      ],
      headers: [
        { key: "X-Token", value: "{{disabled_env_var}}", enabled: true },
        { key: "X-Ok", value: "{{enabled_var}}", enabled: true },
      ],
      bodyMode: "raw",
      rawBody: '{"name":"{{body_missing}}","env":"{{enabled_var}}"}',
      formFields: [{ key: "ignored", value: "{{inactive_form}}", enabled: true }],
      auth: {
        type: "basic",
        username: "{{auth_user}}",
        password: "{{auth_pass_missing}}",
        token: "{{inactive_bearer}}",
      },
    });

    const activeVars = [
      { key: "base_url", value: "https://api.example.com", enabled: true },
      { key: "param_k", value: "q", enabled: true },
      { key: "param_v", value: "1", enabled: true },
      { key: "enabled_var", value: "yes", enabled: true },
      { key: "auth_user", value: "alice", enabled: true },
      { key: "disabled_env_var", value: "secret", enabled: false },
    ];

    const snapshot = JSON.stringify(draft);
    const unresolved = findUnresolvedVariables(draft, activeVars);

    assert.deepEqual(unresolved, [
      "missing_path",
      "disabled_env_var",
      "body_missing",
      "auth_pass_missing",
    ]);
    assert.equal(JSON.stringify(draft), snapshot);
  });

  it("scans urlencoded fields and bearer auth when active", () => {
    const draft = makeDraft({
      url: "https://api.example.com/token",
      bodyMode: "x-www-form-urlencoded",
      rawBody: "{{ignored_raw}}",
      formFields: [
        { key: "{{form_k}}", value: "{{form_v}}", enabled: true },
        { key: "off", value: "{{disabled_form}}", enabled: false },
      ],
      auth: {
        type: "bearer",
        username: "{{ignored_user}}",
        password: "{{ignored_pass}}",
        token: "{{bearer_token}}",
      },
    });

    const unresolved = findUnresolvedVariables(draft, [
      { key: "form_k", value: "grant", enabled: true },
    ]);
    assert.deepEqual(unresolved, ["form_v", "bearer_token"]);
  });

  it("scans multipart text fields but skips multipart file paths", () => {
    const draft = makeDraft({
      url: "https://api.example.com/upload",
      bodyMode: "multipart/form-data",
      multipartFields: [
        { key: "{{text_key}}", type: "text", value: "{{text_val}}", enabled: true },
        { key: "attachment", type: "file", value: "/tmp/{{file_var}}/a.png", enabled: true },
        { key: "off", type: "text", value: "{{disabled_text}}", enabled: false },
      ],
    });

    const unresolved = findUnresolvedVariables(draft, []);
    assert.deepEqual(unresolved, ["text_key", "text_val"]);
  });

  it("reports all active placeholders when no environment is active", () => {
    const draft = makeDraft({
      url: "{{base_url}}/health",
      auth: {
        type: "bearer",
        username: "",
        password: "",
        token: "{{token}}",
      },
    });

    assert.deepEqual(findUnresolvedVariables(draft, null), ["base_url", "token"]);
    assert.deepEqual(findUnresolvedVariables(draft, undefined), [
      "base_url",
      "token",
    ]);
  });

  it("recognizes built-in dynamic variables as resolved even without an active environment", () => {
    const draft = makeDraft({
      url: "https://api.example.com/events/{{$uuid}}",
      params: [
        { key: "ts", value: "{{$timestamp}}", enabled: true },
        { key: "rand", value: "{{ $randomInt }}", enabled: true },
      ],
      headers: [
        { key: "X-Sent-At", value: "{{$isoTimestamp}}", enabled: true },
      ],
      bodyMode: "raw",
      rawBody:
        '{"id":"{{$uuid}}","at":"{{$isoTimestamp}}","ts":{{$timestamp}},"n":{{$randomInt}}}',
      auth: {
        type: "bearer",
        username: "",
        password: "",
        token: "tok-{{$uuid}}",
      },
    });

    assert.deepEqual(findUnresolvedVariables(draft, null), []);
    assert.deepEqual(findUnresolvedVariables(draft, undefined), []);
    assert.deepEqual(findUnresolvedVariables(draft, []), []);
  });

  it("still flags unknown or wrong-case $ placeholders as unresolved", () => {
    const draft = makeDraft({
      url: "{{base_url}}/items/{{$uuid}}/{{$unknown}}",
      headers: [
        { key: "X-Wrong-Case", value: "{{$UUID}}-{{$isotimestamp}}", enabled: true },
      ],
    });

    const activeVars = [
      { key: "base_url", value: "https://api.example.com", enabled: true },
    ];

    assert.deepEqual(findUnresolvedVariables(draft, activeVars), [
      "$unknown",
      "$UUID",
      "$isotimestamp",
    ]);
  });
});

describe("buildVariableResolutionContext & resolveVariableInfo", () => {
  it("classifies resolved, dynamic, disabled, missing, and no-environment variables", () => {
    const ctx = buildVariableResolutionContext("Staging", [
      { key: "base_url", value: "https://staging.example.com", enabled: true },
      { key: "empty_val", value: "", enabled: true },
      { key: "secret", value: "hidden", enabled: false },
      { key: "  spaced_key  ", value: "trimmed", enabled: true },
      { key: "   ", value: "ignored", enabled: true },
    ]);

    assert.deepEqual(resolveVariableInfo("base_url", ctx), {
      name: "base_url",
      status: "resolved",
      value: "https://staging.example.com",
      environmentName: "Staging",
    });

    assert.deepEqual(resolveVariableInfo("empty_val", ctx), {
      name: "empty_val",
      status: "resolved",
      value: "",
      environmentName: "Staging",
    });

    assert.deepEqual(resolveVariableInfo("spaced_key", ctx), {
      name: "spaced_key",
      status: "resolved",
      value: "trimmed",
      environmentName: "Staging",
    });

    assert.deepEqual(resolveVariableInfo("secret", ctx), {
      name: "secret",
      status: "unresolved",
      reason: "disabled",
      environmentName: "Staging",
    });
    assert.equal(ctx.disabledVariableValues?.get("secret"), "hidden");
    assert.equal(ctx.disabledVariableValues?.has("base_url"), false);

    assert.deepEqual(resolveVariableInfo("missing_var", ctx), {
      name: "missing_var",
      status: "unresolved",
      reason: "missing",
      environmentName: "Staging",
    });

    const uuidInfo = resolveVariableInfo("$uuid", ctx);
    assert.equal(uuidInfo.status, "dynamic");
    assert.equal(uuidInfo.name, "$uuid");
    assert.ok(uuidInfo.description && uuidInfo.description.length > 0);
  });

  it("gives built-in dynamic variables precedence over environment variables", () => {
    const ctx = buildVariableResolutionContext("Local", [
      { key: "$uuid", value: "not-a-uuid", enabled: true },
      { key: "$custom", value: "allowed", enabled: true },
    ]);

    assert.equal(resolveVariableInfo("$uuid", ctx).status, "dynamic");
    assert.deepEqual(resolveVariableInfo("$custom", ctx), {
      name: "$custom",
      status: "resolved",
      value: "allowed",
      environmentName: "Local",
    });
    assert.deepEqual(resolveVariableInfo("$UUID", ctx), {
      name: "$UUID",
      status: "unresolved",
      reason: "missing",
      environmentName: "Local",
    });
  });

  it("uses the last enabled value for duplicate keys and overrides disabled duplicates", () => {
    const ctx = buildVariableResolutionContext("Prod", [
      { key: "token", value: "disabled-old", enabled: false },
      { key: "token", value: "first-enabled", enabled: true },
      { key: "token", value: "last-enabled", enabled: true },
      { key: "token", value: "disabled-after", enabled: false },
    ]);

    assert.deepEqual(resolveVariableInfo("token", ctx), {
      name: "token",
      status: "resolved",
      value: "last-enabled",
      environmentName: "Prod",
    });
  });

  it("handles empty or null active environment while still resolving dynamic variables", () => {
    const noEnvCtx = buildVariableResolutionContext(null, null);
    assert.deepEqual(resolveVariableInfo("base_url", noEnvCtx), {
      name: "base_url",
      status: "unresolved",
      reason: "no-environment",
    });
    assert.deepEqual(resolveVariableInfo("base_url", null), {
      name: "base_url",
      status: "unresolved",
      reason: "no-environment",
    });
    assert.equal(resolveVariableInfo("$timestamp", noEnvCtx).status, "dynamic");
    assert.equal(resolveVariableInfo("$isoTimestamp", null).status, "dynamic");
    assert.equal(resolveVariableInfo("$randomInt", undefined).status, "dynamic");
  });
});

describe("tokenizeVariables", () => {
  const ctx = buildVariableResolutionContext("Dev", [
    { key: "host", value: "localhost:8080", enabled: true },
    { key: "disabled_key", value: "off", enabled: false },
  ]);

  it("returns empty array for empty input and single text token when no placeholders exist", () => {
    assert.deepEqual(tokenizeVariables("", ctx), []);
    assert.deepEqual(tokenizeVariables("https://example.com/v1", ctx), [
      { type: "text", raw: "https://example.com/v1", start: 0, end: 22 },
    ]);
  });

  it("tokenizes multiple, whitespace-padded, and adjacent placeholders with exact offsets", () => {
    const input = "http://{{ host }}/items/{{$uuid}}{{missing}}/{{disabled_key}}";
    const tokens = tokenizeVariables(input, ctx);

    assert.equal(tokens.map((t) => t.raw).join(""), input);
    assert.deepEqual(
      tokens.map((t) =>
        t.type === "text"
          ? { type: "text", raw: t.raw, start: t.start, end: t.end }
          : {
              type: "variable",
              raw: t.raw,
              name: t.name,
              start: t.start,
              end: t.end,
              status: t.resolution.status,
              reason: t.resolution.reason,
            }
      ),
      [
        { type: "text", raw: "http://", start: 0, end: 7 },
        {
          type: "variable",
          raw: "{{ host }}",
          name: "host",
          start: 7,
          end: 17,
          status: "resolved",
          reason: undefined,
        },
        { type: "text", raw: "/items/", start: 17, end: 24 },
        {
          type: "variable",
          raw: "{{$uuid}}",
          name: "$uuid",
          start: 24,
          end: 33,
          status: "dynamic",
          reason: undefined,
        },
        {
          type: "variable",
          raw: "{{missing}}",
          name: "missing",
          start: 33,
          end: 44,
          status: "unresolved",
          reason: "missing",
        },
        { type: "text", raw: "/", start: 44, end: 45 },
        {
          type: "variable",
          raw: "{{disabled_key}}",
          name: "disabled_key",
          start: 45,
          end: 61,
          status: "unresolved",
          reason: "disabled",
        },
      ]
    );
  });

  it("handles nested and malformed braces without corrupting offsets", () => {
    const nested = "{{{host}}} and {{outer_{{host}}}}";
    const nestedTokens = tokenizeVariables(nested, ctx);
    assert.equal(nestedTokens.map((t) => t.raw).join(""), nested);
    assert.deepEqual(
      nestedTokens
        .filter((t) => t.type === "variable")
        .map((t) => ({ name: t.name, start: t.start, end: t.end })),
      [
        { name: "host", start: 1, end: 9 },
        { name: "host", start: 23, end: 31 },
      ]
    );

    const malformed = "{{}} {{ }} {{not a var}} {{unclosed unopened}} {single}";
    const malformedTokens = tokenizeVariables(malformed, ctx);
    assert.deepEqual(malformedTokens, [
      { type: "text", raw: malformed, start: 0, end: malformed.length },
    ]);
  });

  it("finds variable token at character offset for caret and hover boundaries", () => {
    const tokens = tokenizeVariables("a/{{host}}/b", ctx);
    // "{{host}}" spans [2, 10)
    assert.equal(findVariableTokenAtOffset(tokens, 2, false), null);
    assert.equal(findVariableTokenAtOffset(tokens, 3, false)?.name, "host");
    assert.equal(findVariableTokenAtOffset(tokens, 9, false)?.name, "host");
    assert.equal(findVariableTokenAtOffset(tokens, 10, false), null);

    assert.equal(findVariableTokenAtOffset(tokens, 2, true)?.name, "host");
    assert.equal(findVariableTokenAtOffset(tokens, 10, true)?.name, "host");
    assert.equal(findVariableTokenAtOffset(tokens, 1, true), null);
    assert.equal(findVariableTokenAtOffset(tokens, 11, true), null);
  });
});

describe("formatVariablePreview", () => {
  it("formats resolved, empty, dynamic, and unresolved previews clearly", () => {
    assert.deepEqual(
      formatVariablePreview({
        name: "host",
        status: "resolved",
        value: "https://api.test",
        environmentName: "Prod",
      }),
      {
        badgeLabel: "Resolved · Prod",
        bodyText: "https://api.test",
        isEmptyValue: false,
        isMuted: false,
      }
    );

    assert.deepEqual(
      formatVariablePreview({
        name: "empty",
        status: "resolved",
        value: "",
        environmentName: "Prod",
      }),
      {
        badgeLabel: "Resolved · Prod",
        bodyText: "(empty string)",
        isEmptyValue: true,
        isMuted: true,
      }
    );

    assert.deepEqual(
      formatVariablePreview({
        name: "$uuid",
        status: "dynamic",
        description: "Generates a random UUID v4 on send",
      }),
      {
        badgeLabel: "Dynamic",
        bodyText: "Generates a random UUID v4 on send",
        isEmptyValue: false,
        isMuted: false,
      }
    );

    assert.equal(
      formatVariablePreview({
        name: "x",
        status: "unresolved",
        reason: "no-environment",
      }).bodyText,
      "No active environment selected"
    );

    assert.equal(
      formatVariablePreview({
        name: "x",
        status: "unresolved",
        reason: "disabled",
        environmentName: "Staging",
      }).bodyText,
      'Disabled in "Staging"'
    );

    assert.equal(
      formatVariablePreview({
        name: "x",
        status: "unresolved",
        reason: "missing",
        environmentName: "Staging",
      }).bodyText,
      'Not defined in "Staging"'
    );
  });
});

describe("resolveEffectiveAuth and inherited unresolved variables", () => {
  it("normalizes collection auth and defaults legacy or unsupported types to none", () => {
    assert.deepEqual(normalizeCollectionAuth(null), {
      type: "none",
      username: "",
      password: "",
      token: "",
    });
    assert.deepEqual(
      normalizeCollectionAuth({
        type: "  BEARER ",
        username: "",
        password: "",
        token: "{{api_token}}",
      }),
      {
        type: "bearer",
        username: "",
        password: "",
        token: "{{api_token}}",
      }
    );
    assert.equal(
      normalizeCollectionAuth({
        type: "inherit",
        username: "",
        password: "",
        token: "",
      }).type,
      "none"
    );
  });

  it("resolves effective auth for inherit vs explicit request auth modes", () => {
    const colBasic = {
      type: "basic",
      username: "{{col_user}}",
      password: "{{col_pass}}",
      token: "",
    };

    assert.deepEqual(
      resolveEffectiveAuth(
        { type: "inherit", username: "ignored", password: "", token: "" },
        colBasic
      ),
      colBasic
    );

    assert.deepEqual(
      resolveEffectiveAuth(
        { type: "inherit", username: "", password: "", token: "" },
        null
      ),
      { type: "none", username: "", password: "", token: "" }
    );

    assert.deepEqual(
      resolveEffectiveAuth(
        { type: "none", username: "", password: "", token: "" },
        colBasic
      ),
      { type: "none", username: "", password: "", token: "" }
    );

    assert.deepEqual(
      resolveEffectiveAuth(
        { type: "bearer", username: "", password: "", token: "req-tok" },
        colBasic
      ),
      { type: "bearer", username: "", password: "", token: "req-tok" }
    );
  });

  it("surfaces unresolved variables from inherited collection auth without mutating inputs", () => {
    const activeVars = [
      { key: "col_user", value: "alice", enabled: true },
      { key: "disabled_tok", value: "nope", enabled: false },
    ];

    const inheritDraft = makeDraft({
      url: "https://api.example.com/items",
      auth: {
        type: "inherit",
        username: "{{ignored_req_user}}",
        password: "",
        token: "{{ignored_req_tok}}",
      },
    });

    const colBasic = {
      type: "basic",
      username: "{{col_user}}",
      password: "{{col_pass}}-{{$uuid}}",
      token: "{{unused_tok}}",
    };

    assert.deepEqual(
      findUnresolvedVariables(inheritDraft, activeVars, colBasic),
      ["col_pass"]
    );

    const colBearer = {
      type: "bearer",
      username: "{{unused_user}}",
      password: "",
      token: "{{disabled_tok}}-{{missing_tok}}-{{$timestamp}}",
    };

    assert.deepEqual(
      findUnresolvedVariables(inheritDraft, activeVars, colBearer),
      ["disabled_tok", "missing_tok"]
    );

    // Explicit "none" on request ignores collection auth placeholders.
    const noneDraft = makeDraft({
      auth: { type: "none", username: "", password: "", token: "" },
    });
    assert.deepEqual(
      findUnresolvedVariables(noneDraft, activeVars, colBearer),
      []
    );

    // Inheriting from a collection with "none" auth produces no unresolved variables.
    assert.deepEqual(
      findUnresolvedVariables(inheritDraft, activeVars, {
        type: "none",
        username: "{{ignored}}",
        password: "",
        token: "{{ignored2}}",
      }),
      []
    );
  });
});
