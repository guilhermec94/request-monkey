import { useEffect } from "react";
import type { ImportResult } from "../../bindings/github.com/guilhermec94/request-monkey/services";
import {
  collectImportRenameNotices,
  collectImportWarnings,
  formatCollectionCounts,
  formatImportSummary,
} from "../utils/import";

export type ImportModalState =
  | {
      status: "success";
      result: ImportResult;
    }
  | {
      status: "error";
      filePath: string;
      error: string;
    };

interface ImportResultModalProps {
  state: ImportModalState | null;
  busy: boolean;
  onImportAnother: () => void;
  onClose: () => void;
}

export function ImportResultModal({
  state,
  busy,
  onImportAnother,
  onClose,
}: ImportResultModalProps) {
  useEffect(() => {
    if (!state) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [state, busy, onClose]);

  if (!state) {
    return null;
  }

  const isSuccess = state.status === "success";
  const isPostmanCollection =
    isSuccess && state.result.sourceFormat === "postman-v2.1";
  const isPostmanEnvironment =
    isSuccess && state.result.sourceFormat === "postman-environment";
  const importedEnvs = isSuccess ? (state.result.environments ?? []) : [];
  const renameNotices = isSuccess
    ? collectImportRenameNotices(state.result)
    : [];
  const importWarnings = isSuccess ? collectImportWarnings(state.result) : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-[1px]"
      onClick={() => {
        if (!busy) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-result-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-line-strong bg-surface shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-line px-5 py-3.5">
          <div>
            <h2
              id="import-result-modal-title"
              className="text-sm font-semibold text-ink"
            >
              {isSuccess ? "Import Complete" : "Import Failed"}
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              {isSuccess
                ? "Your workspace has been updated without overwriting existing items."
                : "Could not import the selected JSON file."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close import result modal"
            className="rounded px-2 py-1 text-base leading-none text-ink-muted transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          {state.status === "success" ? (
            <>
              <div
                role="status"
                className="rounded border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-800 dark:bg-emerald-950/35 dark:text-emerald-200"
              >
                <div className="font-medium text-emerald-900 dark:text-emerald-100">
                  {formatImportSummary(state.result)}
                </div>
                <div
                  title={state.result.path}
                  className="mt-1 break-all font-mono text-[11px] text-emerald-700/90 dark:text-emerald-200/80"
                >
                  {state.result.path}
                </div>
              </div>

              {/* Imported items breakdown */}
              <div className="space-y-2 rounded border border-line bg-canvas p-3 text-xs">
                {state.result.collection && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-ink">
                      <span className="mr-1.5 rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-blue-700 dark:text-blue-300">
                        Collection
                      </span>
                      {isPostmanCollection && (
                        <span className="mr-1.5 rounded bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-orange-700 dark:text-orange-300">
                          Postman v2.1
                        </span>
                      )}
                      <span className="font-medium">
                        {state.result.collection.name}
                      </span>
                    </span>
                    <span className="shrink-0 text-[11px] text-ink-muted">
                      {formatCollectionCounts(
                        state.result.collection.requestCount,
                        state.result.collection.folderCount
                      )}
                    </span>
                  </div>
                )}

                {importedEnvs.map((env) => (
                  <div
                    key={env.id}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="min-w-0 truncate text-ink">
                      <span className="mr-1.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                        Environment
                      </span>
                      {isPostmanEnvironment && (
                        <span className="mr-1.5 rounded bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-orange-700 dark:text-orange-300">
                          Postman Environment
                        </span>
                      )}
                      <span className="font-medium">{env.name}</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-ink-muted">
                      {env.variableCount}{" "}
                      {env.variableCount === 1 ? "variable" : "variables"}
                    </span>
                  </div>
                ))}
              </div>

              {/* Import warnings / skipped features summary */}
              {importWarnings.length > 0 && (
                <div
                  role="note"
                  className="space-y-1.5 rounded border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                >
                  <div className="font-semibold text-amber-900 dark:text-amber-100">
                    {isPostmanEnvironment
                      ? `Import warnings (${importWarnings.length})`
                      : `Skipped unsupported features (${importWarnings.length})`}
                  </div>
                  <p className="text-[11px] leading-relaxed text-amber-800/90 dark:text-amber-200/85">
                    {isPostmanEnvironment
                      ? "The Postman environment was imported with the following warnings:"
                      : "The collection was imported, but the following Postman features are not supported and were omitted:"}
                  </p>
                  <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed">
                    {importWarnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Collision rename notices */}
              {renameNotices.length > 0 && (
                <div
                  role="note"
                  className="space-y-1 rounded border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                >
                  <div className="font-semibold text-amber-900 dark:text-amber-100">
                    Name collisions resolved
                  </div>
                  <ul className="list-disc space-y-0.5 pl-4 text-[11px] leading-relaxed">
                    {renameNotices.map((notice) => (
                      <li key={notice}>{notice}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <>
              <div
                role="alert"
                className="rounded border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
              >
                <div className="font-medium text-rose-800 dark:text-rose-100">
                  {state.error}
                </div>
                {state.filePath && (
                  <div
                    title={state.filePath}
                    className="mt-1.5 break-all font-mono text-[11px] text-rose-700/80 dark:text-rose-200/75"
                  >
                    {state.filePath}
                  </div>
                )}
              </div>
              <p className="text-xs leading-relaxed text-ink-muted">
                RequestMonkey supports its native JSON export format (
                <code className="rounded bg-elevated px-1 py-0.5 font-mono text-[11px] text-ink">
                  schemaVersion: 1
                </code>
                ) for collections, environments, and bundles, as well as{" "}
                <span className="font-medium text-ink-secondary">
                  Postman Collection v2.1
                </span>{" "}
                and{" "}
                <span className="font-medium text-ink-secondary">
                  Postman Environment
                </span>{" "}
                JSON files.
              </p>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-5 py-3">
          <button
            type="button"
            disabled={busy}
            onClick={onImportAnother}
            className="rounded border border-line-strong bg-elevated px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy
              ? "Importing..."
              : isSuccess
                ? "Import Another..."
                : "Choose Another File..."}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSuccess ? "Done" : "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}
