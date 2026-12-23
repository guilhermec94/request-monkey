import { FormEvent, useRef, useState } from "react";
import {
  HTTPService,
  type HTTPResponse,
  type KeyValue,
} from "../bindings/github.com/guilhermec94/request-monkey/services";
import {
  KeyValueTable,
  createKeyValueRow,
  type KeyValueRow,
} from "./components/KeyValueTable";

const HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

type HTTPMethod = (typeof HTTP_METHODS)[number];
type RequestTab = "params" | "headers";
type ResponseTab = "body" | "headers";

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

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (typeof err === "string" && err.trim() !== "") {
    return err;
  }
  return "An unexpected error occurred while sending the request.";
}

function countActiveRows(rows: KeyValueRow[]): number {
  return rows.filter((row) => row.enabled && row.key.trim() !== "").length;
}

function toKeyValuePayload(rows: KeyValueRow[]): KeyValue[] {
  return rows.map(({ key, value, enabled }) => ({ key, value, enabled }));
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
  const [activeRequestTab, setActiveRequestTab] =
    useState<RequestTab>("params");
  const [activeResponseTab, setActiveResponseTab] =
    useState<ResponseTab>("body");
  const [isLoading, setIsLoading] = useState(false);
  const [response, setResponse] = useState<HTTPResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeRequestId = useRef(0);

  const activeParamsCount = countActiveRows(params);
  const activeHeadersCount = countActiveRows(headers);
  const responseHeaders = response?.headers ?? [];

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
      });
      if (activeRequestId.current === requestId) {
        setResponse(result);
      }
    } catch (err: unknown) {
      if (activeRequestId.current === requestId) {
        setError(extractErrorMessage(err));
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
        {/* Sidebar Placeholder */}
        <aside className="flex w-64 shrink-0 flex-col border-r border-slate-800 bg-slate-900/60">
          <div className="flex h-10 items-center justify-between border-b border-slate-800 px-3">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Collections
            </span>
          </div>
          <div className="flex flex-1 items-center justify-center p-4 text-center text-xs text-slate-500">
            Workspace and collections will appear here.
          </div>
        </aside>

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
                disabled
                title="Coming in Slice 04"
                className="cursor-not-allowed border-b-2 border-transparent px-3 py-2 text-xs font-medium text-slate-600"
              >
                Body
              </button>
              <button
                type="button"
                disabled
                title="Coming in Slice 05"
                className="cursor-not-allowed border-b-2 border-transparent px-3 py-2 text-xs font-medium text-slate-600"
              >
                Auth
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
              ) : (
                <KeyValueTable
                  rows={headers}
                  onChange={setHeaders}
                  keyPlaceholder="Header name"
                  valuePlaceholder="Value"
                  addButtonLabel="Add header"
                  emptyMessage="No request headers configured."
                  itemLabel="request header"
                />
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

            <div className="min-h-0 flex-1 overflow-auto">
              {isLoading ? (
                <div className="flex h-full items-center justify-center gap-2 p-6 text-sm text-slate-400">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-600 border-t-blue-400" />
                  <span>Waiting for response...</span>
                </div>
              ) : error ? (
                <div className="p-4">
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
                  response.body.length > 0 ? (
                    <pre className="p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words text-slate-200 select-text">
                      {response.body}
                    </pre>
                  ) : (
                    <div className="flex h-full items-center justify-center p-6 text-sm text-slate-500">
                      (Empty response body)
                    </div>
                  )
                ) : responseHeaders.length > 0 ? (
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
    </div>
  );
}

export default App;
