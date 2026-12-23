import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractPlaceholders,
  findUnresolvedVariables,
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
