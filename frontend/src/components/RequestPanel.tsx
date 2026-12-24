import { FormEvent, useEffect, useState } from "react";
import type {
  HTTPAuth,
  HTTPRequest,
  KeyValue,
  MultipartField,
  SaveRequestInput,
  SavedRequest,
} from "../../bindings/github.com/guilhermec94/request-monkey/services";
import {
  AUTH_TYPES,
  AuthEditor,
  DEFAULT_AUTH_CONFIG,
  type AuthConfig,
  type AuthType,
} from "./AuthEditor";
import { CodeEditor } from "./CodeEditor";
import {
  KeyValueTable,
  createKeyValueRow,
  type KeyValueRow,
} from "./KeyValueTable";
import {
  MultipartTable,
  createMultipartRow,
  type MultipartRow,
} from "./MultipartTable";
import { VariableInput } from "./VariableInput";
import {
  resolveEffectiveAuth,
  type VariableResolutionContext,
} from "../utils/interpolation";
import type { RequestSubTab } from "../utils/requestTabs";
import type { ThemeMode } from "../utils/theme";

export const HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

export const BODY_MODES = [
  { value: "none", label: "None" },
  { value: "raw", label: "Raw" },
  { value: "x-www-form-urlencoded", label: "x-www-form-urlencoded" },
  { value: "multipart/form-data", label: "multipart/form-data" },
] as const;

export const RAW_BODY_TYPES = [
  { value: "json", label: "JSON", contentType: "application/json" },
  { value: "text", label: "Text", contentType: "text/plain" },
  { value: "xml", label: "XML", contentType: "application/xml" },
] as const;

export type HTTPMethod = (typeof HTTP_METHODS)[number];
export type BodyMode = (typeof BODY_MODES)[number]["value"];
export type RawBodyType = (typeof RAW_BODY_TYPES)[number]["value"];

export interface RequestDraft {
  method: HTTPMethod;
  url: string;
  params: KeyValueRow[];
  headers: KeyValueRow[];
  bodyMode: BodyMode;
  rawType: RawBodyType;
  rawBody: string;
  formFields: KeyValueRow[];
  multipartFields: MultipartRow[];
  auth: AuthConfig;
}

export function createEmptyRequestDraft(): RequestDraft {
  return {
    method: "GET",
    url: "",
    params: [createKeyValueRow()],
    headers: [createKeyValueRow()],
    bodyMode: "none",
    rawType: "json",
    rawBody: "",
    formFields: [createKeyValueRow()],
    multipartFields: [createMultipartRow()],
    auth: { ...DEFAULT_AUTH_CONFIG },
  };
}

function toKeyValuePayload(rows: KeyValueRow[]): KeyValue[] {
  return rows.map(({ key, value, enabled }) => ({ key, value, enabled }));
}

function toMultipartPayload(rows: MultipartRow[]): MultipartField[] {
  return rows.map(({ key, type, value, enabled }) => ({
    key,
    type,
    value,
    enabled,
  }));
}

export function toHTTPRequestPayload(
  draft: RequestDraft,
  collectionId?: string
): HTTPRequest {
  const payload: HTTPRequest = {
    method: draft.method,
    url: draft.url,
    params: toKeyValuePayload(draft.params),
    headers: toKeyValuePayload(draft.headers),
    body: {
      mode: draft.bodyMode,
      rawType: draft.rawType,
      raw: draft.rawBody,
      formFields: toKeyValuePayload(draft.formFields),
      multipartFields: toMultipartPayload(draft.multipartFields),
    },
    auth: draft.auth,
  };
  if (collectionId) {
    payload.collectionId = collectionId;
  }
  return payload;
}

export function toSaveRequestInput(
  name: string,
  draft: RequestDraft
): SaveRequestInput {
  return {
    name,
    method: draft.method,
    url: draft.url,
    params: toKeyValuePayload(draft.params),
    headers: toKeyValuePayload(draft.headers),
    body: {
      mode: draft.bodyMode,
      rawType: draft.rawType,
      raw: draft.rawBody,
      formFields: toKeyValuePayload(draft.formFields),
      multipartFields: toMultipartPayload(draft.multipartFields),
    },
    auth: draft.auth,
  };
}

export function serializeRequestDraft(draft: RequestDraft): string {
  return JSON.stringify(toHTTPRequestPayload(draft));
}

function toHTTPMethod(value: string): HTTPMethod {
  const upper = value.toUpperCase();
  return (HTTP_METHODS as readonly string[]).includes(upper)
    ? (upper as HTTPMethod)
    : "GET";
}

function toBodyMode(value: string): BodyMode {
  return BODY_MODES.some((item) => item.value === value)
    ? (value as BodyMode)
    : "none";
}

function toRawBodyType(value: string): RawBodyType {
  return RAW_BODY_TYPES.some((item) => item.value === value)
    ? (value as RawBodyType)
    : "json";
}

function toAuthType(value: string): AuthType {
  return AUTH_TYPES.some((item) => item.value === value)
    ? (value as AuthType)
    : "none";
}

export function savedRequestToDraft(req: SavedRequest): RequestDraft {
  return {
    method: toHTTPMethod(req.method),
    url: req.url ?? "",
    params: (req.params ?? []).map((item) =>
      createKeyValueRow({
        key: item.key,
        value: item.value,
        enabled: item.enabled,
      })
    ),
    headers: (req.headers ?? []).map((item) =>
      createKeyValueRow({
        key: item.key,
        value: item.value,
        enabled: item.enabled,
      })
    ),
    bodyMode: toBodyMode(req.body?.mode ?? "none"),
    rawType: toRawBodyType(req.body?.rawType ?? "json"),
    rawBody: req.body?.raw ?? "",
    formFields: (req.body?.formFields ?? []).map((item) =>
      createKeyValueRow({
        key: item.key,
        value: item.value,
        enabled: item.enabled,
      })
    ),
    multipartFields: (req.body?.multipartFields ?? []).map((item) =>
      createMultipartRow({
        key: item.key,
        type: item.type === "file" ? "file" : "text",
        value: item.value,
        enabled: item.enabled,
      })
    ),
    auth: {
      type: toAuthType(req.auth?.type ?? "none"),
      username: req.auth?.username ?? "",
      password: req.auth?.password ?? "",
      token: req.auth?.token ?? "",
    },
  };
}

export function getMethodTextClass(method: string): string {
  switch (method.toUpperCase()) {
    case "GET":
      return "text-emerald-600 dark:text-emerald-400";
    case "POST":
      return "text-amber-600 dark:text-amber-400";
    case "PUT":
      return "text-sky-600 dark:text-sky-400";
    case "PATCH":
      return "text-violet-600 dark:text-violet-400";
    case "DELETE":
      return "text-rose-600 dark:text-rose-400";
    case "HEAD":
      return "text-cyan-600 dark:text-cyan-400";
    case "OPTIONS":
      return "text-ink-secondary";
    default:
      return "text-ink-secondary";
  }
}

function countActiveRows(
  rows: ReadonlyArray<{ enabled: boolean; key: string }>
): number {
  return rows.filter((row) => row.enabled && row.key.trim() !== "").length;
}

function getDefaultContentType(
  mode: BodyMode,
  rawType: RawBodyType
): string | null {
  if (mode === "none") {
    return null;
  }
  if (mode === "x-www-form-urlencoded") {
    return "application/x-www-form-urlencoded";
  }
  if (mode === "multipart/form-data") {
    return "multipart/form-data";
  }
  const match = RAW_BODY_TYPES.find((item) => item.value === rawType);
  return match ? match.contentType : "text/plain";
}

function getRawPlaceholder(rawType: RawBodyType): string {
  switch (rawType) {
    case "json":
      return '{\n  "key": "value"\n}';
    case "xml":
      return "<request>\n  <item>value</item>\n</request>";
    case "text":
      return "Enter plain text request body...";
  }
}

interface RequestPanelProps {
  editorSessionId: string;
  draft: RequestDraft;
  onChange: (updater: (prev: RequestDraft) => RequestDraft) => void;
  activeSubTab: RequestSubTab;
  onChangeActiveSubTab: (tab: RequestSubTab) => void;
  activeCollectionName: string | null;
  activeCollectionAuth?: HTTPAuth | null;
  activeFolderNames?: ReadonlyArray<string>;
  activeRequestName: string | null;
  isSavedRequest: boolean;
  isDirty: boolean;
  isSaving: boolean;
  saveStatus: "idle" | "saved" | "error";
  saveError: string | null;
  onDismissSaveError: () => void;
  workspaceReady: boolean;
  canSaveToWorkspace: boolean;
  onSave: () => void;
  onSaveAs: () => void;
  onNewRequest: () => void;
  activeEnvironmentName: string | null;
  variableContext: VariableResolutionContext;
  unresolvedVariables: string[];
  canManageEnvironments: boolean;
  onOpenEnvironments: () => void;
  onOpenCollectionAuth?: () => void;
  isLoading: boolean;
  onSend: () => void;
  onCancel: () => void;
  theme?: ThemeMode;
}

export function RequestPanel({
  editorSessionId,
  draft,
  onChange,
  activeSubTab,
  onChangeActiveSubTab,
  activeCollectionName,
  activeCollectionAuth = null,
  activeFolderNames = [],
  activeRequestName,
  isSavedRequest,
  isDirty,
  isSaving,
  saveStatus,
  saveError,
  onDismissSaveError,
  workspaceReady,
  canSaveToWorkspace,
  onSave,
  onSaveAs,
  onNewRequest,
  activeEnvironmentName,
  variableContext,
  unresolvedVariables,
  canManageEnvironments,
  onOpenEnvironments,
  onOpenCollectionAuth,
  isLoading,
  onSend,
  onCancel,
  theme = "dark",
}: RequestPanelProps) {
  const [rawFormatError, setRawFormatError] = useState<string | null>(null);

  useEffect(() => {
    setRawFormatError(null);
  }, [editorSessionId]);

  const activeParamsCount = countActiveRows(draft.params);
  const activeHeadersCount = countActiveRows(draft.headers);
  const activeFormFieldsCount = countActiveRows(draft.formFields);
  const activeMultipartFieldsCount = countActiveRows(draft.multipartFields);

  const hasManualContentType = draft.headers.some(
    (h) => h.enabled && h.key.trim().toLowerCase() === "content-type"
  );
  const hasManualAuthorization = draft.headers.some(
    (h) => h.enabled && h.key.trim().toLowerCase() === "authorization"
  );
  const effectiveAuth = resolveEffectiveAuth(draft.auth, activeCollectionAuth);
  const autoContentType = getDefaultContentType(draft.bodyMode, draft.rawType);

  const canTriggerSave = isSavedRequest
    ? isDirty && !isSaving
    : canSaveToWorkspace && !isSaving;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSend();
  }

  function handleFormatRawJson() {
    if (draft.rawBody.trim() === "") {
      setRawFormatError(null);
      return;
    }
    try {
      const parsed: unknown = JSON.parse(draft.rawBody);
      const formatted = JSON.stringify(parsed, null, 2);
      onChange((prev) => ({ ...prev, rawBody: formatted }));
      setRawFormatError(null);
    } catch {
      setRawFormatError("Invalid JSON");
    }
  }

  return (
    <>
      {/* Active Request Context Bar */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b border-line bg-surface-subtle/60 px-3">
        <div className="flex min-w-0 items-center gap-2">
          {isSavedRequest && activeRequestName ? (
            (() => {
              const ancestorSegments = [
                ...(activeCollectionName ? [activeCollectionName] : []),
                ...activeFolderNames,
              ];
              const fullBreadcrumb = [
                ...ancestorSegments,
                activeRequestName,
              ].join(" / ");
              return (
                <div
                  className="flex min-w-0 items-center gap-1.5 text-xs"
                  title={fullBreadcrumb}
                >
                  {ancestorSegments.map((segment, index) => (
                    <span
                      key={`${index}-${segment}`}
                      className="flex min-w-0 items-center gap-1.5"
                    >
                      <span className="truncate text-ink-muted">{segment}</span>
                      <span className="shrink-0 text-ink-faint">/</span>
                    </span>
                  ))}
                  <span className="truncate font-medium text-ink">
                    {activeRequestName}
                  </span>
                </div>
              );
            })()
          ) : (
            <span className="truncate text-xs italic text-ink-muted">
              Unsaved Request
            </span>
          )}

          {isSaving ? (
            <span className="shrink-0 rounded-full border border-blue-500/35 bg-blue-500/15 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:text-blue-300">
              Saving...
            </span>
          ) : (
            <>
              {isDirty && (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/12 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-amber-500 dark:bg-amber-400"
                  />
                  Unsaved
                </span>
              )}
              {saveStatus === "error" ? (
                <span
                  title={saveError ?? "Save failed"}
                  className="shrink-0 rounded-full border border-rose-500/35 bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-300"
                >
                  Save failed
                </span>
              ) : !isDirty && isSavedRequest && saveStatus === "saved" ? (
                <span className="shrink-0 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  Saved
                </span>
              ) : null}
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onNewRequest}
            title="Open a new unsaved request tab"
            className="rounded border border-line-strong bg-elevated/70 px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
          >
            New
          </button>
          <button
            type="button"
            disabled={!canTriggerSave}
            onClick={onSave}
            title={
              !isSavedRequest && !workspaceReady
                ? "Select a workspace folder first to save requests"
                : !isSavedRequest && !canSaveToWorkspace
                  ? "Create a collection first to save requests"
                  : "Save request (Ctrl+S)"
            }
            className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
              isDirty && canTriggerSave
                ? "border-blue-500/60 bg-blue-600/15 text-blue-700 hover:bg-blue-600/25 dark:bg-blue-600/20 dark:text-blue-200 dark:hover:bg-blue-600/30"
                : "border-line-strong bg-elevated/70 text-ink-secondary hover:bg-hover hover:text-ink"
            }`}
          >
            {isSaving ? "Saving..." : "Save"}
          </button>
          <button
            type="button"
            disabled={!canSaveToWorkspace || isSaving}
            onClick={onSaveAs}
            title={
              !workspaceReady
                ? "Select a workspace folder first to save requests"
                : canSaveToWorkspace
                  ? "Save a copy into a collection"
                  : "Create a collection first to save requests"
            }
            className="rounded border border-line-strong bg-elevated/70 px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-45"
          >
            Save As
          </button>
        </div>
      </div>

      {saveError && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <span className="truncate">{saveError}</span>
          <button
            type="button"
            onClick={onDismissSaveError}
            aria-label="Dismiss save error"
            className="shrink-0 rounded px-1.5 py-0.5 text-rose-600 transition-colors hover:bg-rose-500/20 dark:text-rose-300"
          >
            ×
          </button>
        </div>
      )}

      {/* Request Bar */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-b border-line bg-surface-subtle/40 p-3"
      >
        <select
          value={draft.method}
          onChange={(e) =>
            onChange((prev) => ({
              ...prev,
              method: e.target.value as HTTPMethod,
            }))
          }
          aria-label="HTTP Method"
          className={`cursor-pointer rounded border border-line-strong bg-input px-2.5 py-1.5 font-mono text-xs font-semibold focus:border-blue-500 focus:outline-none ${getMethodTextClass(
            draft.method
          )}`}
        >
          {HTTP_METHODS.map((m) => (
            <option
              key={m}
              value={m}
              className="bg-surface text-ink"
            >
              {m}
            </option>
          ))}
        </select>
        <VariableInput
          value={draft.url}
          onChange={(url) => onChange((prev) => ({ ...prev, url }))}
          variableContext={variableContext}
          variant="url"
          containerClassName="flex-1"
          placeholder="https://api.example.com/v1/resource"
          ariaLabel="Request URL"
        />
        <button
          type="submit"
          disabled={isLoading || draft.url.trim() === ""}
          title="Send request (Ctrl+Enter)"
          className="inline-flex items-center gap-2 rounded bg-blue-600 px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isLoading ? "Sending..." : "Send"}
        </button>
        {isLoading && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-sm font-medium text-rose-700 transition-colors hover:bg-rose-500/25 dark:text-rose-300"
          >
            Cancel
          </button>
        )}
      </form>

      {unresolvedVariables.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800 dark:bg-amber-950/35 dark:text-amber-200"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500 dark:bg-amber-400"
            />
            <span className="text-amber-700 dark:text-amber-300">
              {activeEnvironmentName
                ? `Unresolved in "${activeEnvironmentName}":`
                : "Unresolved variables (no active environment):"}
            </span>
            {unresolvedVariables.map((name) => (
              <code
                key={name}
                className="rounded border border-amber-500/35 bg-amber-500/12 px-1.5 py-0.5 font-mono text-[11px] text-amber-900 dark:text-amber-100"
              >
                {`{{${name}}}`}
              </code>
            ))}
          </div>
          {canManageEnvironments && (
            <button
              type="button"
              onClick={onOpenEnvironments}
              className="shrink-0 cursor-pointer rounded border border-amber-500/40 bg-amber-500/12 px-2 py-0.5 text-[11px] font-medium text-amber-800 transition-colors hover:bg-amber-500/20 dark:text-amber-200 dark:hover:text-amber-100"
            >
              Manage environments
            </button>
          )}
        </div>
      )}

      {/* Request Editor Area */}
      <section className="flex min-h-0 flex-1 flex-col border-b border-line">
        <div
          role="tablist"
          aria-label="Request configuration tabs"
          className="flex shrink-0 items-center gap-1 border-b border-line bg-surface/50 px-3"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "params"}
            onClick={() => onChangeActiveSubTab("params")}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
              activeSubTab === "params"
                ? "border-blue-500 text-ink"
                : "border-transparent text-ink-muted hover:text-ink-secondary"
            }`}
          >
            <span>Params</span>
            {activeParamsCount > 0 && (
              <span className="rounded-full bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                {activeParamsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "headers"}
            onClick={() => onChangeActiveSubTab("headers")}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
              activeSubTab === "headers"
                ? "border-blue-500 text-ink"
                : "border-transparent text-ink-muted hover:text-ink-secondary"
            }`}
          >
            <span>Headers</span>
            {activeHeadersCount > 0 && (
              <span className="rounded-full bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                {activeHeadersCount}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "body"}
            onClick={() => onChangeActiveSubTab("body")}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
              activeSubTab === "body"
                ? "border-blue-500 text-ink"
                : "border-transparent text-ink-muted hover:text-ink-secondary"
            }`}
          >
            <span>Body</span>
            {draft.bodyMode === "x-www-form-urlencoded" &&
            activeFormFieldsCount > 0 ? (
              <span className="rounded-full bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                {activeFormFieldsCount}
              </span>
            ) : draft.bodyMode === "multipart/form-data" &&
              activeMultipartFieldsCount > 0 ? (
              <span className="rounded-full bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                {activeMultipartFieldsCount}
              </span>
            ) : draft.bodyMode !== "none" ? (
              <span
                aria-label="Body active"
                className="h-1.5 w-1.5 rounded-full bg-blue-500 dark:bg-blue-400"
              />
            ) : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "auth"}
            onClick={() => onChangeActiveSubTab("auth")}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
              activeSubTab === "auth"
                ? "border-blue-500 text-ink"
                : "border-transparent text-ink-muted hover:text-ink-secondary"
            }`}
          >
            <span>Auth</span>
            {effectiveAuth.type !== "none" && (
              <span
                aria-label="Auth active"
                className="h-1.5 w-1.5 rounded-full bg-blue-500 dark:bg-blue-400"
              />
            )}
          </button>
        </div>

        <div className="min-h-0 flex-1 bg-canvas">
          {activeSubTab === "params" ? (
            <KeyValueTable
              rows={draft.params}
              onChange={(params) => onChange((prev) => ({ ...prev, params }))}
              variableContext={variableContext}
              keyPlaceholder="Query param"
              valuePlaceholder="Value"
              addButtonLabel="Add parameter"
              emptyMessage="No query parameters configured."
              itemLabel="query parameter"
            />
          ) : activeSubTab === "headers" ? (
            <KeyValueTable
              rows={draft.headers}
              onChange={(headers) => onChange((prev) => ({ ...prev, headers }))}
              variableContext={variableContext}
              keyPlaceholder="Header name"
              valuePlaceholder="Value"
              addButtonLabel="Add header"
              emptyMessage="No request headers configured."
              itemLabel="request header"
            />
          ) : activeSubTab === "auth" ? (
            <AuthEditor
              auth={draft.auth}
              onChange={(auth) => onChange((prev) => ({ ...prev, auth }))}
              hasManualAuthorization={hasManualAuthorization}
              variableContext={variableContext}
              canInherit={isSavedRequest}
              collectionName={activeCollectionName}
              collectionAuth={activeCollectionAuth}
              onConfigureCollectionAuth={onOpenCollectionAuth}
            />
          ) : (
            <div className="flex h-full flex-col">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-subtle/50 px-3 py-1.5">
                <div className="flex items-center gap-3">
                  <div
                    role="radiogroup"
                    aria-label="Request body mode"
                    className="flex items-center gap-1 rounded border border-line bg-canvas p-0.5"
                  >
                    {BODY_MODES.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={draft.bodyMode === option.value}
                        onClick={() => {
                          onChange((prev) => ({
                            ...prev,
                            bodyMode: option.value,
                          }));
                          setRawFormatError(null);
                        }}
                        className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                          draft.bodyMode === option.value
                            ? "bg-elevated text-ink"
                            : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>

                  {draft.bodyMode === "raw" && (
                    <div className="flex items-center gap-2">
                      <select
                        value={draft.rawType}
                        onChange={(e) => {
                          onChange((prev) => ({
                            ...prev,
                            rawType: e.target.value as RawBodyType,
                          }));
                          setRawFormatError(null);
                        }}
                        aria-label="Raw body format"
                        className="cursor-pointer rounded border border-line-strong bg-input px-2 py-1 text-xs font-medium text-ink focus:border-blue-500 focus:outline-none"
                      >
                        {RAW_BODY_TYPES.map((option) => (
                          <option
                            key={option.value}
                            value={option.value}
                            className="bg-surface text-ink"
                          >
                            {option.label}
                          </option>
                        ))}
                      </select>

                      {draft.rawType === "json" && (
                        <button
                          type="button"
                          onClick={handleFormatRawJson}
                          className="rounded border border-line-strong bg-elevated/70 px-2 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
                        >
                          Format
                        </button>
                      )}

                      {rawFormatError && (
                        <span className="text-xs text-rose-600 dark:text-rose-400">
                          {rawFormatError}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {autoContentType && (
                  <div className="font-mono text-[11px] text-ink-muted">
                    {hasManualContentType ? (
                      <span>Content-Type overridden in Headers</span>
                    ) : (
                      <span>Auto Content-Type: {autoContentType}</span>
                    )}
                  </div>
                )}
              </div>

              <div className="min-h-0 flex-1">
                {draft.bodyMode === "none" ? (
                  <div className="flex h-full items-center justify-center p-6 text-sm text-ink-muted">
                    This request does not have a body.
                  </div>
                ) : draft.bodyMode === "raw" ? (
                  <CodeEditor
                    key={editorSessionId}
                    value={draft.rawBody}
                    onChange={(next) => {
                      onChange((prev) => ({ ...prev, rawBody: next }));
                      if (rawFormatError) {
                        setRawFormatError(null);
                      }
                    }}
                    language={draft.rawType}
                    placeholder={getRawPlaceholder(draft.rawType)}
                    ariaLabel="Request raw body editor"
                    variableContext={variableContext}
                    theme={theme}
                  />
                ) : draft.bodyMode === "x-www-form-urlencoded" ? (
                  <KeyValueTable
                    rows={draft.formFields}
                    onChange={(formFields) =>
                      onChange((prev) => ({ ...prev, formFields }))
                    }
                    variableContext={variableContext}
                    keyPlaceholder="Field name"
                    valuePlaceholder="Value"
                    addButtonLabel="Add field"
                    emptyMessage="No URL-encoded form fields configured."
                    itemLabel="form field"
                  />
                ) : (
                  <MultipartTable
                    rows={draft.multipartFields}
                    onChange={(multipartFields) =>
                      onChange((prev) => ({ ...prev, multipartFields }))
                    }
                    variableContext={variableContext}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
