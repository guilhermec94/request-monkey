import { useMemo, useState } from "react";
import type {
  HTTPHeader,
  HTTPResponse,
} from "../../bindings/github.com/guilhermec94/request-monkey/services";
import { CodeEditor, type CodeEditorLanguage } from "./CodeEditor";

type ResponseTab = "body" | "headers";
type ResponseBodyView = "pretty" | "raw";

interface ResponseBodyAnalysis {
  language: CodeEditorLanguage;
  formatLabel: string;
  isJsonHeader: boolean;
  isValidJson: boolean;
  prettyBody: string;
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
  const isXmlHeader = contentTypeHeader.includes("xml") && !isJsonHeader;

  const trimmed = body.trim();
  const looksLikeJson = trimmed.startsWith("{") || trimmed.startsWith("[");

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

interface ResponsePanelProps {
  isLoading: boolean;
  response: HTTPResponse | null;
  error: string | null;
}

export function ResponsePanel({
  isLoading,
  response,
  error,
}: ResponsePanelProps) {
  const [activeResponseTab, setActiveResponseTab] =
    useState<ResponseTab>("body");
  const [responseBodyView, setResponseBodyView] =
    useState<ResponseBodyView>("pretty");

  const responseHeaders = response?.headers ?? [];
  const unresolvedVariables = response?.unresolvedVariables ?? [];

  const responseAnalysis = useMemo(() => {
    if (!response) {
      return null;
    }
    return analyzeResponseBody(response.body, response.headers ?? []);
  }, [response]);

  return (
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
            <span className="text-xs text-blue-400">Sending request...</span>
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
            <span className="text-xs text-slate-500">Status • Time • Size</span>
          )}
        </div>
      </div>

      {!isLoading && !error && response && unresolvedVariables.length > 0 && (
        <div
          role="status"
          className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-amber-500/30 bg-amber-950/35 px-3 py-1.5 text-xs text-amber-200"
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
          />
          <span className="text-amber-300">
            Sent with unresolved variables:
          </span>
          {unresolvedVariables.map((name) => (
            <code
              key={name}
              className="rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[11px] text-amber-100"
            >
              {`{{${name}}}`}
            </code>
          ))}
        </div>
      )}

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
            Enter a URL above and click Send (Ctrl+Enter) to execute a request.
          </div>
        )}
      </div>
    </section>
  );
}
