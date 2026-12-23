import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Dialogs } from "@wailsio/runtime";
import {
  HTTPService,
  WorkspaceService,
  type CollectionSummary,
  type HTTPHeader,
  type HTTPResponse,
  type KeyValue,
  type MultipartField,
  type WorkspaceState,
} from "../bindings/github.com/guilhermec94/request-monkey/services";
import {
  AuthEditor,
  DEFAULT_AUTH_CONFIG,
  type AuthConfig,
} from "./components/AuthEditor";
import {
  CodeEditor,
  type CodeEditorLanguage,
} from "./components/CodeEditor";
import { ConfirmDialog } from "./components/ConfirmDialog";
import {
  KeyValueTable,
  createKeyValueRow,
  type KeyValueRow,
} from "./components/KeyValueTable";
import {
  MultipartTable,
  createMultipartRow,
  type MultipartRow,
} from "./components/MultipartTable";
import { WorkspacePromptModal } from "./components/WorkspacePromptModal";
import { WorkspaceSidebar } from "./components/WorkspaceSidebar";

const HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

const BODY_MODES = [
  { value: "none", label: "None" },
  { value: "raw", label: "Raw" },
  { value: "x-www-form-urlencoded", label: "x-www-form-urlencoded" },
  { value: "multipart/form-data", label: "multipart/form-data" },
] as const;

const RAW_BODY_TYPES = [
  { value: "json", label: "JSON", contentType: "application/json" },
  { value: "text", label: "Text", contentType: "text/plain" },
  { value: "xml", label: "XML", contentType: "application/xml" },
] as const;

type HTTPMethod = (typeof HTTP_METHODS)[number];
type BodyMode = (typeof BODY_MODES)[number]["value"];
type RawBodyType = (typeof RAW_BODY_TYPES)[number]["value"];
type RequestTab = "params" | "headers" | "body" | "auth";
type ResponseTab = "body" | "headers";
type ResponseBodyView = "pretty" | "raw";

function getMethodTextClass(method: HTTPMethod): string {
  switch (method) {
    case "GET":
      return "text-emerald-400";
    case "POST":
      return "text-amber-400";
    case "PUT":
      return "text-sky-400";
    case "PATCH":
      return "text-violet-400";
    case "DELETE":
      return "text-rose-400";
    case "HEAD":
      return "text-cyan-400";
    case "OPTIONS":
      return "text-slate-300";
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

function getStatusBadgeClasses(statusCode: number): string {
  if (statusCode >= 200 && statusCode < 300) {
    return "border-emerald-500/30 bg-emerald-500/15 text-emerald-300";
  }
  if (statusCode >= 300 && statusCode < 400) {
    return "border-sky-500/30 bg-sky-500/15 text-sky-300";
  }
  if (statusCode >= 400 && statusCode < 500) {
    return "border-amber-500/30 bg-amber-500/15 text-amber-300";
  }
  if (statusCode >= 500) {
    return "border-rose-500/30 bg-rose-500/15 text-rose-300";
  }
  return "border-slate-700 bg-slate-800 text-slate-300";
}

function extractErrorMessage(err: unknown, fallback = "An unexpected error occurred."): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (typeof err === "string" && err.trim() !== "") {
    return err;
  }
  return fallback;
}

function isDialogCancelledError(err: unknown): boolean {
  const message =
    err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const lower = message.toLowerCase();
  return (
    lower.includes("cancelled by user") ||
    lower.includes("canceled by user") ||
    lower.includes("user cancelled") ||
    lower.includes("user canceled")
  );
}

const INITIAL_WORKSPACE_STATE: WorkspaceState = {
  status: "unconfigured",
  path: "",
  missingPath: "",
  collections: [],
};

function countActiveRows(
  rows: ReadonlyArray<{ enabled: boolean; key: string }>
): number {
  return rows.filter((row) => row.enabled && row.key.trim() !== "").length;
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

interface ResponseBodyAnalysis {
  language: CodeEditorLanguage;
  formatLabel: string;
  isJsonHeader: boolean;
  isValidJson: boolean;
  prettyBody: string;
}

function analyzeResponseBody(
  body: string,
  headers: HTTPHeader[]
): ResponseBodyAnalysis {
  const contentTypeHeader =
    headers
      .find((h) => h.key.toLowerCase() === "content-type")
      ?.value.toLowerCase() ?? "";

  const isJsonHeader =
    contentTypeHeader.includes("application/json") ||
    contentTypeHeader.includes("+json") ||
    contentTypeHeader.includes("text/json");
  const isXmlHeader =
    contentTypeHeader.includes("xml") && !isJsonHeader;

  const trimmed = body.trim();
  const looksLikeJson =
    trimmed.startsWith("{") || trimmed.startsWith("[");

  if (trimmed !== "" && (isJsonHeader || looksLikeJson)) {
    try {
      const parsed: unknown = JSON.parse(body);
      return {
        language: "json",
        formatLabel: "JSON",
        isJsonHeader,
        isValidJson: true,
        prettyBody: JSON.stringify(parsed, null, 2),
      };
    } catch {
      // Fall through when the payload is not valid JSON.
    }
  }

  if (isXmlHeader) {
    return {
      language: "xml",
      formatLabel: "XML",
      isJsonHeader: false,
      isValidJson: false,
      prettyBody: body,
    };
  }

  if (isJsonHeader) {
    return {
      language: "json",
      formatLabel: "JSON",
      isJsonHeader: true,
      isValidJson: false,
      prettyBody: body,
    };
  }

  return {
    language: "text",
    formatLabel: "Text",
    isJsonHeader: false,
    isValidJson: false,
    prettyBody: body,
  };
}

function App() {
  const [method, setMethod] = useState<HTTPMethod>("GET");
  const [url, setUrl] = useState("");
  const [params, setParams] = useState<KeyValueRow[]>(() => [
    createKeyValueRow(),
  ]);
  const [headers, setHeaders] = useState<KeyValueRow[]>(() => [
    createKeyValueRow(),
  ]);
  const [bodyMode, setBodyMode] = useState<BodyMode>("none");
  const [rawType, setRawType] = useState<RawBodyType>("json");
  const [rawBody, setRawBody] = useState("");
  const [rawFormatError, setRawFormatError] = useState<string | null>(null);
  const [formFields, setFormFields] = useState<KeyValueRow[]>(() => [
    createKeyValueRow(),
  ]);
  const [multipartFields, setMultipartFields] = useState<MultipartRow[]>(() => [
    createMultipartRow(),
  ]);
  const [auth, setAuth] = useState<AuthConfig>(() => ({
    ...DEFAULT_AUTH_CONFIG,
  }));
  const [activeRequestTab, setActiveRequestTab] =
    useState<RequestTab>("params");
  const [activeResponseTab, setActiveResponseTab] =
    useState<ResponseTab>("body");
  const [responseBodyView, setResponseBodyView] =
    useState<ResponseBodyView>("pretty");
  const [isLoading, setIsLoading] = useState(false);
  const [response, setResponse] = useState<HTTPResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeRequestId = useRef(0);

  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [workspaceState, setWorkspaceState] = useState<WorkspaceState>(
    INITIAL_WORKSPACE_STATE
  );
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [isPickingWorkspace, setIsPickingWorkspace] = useState(false);
  const [promptDismissed, setPromptDismissed] = useState(false);
  const [pendingDeleteCollection, setPendingDeleteCollection] =
    useState<CollectionSummary | null>(null);
  const [isDeletingCollection, setIsDeletingCollection] = useState(false);

  const collections = workspaceState.collections ?? [];

  useEffect(() => {
    let active = true;

    async function loadWorkspace() {
      try {
        const state = await WorkspaceService.GetWorkspaceState();
        if (!active) {
          return;
        }
        setWorkspaceState({
          ...state,
          collections: state.collections ?? [],
        });
        setWorkspaceError(null);
      } catch (err: unknown) {
        if (!active) {
          return;
        }
        setWorkspaceError(
          extractErrorMessage(err, "Failed to load workspace state.")
        );
      } finally {
        if (active) {
          setWorkspaceLoading(false);
        }
      }
    }

    void loadWorkspace();
    return () => {
      active = false;
    };
  }, []);

  async function refreshCollections() {
    const items = await WorkspaceService.ListCollections();
    setWorkspaceState((prev) => ({
      ...prev,
      collections: items ?? [],
    }));
  }

  async function handleSelectWorkspace() {
    if (isPickingWorkspace) {
      return;
    }

    setIsPickingWorkspace(true);
    setWorkspaceError(null);

    try {
      const selectedPath = await Dialogs.OpenFile({
        Title: "Select Workspace Folder",
        CanChooseDirectories: true,
        CanChooseFiles: false,
        CanCreateDirectories: true,
        AllowsMultipleSelection: false,
        Directory: workspaceState.path || undefined,
      });

      if (typeof selectedPath === "string" && selectedPath.trim() !== "") {
        const nextState = await WorkspaceService.SelectWorkspace(selectedPath);
        setWorkspaceState({
          ...nextState,
          collections: nextState.collections ?? [],
        });
        setPromptDismissed(false);
      }
    } catch (err: unknown) {
      if (!isDialogCancelledError(err)) {
        setWorkspaceError(
          extractErrorMessage(err, "Failed to select workspace folder.")
        );
      }
    } finally {
      setIsPickingWorkspace(false);
    }
  }

  async function handleCreateCollection(name: string): Promise<boolean> {
    setWorkspaceError(null);
    try {
      await WorkspaceService.CreateCollection(name);
      await refreshCollections();
      return true;
    } catch (err: unknown) {
      setWorkspaceError(
        extractErrorMessage(err, "Failed to create collection.")
      );
      return false;
    }
  }

  async function handleRenameCollection(
    id: string,
    name: string
  ): Promise<boolean> {
    setWorkspaceError(null);
    try {
      await WorkspaceService.RenameCollection(id, name);
      await refreshCollections();
      return true;
    } catch (err: unknown) {
      setWorkspaceError(
        extractErrorMessage(err, "Failed to rename collection.")
      );
      return false;
    }
  }

  async function handleConfirmDeleteCollection() {
    if (!pendingDeleteCollection || isDeletingCollection) {
      return;
    }

    setIsDeletingCollection(true);
    setWorkspaceError(null);
    try {
      await WorkspaceService.DeleteCollection(pendingDeleteCollection.id);
      await refreshCollections();
      setPendingDeleteCollection(null);
    } catch (err: unknown) {
      setWorkspaceError(
        extractErrorMessage(err, "Failed to delete collection.")
      );
      setPendingDeleteCollection(null);
    } finally {
      setIsDeletingCollection(false);
    }
  }

  const activeParamsCount = countActiveRows(params);
  const activeHeadersCount = countActiveRows(headers);
  const activeFormFieldsCount = countActiveRows(formFields);
  const activeMultipartFieldsCount = countActiveRows(multipartFields);
  const responseHeaders = response?.headers ?? [];

  const hasManualContentType = headers.some(
    (h) => h.enabled && h.key.trim().toLowerCase() === "content-type"
  );
  const hasManualAuthorization = headers.some(
    (h) => h.enabled && h.key.trim().toLowerCase() === "authorization"
  );
  const autoContentType = getDefaultContentType(bodyMode, rawType);

  const responseAnalysis = useMemo(() => {
    if (!response) {
      return null;
    }
    return analyzeResponseBody(response.body, response.headers ?? []);
  }, [response]);

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isLoading || url.trim() === "") {
      return;
    }

    const requestId = activeRequestId.current + 1;
    activeRequestId.current = requestId;

    setIsLoading(true);
    setError(null);
    setResponse(null);

    try {
      const result = await HTTPService.SendRequest({
        method,
        url,
        params: toKeyValuePayload(params),
        headers: toKeyValuePayload(headers),
        body: {
          mode: bodyMode,
          rawType,
          raw: rawBody,
          formFields: toKeyValuePayload(formFields),
          multipartFields: toMultipartPayload(multipartFields),
        },
        auth,
      });
      if (activeRequestId.current === requestId) {
        setResponse(result);
      }
    } catch (err: unknown) {
      if (activeRequestId.current === requestId) {
        setError(
          extractErrorMessage(
            err,
            "An unexpected error occurred while sending the request."
          )
        );
      }
    } finally {
      if (activeRequestId.current === requestId) {
        setIsLoading(false);
      }
    }
  }

  function handleCancel() {
    if (!isLoading) {
      return;
    }
    void HTTPService.CancelRequest().catch(() => {
      // Ignore cancel transport errors; SendRequest rejection updates UI state.
    });
  }

  function handleFormatRawJson() {
    if (rawBody.trim() === "") {
      setRawFormatError(null);
      return;
    }
    try {
      const parsed: unknown = JSON.parse(rawBody);
      setRawBody(JSON.stringify(parsed, null, 2));
      setRawFormatError(null);
    } catch {
      setRawFormatError("Invalid JSON");
    }
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900 px-4">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold tracking-tight text-slate-100">
            RequestMonkey
          </span>
        </div>
        <div className="flex items-center gap-2">
          <div className="rounded border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-xs text-slate-400">
            Environment: None
          </div>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex min-h-0 flex-1">
        {/* Workspace & Collections Sidebar */}
        <WorkspaceSidebar
          status={workspaceState.status}
          workspacePath={workspaceState.path}
          missingPath={workspaceState.missingPath}
          collections={collections}
          isLoading={workspaceLoading}
          isPickingWorkspace={isPickingWorkspace}
          error={workspaceError}
          onDismissError={() => setWorkspaceError(null)}
          onSelectWorkspace={() => void handleSelectWorkspace()}
          onCreateCollection={handleCreateCollection}
          onRenameCollection={handleRenameCollection}
          onRequestDeleteCollection={setPendingDeleteCollection}
        />

        {/* Request & Response Area */}
        <main className="flex min-w-0 flex-1 flex-col">
          {/* Request Bar */}
          <form
            onSubmit={handleSend}
            className="flex items-center gap-2 border-b border-slate-800 bg-slate-900/30 p-3"
          >
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as HTTPMethod)}
              aria-label="HTTP Method"
              className={`cursor-pointer rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs font-semibold focus:border-blue-500 focus:outline-none ${getMethodTextClass(
                method
              )}`}
            >
              {HTTP_METHODS.map((m) => (
                <option
                  key={m}
                  value={m}
                  className="bg-slate-900 text-slate-100"
                >
                  {m}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://api.example.com/v1/resource"
              aria-label="Request URL"
              spellCheck={false}
              className="flex-1 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-sm text-slate-200 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isLoading || url.trim() === ""}
              className="inline-flex items-center gap-2 rounded bg-blue-600 px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isLoading ? "Sending..." : "Send"}
            </button>
            {isLoading && (
              <button
                type="button"
                onClick={handleCancel}
                className="rounded border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-sm font-medium text-rose-300 transition-colors hover:bg-rose-500/25"
              >
                Cancel
              </button>
            )}
          </form>

          {/* Request Editor Area */}
          <section className="flex min-h-0 flex-1 flex-col border-b border-slate-800">
            <div
              role="tablist"
              aria-label="Request configuration tabs"
              className="flex shrink-0 items-center gap-1 border-b border-slate-800 px-3"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeRequestTab === "params"}
                onClick={() => setActiveRequestTab("params")}
                className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                  activeRequestTab === "params"
                    ? "border-blue-500 text-slate-100"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <span>Params</span>
                {activeParamsCount > 0 && (
                  <span className="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                    {activeParamsCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeRequestTab === "headers"}
                onClick={() => setActiveRequestTab("headers")}
                className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                  activeRequestTab === "headers"
                    ? "border-blue-500 text-slate-100"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <span>Headers</span>
                {activeHeadersCount > 0 && (
                  <span className="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                    {activeHeadersCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeRequestTab === "body"}
                onClick={() => setActiveRequestTab("body")}
                className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                  activeRequestTab === "body"
                    ? "border-blue-500 text-slate-100"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <span>Body</span>
                {bodyMode === "x-www-form-urlencoded" &&
                activeFormFieldsCount > 0 ? (
                  <span className="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                    {activeFormFieldsCount}
                  </span>
                ) : bodyMode === "multipart/form-data" &&
                  activeMultipartFieldsCount > 0 ? (
                  <span className="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                    {activeMultipartFieldsCount}
                  </span>
                ) : bodyMode !== "none" ? (
                  <span
                    aria-label="Body active"
                    className="h-1.5 w-1.5 rounded-full bg-blue-400"
                  />
                ) : null}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeRequestTab === "auth"}
                onClick={() => setActiveRequestTab("auth")}
                className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                  activeRequestTab === "auth"
                    ? "border-blue-500 text-slate-100"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <span>Auth</span>
                {auth.type !== "none" && (
                  <span
                    aria-label="Auth active"
                    className="h-1.5 w-1.5 rounded-full bg-blue-400"
                  />
                )}
              </button>
            </div>

            <div className="min-h-0 flex-1">
              {activeRequestTab === "params" ? (
                <KeyValueTable
                  rows={params}
                  onChange={setParams}
                  keyPlaceholder="Query param"
                  valuePlaceholder="Value"
                  addButtonLabel="Add parameter"
                  emptyMessage="No query parameters configured."
                  itemLabel="query parameter"
                />
              ) : activeRequestTab === "headers" ? (
                <KeyValueTable
                  rows={headers}
                  onChange={setHeaders}
                  keyPlaceholder="Header name"
                  valuePlaceholder="Value"
                  addButtonLabel="Add header"
                  emptyMessage="No request headers configured."
                  itemLabel="request header"
                />
              ) : activeRequestTab === "auth" ? (
                <AuthEditor
                  auth={auth}
                  onChange={setAuth}
                  hasManualAuthorization={hasManualAuthorization}
                />
              ) : (
                <div className="flex h-full flex-col">
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/30 px-3 py-1.5">
                    <div className="flex items-center gap-3">
                      <div
                        role="radiogroup"
                        aria-label="Request body mode"
                        className="flex items-center gap-1 rounded border border-slate-800 bg-slate-950 p-0.5"
                      >
                        {BODY_MODES.map((option) => (
                          <button
                            key={option.value}
                            type="button"
                            role="radio"
                            aria-checked={bodyMode === option.value}
                            onClick={() => {
                              setBodyMode(option.value);
                              setRawFormatError(null);
                            }}
                            className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                              bodyMode === option.value
                                ? "bg-slate-800 text-slate-100"
                                : "text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>

                      {bodyMode === "raw" && (
                        <div className="flex items-center gap-2">
                          <select
                            value={rawType}
                            onChange={(e) => {
                              setRawType(e.target.value as RawBodyType);
                              setRawFormatError(null);
                            }}
                            aria-label="Raw body format"
                            className="cursor-pointer rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-medium text-slate-200 focus:border-blue-500 focus:outline-none"
                          >
                            {RAW_BODY_TYPES.map((option) => (
                              <option
                                key={option.value}
                                value={option.value}
                                className="bg-slate-900 text-slate-100"
                              >
                                {option.label}
                              </option>
                            ))}
                          </select>

                          {rawType === "json" && (
                            <button
                              type="button"
                              onClick={handleFormatRawJson}
                              className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:bg-slate-800 hover:text-slate-100"
                            >
                              Format
                            </button>
                          )}

                          {rawFormatError && (
                            <span className="text-xs text-rose-400">
                              {rawFormatError}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {autoContentType && (
                      <div className="font-mono text-[11px] text-slate-500">
                        {hasManualContentType ? (
                          <span>Content-Type overridden in Headers</span>
                        ) : (
                          <span>Auto Content-Type: {autoContentType}</span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="min-h-0 flex-1">
                    {bodyMode === "none" ? (
                      <div className="flex h-full items-center justify-center p-6 text-sm text-slate-500">
                        This request does not have a body.
                      </div>
                    ) : bodyMode === "raw" ? (
                      <CodeEditor
                        value={rawBody}
                        onChange={(next) => {
                          setRawBody(next);
                          if (rawFormatError) {
                            setRawFormatError(null);
                          }
                        }}
                        language={rawType}
                        placeholder={getRawPlaceholder(rawType)}
                        ariaLabel="Request raw body editor"
                      />
                    ) : bodyMode === "x-www-form-urlencoded" ? (
                      <KeyValueTable
                        rows={formFields}
                        onChange={setFormFields}
                        keyPlaceholder="Field name"
                        valuePlaceholder="Value"
                        addButtonLabel="Add field"
                        emptyMessage="No URL-encoded form fields configured."
                        itemLabel="form field"
                      />
                    ) : (
                      <MultipartTable
                        rows={multipartFields}
                        onChange={setMultipartFields}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Response Area */}
          <section className="flex min-h-0 flex-1 flex-col bg-slate-950">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-800 px-3">
              <div
                role="tablist"
                aria-label="Response tabs"
                className="flex items-center gap-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeResponseTab === "body"}
                  onClick={() => setActiveResponseTab("body")}
                  className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                    activeResponseTab === "body"
                      ? "border-blue-500 text-slate-100"
                      : "border-transparent text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Body
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeResponseTab === "headers"}
                  onClick={() => setActiveResponseTab("headers")}
                  className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                    activeResponseTab === "headers"
                      ? "border-blue-500 text-slate-100"
                      : "border-transparent text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <span>Headers</span>
                  {response && (
                    <span className="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      {responseHeaders.length}
                    </span>
                  )}
                </button>
              </div>

              <div className="pr-1">
                {isLoading ? (
                  <span className="text-xs text-blue-400">
                    Sending request...
                  </span>
                ) : response ? (
                  <div className="flex items-center gap-3 text-xs">
                    <span
                      className={`rounded border px-2 py-0.5 font-mono font-semibold ${getStatusBadgeClasses(
                        response.statusCode
                      )}`}
                    >
                      {response.statusCode}
                      {response.statusText ? ` ${response.statusText}` : ""}
                    </span>
                    <span className="font-mono text-slate-300">
                      {response.elapsedMs} ms
                    </span>
                    <span className="font-mono text-slate-300">
                      {formatBytes(response.sizeBytes)}
                    </span>
                  </div>
                ) : error ? (
                  <span className="rounded border border-rose-500/30 bg-rose-500/15 px-2 py-0.5 font-mono text-xs font-medium text-rose-300">
                    Error
                  </span>
                ) : (
                  <span className="text-xs text-slate-500">
                    Status • Time • Size
                  </span>
                )}
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-hidden">
              {isLoading ? (
                <div className="flex h-full items-center justify-center gap-2 p-6 text-sm text-slate-400">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-600 border-t-blue-400" />
                  <span>Waiting for response...</span>
                </div>
              ) : error ? (
                <div className="h-full overflow-auto p-4">
                  <div
                    role="alert"
                    className="rounded border border-rose-500/30 bg-rose-950/40 p-4 text-sm text-rose-200"
                  >
                    <div className="mb-1 font-medium text-rose-300">
                      Request failed
                    </div>
                    <p className="font-mono text-xs break-words text-rose-200/90">
                      {error}
                    </p>
                  </div>
                </div>
              ) : response ? (
                activeResponseTab === "body" ? (
                  response.body.length > 0 && responseAnalysis ? (
                    <div className="flex h-full flex-col">
                      <div className="flex shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900/30 px-3 py-1.5">
                        <div className="flex items-center gap-2">
                          <div
                            role="group"
                            aria-label="Response body view mode"
                            className="flex items-center gap-1 rounded border border-slate-800 bg-slate-950 p-0.5"
                          >
                            <button
                              type="button"
                              aria-pressed={responseBodyView === "pretty"}
                              onClick={() => setResponseBodyView("pretty")}
                              className={`rounded px-2.5 py-0.5 text-xs font-medium transition-colors ${
                                responseBodyView === "pretty"
                                  ? "bg-slate-800 text-slate-100"
                                  : "text-slate-400 hover:text-slate-200"
                              }`}
                            >
                              Pretty
                            </button>
                            <button
                              type="button"
                              aria-pressed={responseBodyView === "raw"}
                              onClick={() => setResponseBodyView("raw")}
                              className={`rounded px-2.5 py-0.5 text-xs font-medium transition-colors ${
                                responseBodyView === "raw"
                                  ? "bg-slate-800 text-slate-100"
                                  : "text-slate-400 hover:text-slate-200"
                              }`}
                            >
                              Raw
                            </button>
                          </div>

                          <span className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                            {responseAnalysis.formatLabel}
                          </span>
                        </div>

                        {responseBodyView === "pretty" &&
                          responseAnalysis.isJsonHeader &&
                          !responseAnalysis.isValidJson && (
                            <span className="text-[11px] text-amber-400/90">
                              Invalid JSON — showing raw
                            </span>
                          )}
                      </div>

                      <div className="min-h-0 flex-1">
                        <CodeEditor
                          value={
                            responseBodyView === "pretty"
                              ? responseAnalysis.prettyBody
                              : response.body
                          }
                          language={
                            responseBodyView === "pretty"
                              ? responseAnalysis.language
                              : "text"
                          }
                          readOnly
                          ariaLabel="Response body viewer"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="flex h-full items-center justify-center p-6 text-sm text-slate-500">
                      (Empty response body)
                    </div>
                  )
                ) : responseHeaders.length > 0 ? (
                  <div className="h-full overflow-auto">
                    <table className="w-full border-collapse text-left">
                      <thead className="sticky top-0 z-10 bg-slate-900/95 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                        <tr className="border-b border-slate-800">
                          <th className="w-5/12 px-4 py-2">Header</th>
                          <th className="border-l border-slate-800 px-4 py-2">
                            Value
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80 font-mono text-xs">
                        {responseHeaders.map((header, index) => (
                          <tr
                            key={`${header.key}-${index}`}
                            className="hover:bg-slate-900/40"
                          >
                            <td className="px-4 py-2 align-top font-medium text-slate-300 select-text break-words">
                              {header.key}
                            </td>
                            <td className="border-l border-slate-800/80 px-4 py-2 align-top text-slate-200 select-text break-all">
                              {header.value}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="flex h-full items-center justify-center p-6 text-sm text-slate-500">
                    (No response headers)
                  </div>
                )
              ) : (
                <div className="flex h-full items-center justify-center p-6 text-sm text-slate-500">
                  Enter a URL above and click Send to execute a request.
                </div>
              )}
            </div>
          </section>
        </main>
      </div>

      <WorkspacePromptModal
        open={
          !workspaceLoading &&
          !promptDismissed &&
          (workspaceState.status === "unconfigured" ||
            workspaceState.status === "missing")
        }
        status={
          workspaceState.status === "missing" ? "missing" : "unconfigured"
        }
        missingPath={workspaceState.missingPath}
        isSelecting={isPickingWorkspace}
        error={workspaceError}
        onSelectWorkspace={() => void handleSelectWorkspace()}
        onDismiss={() => setPromptDismissed(true)}
      />

      <ConfirmDialog
        open={pendingDeleteCollection !== null}
        title="Delete collection"
        description={
          pendingDeleteCollection
            ? `Are you sure you want to delete "${pendingDeleteCollection.name}"? This permanently removes its JSON file from your workspace folder.`
            : ""
        }
        confirmLabel={isDeletingCollection ? "Deleting..." : "Delete"}
        destructive
        busy={isDeletingCollection}
        onConfirm={() => void handleConfirmDeleteCollection()}
        onCancel={() => setPendingDeleteCollection(null)}
      />
    </div>
  );
}

export default App;
