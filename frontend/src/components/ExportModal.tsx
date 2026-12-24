import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialogs } from "@wailsio/runtime";
import type {
  CollectionSummary,
  Environment,
  ExportResult,
} from "../../bindings/github.com/guilhermec94/request-monkey/services";
import { extractErrorMessage, isDialogCancelledError } from "../utils/errors";
import {
  buildSuggestedExportFilename,
  formatExportSummary,
  type ExportMode,
} from "../utils/export";

export interface ExportModalInitialTarget {
  mode: ExportMode;
  collectionId?: string;
  environmentId?: string;
}

interface ExportModalProps {
  open: boolean;
  workspaceReady: boolean;
  collections: CollectionSummary[];
  environments: Environment[];
  activeEnvironmentId: string;
  initialTarget: ExportModalInitialTarget | null;
  unsavedCollectionIds: ReadonlySet<string>;
  onExportCollection: (
    collectionId: string,
    destPath: string
  ) => Promise<ExportResult>;
  onExportEnvironment: (
    environmentId: string,
    destPath: string
  ) => Promise<ExportResult>;
  onExportBundle: (
    collectionId: string,
    environmentIds: string[],
    destPath: string
  ) => Promise<ExportResult>;
  onClose: () => void;
}

const MODE_OPTIONS: Array<{
  value: ExportMode;
  label: string;
  description: string;
}> = [
  {
    value: "collection",
    label: "Collection",
    description: "One collection with all saved requests",
  },
  {
    value: "environment",
    label: "Environment",
    description: "One environment with its variables",
  },
  {
    value: "bundle",
    label: "Bundle",
    description: "A collection + selected environments",
  },
];

export function ExportModal({
  open,
  workspaceReady,
  collections,
  environments,
  activeEnvironmentId,
  initialTarget,
  unsavedCollectionIds,
  onExportCollection,
  onExportEnvironment,
  onExportBundle,
  onClose,
}: ExportModalProps) {
  const [mode, setMode] = useState<ExportMode>("collection");
  const [selectedCollectionId, setSelectedCollectionId] = useState("");
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState("");
  const [selectedBundleEnvIds, setSelectedBundleEnvIds] = useState<string[]>(
    []
  );
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ExportResult | null>(null);

  const wasOpenRef = useRef(false);

  const resolveDefaultCollectionId = useCallback(
    (preferred?: string) => {
      if (preferred && collections.some((col) => col.id === preferred)) {
        return preferred;
      }
      return collections[0]?.id ?? "";
    },
    [collections]
  );

  const resolveDefaultEnvironmentId = useCallback(
    (preferred?: string) => {
      if (preferred && environments.some((env) => env.id === preferred)) {
        return preferred;
      }
      if (
        activeEnvironmentId &&
        environments.some((env) => env.id === activeEnvironmentId)
      ) {
        return activeEnvironmentId;
      }
      return environments[0]?.id ?? "";
    },
    [environments, activeEnvironmentId]
  );

  // Initialize selections whenever the modal transitions to open.
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setError(null);
      setLastResult(null);

      const defaultMode: ExportMode = initialTarget?.mode
        ? initialTarget.mode
        : collections.length > 0
          ? "collection"
          : environments.length > 0
            ? "environment"
            : "collection";

      const defaultColId = resolveDefaultCollectionId(
        initialTarget?.collectionId
      );
      const defaultEnvId = resolveDefaultEnvironmentId(
        initialTarget?.environmentId
      );

      setMode(defaultMode);
      setSelectedCollectionId(defaultColId);
      setSelectedEnvironmentId(defaultEnvId);
      setSelectedBundleEnvIds(defaultEnvId ? [defaultEnvId] : []);
    }
    wasOpenRef.current = open;
  }, [
    open,
    initialTarget,
    collections.length,
    environments.length,
    resolveDefaultCollectionId,
    resolveDefaultEnvironmentId,
  ]);

  // Keep selections valid if collections or environments change while open.
  useEffect(() => {
    if (!open) {
      return;
    }
    if (
      selectedCollectionId &&
      !collections.some((col) => col.id === selectedCollectionId)
    ) {
      setSelectedCollectionId(collections[0]?.id ?? "");
    }
    if (
      selectedEnvironmentId &&
      !environments.some((env) => env.id === selectedEnvironmentId)
    ) {
      setSelectedEnvironmentId(resolveDefaultEnvironmentId());
    }
    setSelectedBundleEnvIds((prev) =>
      prev.filter((id) => environments.some((env) => env.id === id))
    );
  }, [
    open,
    collections,
    environments,
    selectedCollectionId,
    selectedEnvironmentId,
    resolveDefaultEnvironmentId,
  ]);

  useEffect(() => {
    if (!open) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isExporting) {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, isExporting, onClose]);

  const selectedCollection = useMemo(
    () => collections.find((col) => col.id === selectedCollectionId) ?? null,
    [collections, selectedCollectionId]
  );

  const selectedEnvironment = useMemo(
    () => environments.find((env) => env.id === selectedEnvironmentId) ?? null,
    [environments, selectedEnvironmentId]
  );

  const includesEnvironments = mode === "environment" || mode === "bundle";

  const canExport = useMemo(() => {
    if (!workspaceReady || isExporting) {
      return false;
    }
    switch (mode) {
      case "collection":
        return selectedCollection !== null;
      case "environment":
        return selectedEnvironment !== null;
      case "bundle":
        return selectedCollection !== null && selectedBundleEnvIds.length > 0;
    }
  }, [
    workspaceReady,
    isExporting,
    mode,
    selectedCollection,
    selectedEnvironment,
    selectedBundleEnvIds.length,
  ]);

  const showUnsavedCollectionNote =
    (mode === "collection" || mode === "bundle") &&
    selectedCollectionId !== "" &&
    unsavedCollectionIds.has(selectedCollectionId);

  if (!open) {
    return null;
  }

  function handleModeChange(nextMode: ExportMode) {
    if (isExporting) {
      return;
    }
    setMode(nextMode);
    setError(null);
    setLastResult(null);
    if (nextMode === "bundle" && selectedBundleEnvIds.length === 0) {
      const fallbackEnvId = resolveDefaultEnvironmentId();
      if (fallbackEnvId) {
        setSelectedBundleEnvIds([fallbackEnvId]);
      }
    }
  }

  function toggleBundleEnvironment(envId: string) {
    setError(null);
    setLastResult(null);
    setSelectedBundleEnvIds((prev) =>
      prev.includes(envId)
        ? prev.filter((id) => id !== envId)
        : [...prev, envId]
    );
  }

  async function handleExport() {
    if (!canExport) {
      return;
    }

    const targetName =
      mode === "environment"
        ? selectedEnvironment?.name ?? ""
        : selectedCollection?.name ?? "";

    const dialogTitle =
      mode === "collection"
        ? "Export Collection"
        : mode === "environment"
          ? "Export Environment"
          : "Export Bundle";

    const dialogMessage =
      mode === "collection"
        ? `Choose where to save collection "${targetName || "Collection"}" as JSON.`
        : mode === "environment"
          ? `Choose where to save environment "${targetName || "Environment"}" as JSON.`
          : `Choose where to save bundle "${targetName || "Collection"}" as JSON.`;

    setIsExporting(true);
    setError(null);
    setLastResult(null);

    try {
      const destPath = await Dialogs.SaveFile({
        Title: dialogTitle,
        Message: dialogMessage,
        Filename: buildSuggestedExportFilename(mode, targetName),
        CanCreateDirectories: true,
        Filters: [
          {
            DisplayName: "JSON Files (*.json)",
            Pattern: "*.json",
          },
        ],
      });

      if (typeof destPath !== "string" || destPath.trim() === "") {
        return;
      }

      let result: ExportResult;
      if (mode === "collection") {
        result = await onExportCollection(selectedCollectionId, destPath);
      } else if (mode === "environment") {
        result = await onExportEnvironment(selectedEnvironmentId, destPath);
      } else {
        // Preserve display order of environments in the exported bundle.
        const orderedEnvIds = environments
          .filter((env) => selectedBundleEnvIds.includes(env.id))
          .map((env) => env.id);
        result = await onExportBundle(
          selectedCollectionId,
          orderedEnvIds,
          destPath
        );
      }

      setLastResult(result);
    } catch (err: unknown) {
      if (!isDialogCancelledError(err)) {
        setError(extractErrorMessage(err, "Failed to export JSON file."));
      }
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-[1px]"
      onClick={() => {
        if (!isExporting) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-line-strong bg-surface shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-line px-5 py-3.5">
          <div>
            <h2
              id="export-modal-title"
              className="text-sm font-semibold text-ink"
            >
              Export JSON
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Export using RequestMonkey&apos;s versioned JSON format (schema
              v1).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            aria-label="Close export modal"
            className="rounded px-2 py-1 text-base leading-none text-ink-muted transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {!workspaceReady ? (
            <p className="py-6 text-center text-xs text-ink-muted">
              Select a workspace folder before exporting collections or
              environments.
            </p>
          ) : (
            <>
              {/* Mode selector */}
              <div>
                <span className="block text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  Export Type
                </span>
                <div
                  role="radiogroup"
                  aria-label="Export type"
                  className="mt-1.5 grid grid-cols-3 gap-2"
                >
                  {MODE_OPTIONS.map((option) => {
                    const active = mode === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={isExporting}
                        onClick={() => handleModeChange(option.value)}
                        className={`cursor-pointer rounded border px-2.5 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                          active
                            ? "border-blue-500 bg-blue-600/12 text-ink dark:bg-blue-600/15"
                            : "border-line-strong bg-canvas/70 text-ink-secondary hover:bg-hover/70 hover:text-ink"
                        }`}
                      >
                        <div className="text-xs font-medium">
                          {option.label}
                        </div>
                        <div className="mt-0.5 text-[11px] leading-snug text-ink-muted">
                          {option.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Collection selector (Collection & Bundle modes) */}
              {(mode === "collection" || mode === "bundle") && (
                <div>
                  <label
                    htmlFor="export-collection-select"
                    className="block text-[11px] font-medium uppercase tracking-wider text-ink-muted"
                  >
                    Collection
                  </label>
                  {collections.length === 0 ? (
                    <div className="mt-1.5 rounded border border-line bg-canvas/70 px-3 py-2.5 text-xs text-ink-muted">
                      No collections available in this workspace.
                    </div>
                  ) : (
                    <select
                      id="export-collection-select"
                      value={selectedCollectionId}
                      disabled={isExporting}
                      onChange={(e) => {
                        setSelectedCollectionId(e.target.value);
                        setError(null);
                        setLastResult(null);
                      }}
                      className="mt-1.5 w-full rounded border border-line-strong bg-input px-3 py-2 text-xs text-ink focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {collections.map((col) => (
                        <option
                          key={col.id}
                          value={col.id}
                          className="bg-surface text-ink"
                        >
                          {col.name} ({col.requestCount}{" "}
                          {col.requestCount === 1 ? "request" : "requests"})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {/* Single environment selector (Environment mode) */}
              {mode === "environment" && (
                <div>
                  <label
                    htmlFor="export-environment-select"
                    className="block text-[11px] font-medium uppercase tracking-wider text-ink-muted"
                  >
                    Environment
                  </label>
                  {environments.length === 0 ? (
                    <div className="mt-1.5 rounded border border-line bg-canvas/70 px-3 py-2.5 text-xs text-ink-muted">
                      No environments available in this workspace.
                    </div>
                  ) : (
                    <select
                      id="export-environment-select"
                      value={selectedEnvironmentId}
                      disabled={isExporting}
                      onChange={(e) => {
                        setSelectedEnvironmentId(e.target.value);
                        setError(null);
                        setLastResult(null);
                      }}
                      className="mt-1.5 w-full rounded border border-line-strong bg-input px-3 py-2 text-xs text-ink focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {environments.map((env) => {
                        const varCount = env.variables?.length ?? 0;
                        return (
                          <option
                            key={env.id}
                            value={env.id}
                            className="bg-surface text-ink"
                          >
                            {env.name} ({varCount}{" "}
                            {varCount === 1 ? "variable" : "variables"})
                          </option>
                        );
                      })}
                    </select>
                  )}
                </div>
              )}

              {/* Multi-select environments (Bundle mode) */}
              {mode === "bundle" && (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                      Environments ({selectedBundleEnvIds.length} selected)
                    </span>
                    {environments.length > 0 && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          disabled={isExporting}
                          onClick={() => {
                            setSelectedBundleEnvIds(
                              environments.map((env) => env.id)
                            );
                            setError(null);
                            setLastResult(null);
                          }}
                          className="text-blue-600 transition-colors hover:text-blue-500 dark:text-blue-400 dark:hover:text-blue-300 disabled:opacity-50"
                        >
                          Select all
                        </button>
                        <span className="text-ink-faint">·</span>
                        <button
                          type="button"
                          disabled={
                            isExporting || selectedBundleEnvIds.length === 0
                          }
                          onClick={() => {
                            setSelectedBundleEnvIds([]);
                            setError(null);
                            setLastResult(null);
                          }}
                          className="text-ink-muted transition-colors hover:text-ink disabled:opacity-40"
                        >
                          Clear
                        </button>
                      </div>
                    )}
                  </div>

                  {environments.length === 0 ? (
                    <div className="mt-1.5 rounded border border-line bg-canvas/70 px-3 py-2.5 text-xs text-ink-muted">
                      Create at least one environment to export a bundle.
                    </div>
                  ) : (
                    <div className="mt-1.5 max-h-40 divide-y divide-line overflow-y-auto rounded border border-line-strong bg-canvas">
                      {environments.map((env) => {
                        const checked = selectedBundleEnvIds.includes(env.id);
                        const varCount = env.variables?.length ?? 0;
                        const isActive = env.id === activeEnvironmentId;
                        return (
                          <label
                            key={env.id}
                            className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs text-ink transition-colors hover:bg-surface-subtle"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isExporting}
                                onChange={() => toggleBundleEnvironment(env.id)}
                                className="h-3.5 w-3.5 cursor-pointer rounded border-line-strong bg-input accent-blue-500"
                              />
                              <span className="truncate font-medium">
                                {env.name}
                              </span>
                              {isActive && (
                                <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                                  Active
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 text-[11px] text-ink-muted">
                              {varCount} {varCount === 1 ? "var" : "vars"}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Unsaved changes reminder if active request in target collection is dirty */}
              {showUnsavedCollectionNote && (
                <div className="rounded border border-line-strong bg-surface-subtle px-3 py-2 text-xs text-ink-secondary">
                  The currently open request in this collection has unsaved
                  changes. Export includes the last saved version on disk.
                </div>
              )}

              {/* Plain-text environment warning */}
              {includesEnvironments && (
                <div
                  role="note"
                  className="rounded border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-xs leading-relaxed text-amber-800 dark:bg-amber-950/35 dark:text-amber-200"
                >
                  <span className="font-semibold text-amber-900 dark:text-amber-100">
                    Plain-text values:
                  </span>{" "}
                  Exported environment variables (including tokens, passwords,
                  and API keys) are stored in plain text. Only share exported
                  files with trusted recipients.
                </div>
              )}

              {/* Error banner */}
              {error && (
                <div
                  role="alert"
                  className="rounded border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
                >
                  {error}
                </div>
              )}

              {/* Success banner */}
              {lastResult && (
                <div
                  role="status"
                  className="rounded border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-800 dark:bg-emerald-950/35 dark:text-emerald-200"
                >
                  <div className="font-medium text-emerald-900 dark:text-emerald-100">
                    {formatExportSummary(lastResult)}
                  </div>
                  <div
                    title={lastResult.path}
                    className="mt-1 break-all font-mono text-[11px] text-emerald-700/90 dark:text-emerald-200/80"
                  >
                    {lastResult.path}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-5 py-3">
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            className="rounded border border-line-strong bg-elevated px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            {lastResult ? "Done" : "Cancel"}
          </button>
          <button
            type="button"
            disabled={!canExport}
            onClick={() => void handleExport()}
            className="rounded bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isExporting ? "Exporting..." : "Export JSON..."}
          </button>
        </div>
      </div>
    </div>
  );
}
