import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  Environment,
  EnvironmentInput,
  KeyValue,
} from "../../bindings/github.com/guilhermec94/request-monkey/services";
import { ConfirmDialog } from "./ConfirmDialog";
import {
  KeyValueTable,
  createKeyValueRow,
  type KeyValueRow,
} from "./KeyValueTable";
import { extractErrorMessage } from "../utils/errors";

interface EnvironmentManagerModalProps {
  open: boolean;
  workspaceReady: boolean;
  environments: Environment[];
  activeEnvironmentId: string;
  onCreateEnvironment: (name: string) => Promise<Environment>;
  onRenameEnvironment: (id: string, name: string) => Promise<Environment>;
  onUpdateEnvironment: (
    id: string,
    input: EnvironmentInput
  ) => Promise<Environment>;
  onDeleteEnvironment: (id: string) => Promise<void>;
  onSelectActiveEnvironment: (id: string) => Promise<void>;
  onRequestExportEnvironment: (id: string) => void;
  onClose: () => void;
}

type PendingDiscard =
  | { type: "close" }
  | { type: "select"; environmentId: string };

function variablesToRows(variables: KeyValue[] | null | undefined): KeyValueRow[] {
  return (variables ?? []).map((item) =>
    createKeyValueRow({
      key: item.key,
      value: item.value,
      enabled: item.enabled,
    })
  );
}

function rowsToVariables(rows: KeyValueRow[]): KeyValue[] {
  return rows.map((row) => ({
    key: row.key,
    value: row.value,
    enabled: row.enabled,
  }));
}

function serializeEnvironmentDraft(name: string, rows: KeyValueRow[]): string {
  return JSON.stringify({
    name,
    variables: rows.map((r) => ({
      key: r.key,
      value: r.value,
      enabled: r.enabled,
    })),
  });
}

export function EnvironmentManagerModal({
  open,
  workspaceReady,
  environments,
  activeEnvironmentId,
  onCreateEnvironment,
  onRenameEnvironment,
  onUpdateEnvironment,
  onDeleteEnvironment,
  onSelectActiveEnvironment,
  onRequestExportEnvironment,
  onClose,
}: EnvironmentManagerModalProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftRows, setDraftRows] = useState<KeyValueRow[]>([]);
  const [baselineSnapshot, setBaselineSnapshot] = useState("");
  const [savedNotice, setSavedNotice] = useState(false);

  const [newEnvName, setNewEnvName] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [isRenaming, setIsRenaming] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [isUpdatingActive, setIsUpdatingActive] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Environment | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [pendingDiscard, setPendingDiscard] = useState<PendingDiscard | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);

  const selectedEnvironment = useMemo(
    () => environments.find((env) => env.id === selectedId) ?? null,
    [environments, selectedId]
  );

  const currentSnapshot = useMemo(
    () => serializeEnvironmentDraft(draftName, draftRows),
    [draftName, draftRows]
  );
  const isDirty = selectedEnvironment !== null && currentSnapshot !== baselineSnapshot;
  const busy = isCreating || isRenaming || isSaving || isDeleting || isUpdatingActive;

  const loadEnvironmentIntoEditor = useCallback((env: Environment | null) => {
    if (!env) {
      setSelectedId(null);
      setDraftName("");
      setDraftRows([]);
      setBaselineSnapshot("");
      setSavedNotice(false);
      return;
    }
    const rows = variablesToRows(env.variables);
    setSelectedId(env.id);
    setDraftName(env.name);
    setDraftRows(rows);
    setBaselineSnapshot(serializeEnvironmentDraft(env.name, rows));
    setSavedNotice(false);
  }, []);

  // Initialize selection when modal opens.
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setError(null);
      setNewEnvName("");
      setRenamingId(null);
      setRenameValue("");
      setPendingDelete(null);
      setPendingDiscard(null);

      const initial =
        environments.find((env) => env.id === activeEnvironmentId) ??
        environments[0] ??
        null;
      loadEnvironmentIntoEditor(initial);
    }
    wasOpenRef.current = open;
  }, [open, environments, activeEnvironmentId, loadEnvironmentIntoEditor]);

  // Keep selection valid if the list changes externally.
  useEffect(() => {
    if (!open) {
      return;
    }
    if (selectedId && !environments.some((env) => env.id === selectedId)) {
      loadEnvironmentIntoEditor(environments[0] ?? null);
    }
  }, [open, environments, selectedId, loadEnvironmentIntoEditor]);

  const requestClose = useCallback(() => {
    if (busy) {
      return;
    }
    if (isDirty) {
      setPendingDiscard({ type: "close" });
      return;
    }
    onClose();
  }, [busy, isDirty, onClose]);

  const handleSave = useCallback(async () => {
    if (!selectedEnvironment || isSaving) {
      return;
    }
    const trimmedName = draftName.trim();
    if (trimmedName === "") {
      setError("Environment name is required.");
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      const updated = await onUpdateEnvironment(selectedEnvironment.id, {
        name: trimmedName,
        variables: rowsToVariables(draftRows),
      });
      const updatedRows = variablesToRows(updated.variables);
      setDraftName(updated.name);
      setDraftRows(updatedRows);
      setBaselineSnapshot(serializeEnvironmentDraft(updated.name, updatedRows));
      setSavedNotice(true);
    } catch (err: unknown) {
      setError(extractErrorMessage(err, "Failed to save environment."));
    } finally {
      setIsSaving(false);
    }
  }, [selectedEnvironment, isSaving, draftName, draftRows, onUpdateEnvironment]);

  useEffect(() => {
    if (!open) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (pendingDelete !== null || pendingDiscard !== null) {
        return;
      }
      if (event.key === "Escape") {
        if (renamingId !== null) {
          event.preventDefault();
          setRenamingId(null);
          setRenameValue("");
          return;
        }
        event.preventDefault();
        requestClose();
        return;
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "s"
      ) {
        event.preventDefault();
        if (isDirty && !isSaving) {
          void handleSave();
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    open,
    pendingDelete,
    pendingDiscard,
    renamingId,
    requestClose,
    isDirty,
    isSaving,
    handleSave,
  ]);

  if (!open) {
    return null;
  }

  function handleSelectEnvironment(env: Environment) {
    if (env.id === selectedId || busy) {
      return;
    }
    if (isDirty) {
      setPendingDiscard({ type: "select", environmentId: env.id });
      return;
    }
    setError(null);
    loadEnvironmentIntoEditor(env);
  }

  async function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newEnvName.trim();
    if (!trimmed || isCreating) {
      return;
    }

    setIsCreating(true);
    setError(null);
    try {
      const created = await onCreateEnvironment(trimmed);
      setNewEnvName("");
      if (!isDirty) {
        loadEnvironmentIntoEditor(created);
      }
    } catch (err: unknown) {
      setError(extractErrorMessage(err, "Failed to create environment."));
    } finally {
      setIsCreating(false);
    }
  }

  function startRename(env: Environment) {
    setRenamingId(env.id);
    setRenameValue(env.name);
    setError(null);
  }

  async function handleRenameSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renamingId || isRenaming) {
      return;
    }
    const trimmed = renameValue.trim();
    if (trimmed === "") {
      setError("Environment name is required.");
      return;
    }

    setIsRenaming(true);
    setError(null);
    try {
      const renamed = await onRenameEnvironment(renamingId, trimmed);
      setRenamingId(null);
      setRenameValue("");
      if (selectedId === renamed.id) {
        if (!isDirty) {
          loadEnvironmentIntoEditor(renamed);
        } else {
          setDraftName(renamed.name);
          setBaselineSnapshot(
            serializeEnvironmentDraft(
              renamed.name,
              variablesToRows(renamed.variables)
            )
          );
        }
      }
    } catch (err: unknown) {
      setError(extractErrorMessage(err, "Failed to rename environment."));
    } finally {
      setIsRenaming(false);
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDelete || isDeleting) {
      return;
    }
    const target = pendingDelete;
    setIsDeleting(true);
    setError(null);
    try {
      await onDeleteEnvironment(target.id);
      setPendingDelete(null);
      if (selectedId === target.id) {
        const remaining = environments.filter((env) => env.id !== target.id);
        loadEnvironmentIntoEditor(remaining[0] ?? null);
      }
    } catch (err: unknown) {
      setError(extractErrorMessage(err, "Failed to delete environment."));
      setPendingDelete(null);
    } finally {
      setIsDeleting(false);
    }
  }

  async function handleToggleActive(envId: string) {
    if (isUpdatingActive) {
      return;
    }
    setIsUpdatingActive(true);
    setError(null);
    try {
      const nextId = activeEnvironmentId === envId ? "" : envId;
      await onSelectActiveEnvironment(nextId);
    } catch (err: unknown) {
      setError(
        extractErrorMessage(err, "Failed to update active environment.")
      );
    } finally {
      setIsUpdatingActive(false);
    }
  }

  function handleReset() {
    if (!selectedEnvironment) {
      return;
    }
    setError(null);
    loadEnvironmentIntoEditor(selectedEnvironment);
  }

  function handleConfirmDiscard() {
    const action = pendingDiscard;
    setPendingDiscard(null);
    if (!action) {
      return;
    }
    if (action.type === "close") {
      onClose();
      return;
    }
    const target =
      environments.find((env) => env.id === action.environmentId) ?? null;
    setError(null);
    loadEnvironmentIntoEditor(target);
  }

  const isSelectedActive =
    selectedEnvironment !== null &&
    selectedEnvironment.id === activeEnvironmentId;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-[1px]"
      onClick={requestClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="environments-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="flex h-[min(78vh,620px)] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-line-strong bg-surface shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-line px-5 py-3.5">
          <div>
            <h2
              id="environments-modal-title"
              className="text-sm font-semibold text-ink"
            >
              Environments
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Manage environments and their key-value variables for your
              workspace.
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={busy}
            aria-label="Close environments manager"
            className="rounded px-2 py-1 text-base leading-none text-ink-muted transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            ×
          </button>
        </div>

        {/* Error banner */}
        {error && (
          <div
            role="alert"
            className="flex shrink-0 items-center justify-between gap-2 border-b border-rose-500/35 bg-rose-500/10 px-5 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-200"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss error"
              className="rounded px-1.5 py-0.5 text-rose-600 hover:bg-rose-500/20 dark:text-rose-300 dark:hover:text-rose-100"
            >
              ×
            </button>
          </div>
        )}

        {/* Body */}
        {!workspaceReady ? (
          <div className="flex flex-1 items-center justify-center p-8 text-center text-xs text-ink-muted">
            Select a workspace folder before creating or editing environments.
          </div>
        ) : (
          <div className="flex min-h-0 flex-1">
            {/* Left pane: Environment list */}
            <aside className="flex w-64 shrink-0 flex-col border-r border-line bg-surface-subtle/60">
              <form
                onSubmit={(e) => void handleCreateSubmit(e)}
                className="flex shrink-0 items-center gap-1.5 border-b border-line p-2.5"
              >
                <input
                  type="text"
                  value={newEnvName}
                  onChange={(e) => setNewEnvName(e.target.value)}
                  placeholder="New environment..."
                  aria-label="New environment name"
                  disabled={isCreating}
                  className="min-w-0 flex-1 rounded border border-line-strong bg-input px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isCreating || newEnvName.trim() === ""}
                  className="shrink-0 rounded bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isCreating ? "..." : "Add"}
                </button>
              </form>

              <div className="min-h-0 flex-1 overflow-y-auto p-2">
                {environments.length === 0 ? (
                  <p className="px-2 py-6 text-center text-xs text-ink-muted">
                    No environments yet. Add one above (e.g. Local, Staging,
                    Production).
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {environments.map((env) => {
                      const isSelected = env.id === selectedId;
                      const isActive = env.id === activeEnvironmentId;
                      const isBeingRenamed = renamingId === env.id;
                      const varCount = env.variables?.length ?? 0;

                      if (isBeingRenamed) {
                        return (
                          <li key={env.id}>
                            <form
                              onSubmit={(e) => void handleRenameSubmit(e)}
                              className="flex items-center gap-1 rounded border border-blue-500/60 bg-surface p-1.5"
                            >
                              <input
                                type="text"
                                value={renameValue}
                                onChange={(e) => setRenameValue(e.target.value)}
                                aria-label="Rename environment"
                                autoFocus
                                disabled={isRenaming}
                                className="min-w-0 flex-1 rounded border border-line-strong bg-input px-1.5 py-1 text-xs text-ink focus:outline-none"
                              />
                              <button
                                type="submit"
                                disabled={
                                  isRenaming || renameValue.trim() === ""
                                }
                                className="rounded bg-blue-600 px-1.5 py-1 text-[11px] font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingId(null);
                                  setRenameValue("");
                                }}
                                disabled={isRenaming}
                                className="rounded px-1.5 py-1 text-[11px] text-ink-muted hover:bg-hover hover:text-ink"
                              >
                                ×
                              </button>
                            </form>
                          </li>
                        );
                      }

                      return (
                        <li key={env.id}>
                          <div
                            className={`group flex items-center gap-1.5 rounded px-2 py-1.5 text-xs transition-colors ${
                              isSelected
                                ? "bg-elevated text-ink"
                                : "text-ink-secondary hover:bg-hover/70 hover:text-ink"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleSelectEnvironment(env)}
                              className="flex min-w-0 flex-1 items-center gap-2 text-left"
                            >
                              <span
                                title={isActive ? "Active environment" : undefined}
                                className={`h-2 w-2 shrink-0 rounded-full ${
                                  isActive
                                    ? "bg-emerald-500 dark:bg-emerald-400"
                                    : "bg-line-strong"
                                }`}
                              />
                              <span className="truncate font-medium">
                                {env.name}
                              </span>
                              <span className="ml-auto shrink-0 text-[11px] text-ink-muted">
                                {varCount}
                              </span>
                            </button>
                            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                              <button
                                type="button"
                                onClick={() => startRename(env)}
                                title="Rename environment"
                                aria-label={`Rename ${env.name}`}
                                className="rounded px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-hover hover:text-ink"
                              >
                                Rename
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDelete(env)}
                                title="Delete environment"
                                aria-label={`Delete ${env.name}`}
                                className="rounded px-1.5 py-0.5 text-xs leading-none text-ink-muted hover:bg-rose-500/20 hover:text-rose-600 dark:hover:text-rose-300"
                              >
                                ×
                              </button>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </aside>

            {/* Right pane: Selected environment editor */}
            <section className="flex min-w-0 flex-1 flex-col bg-canvas">
              {!selectedEnvironment ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-1 p-8 text-center">
                  <p className="text-xs font-medium text-ink-secondary">
                    No environment selected
                  </p>
                  <p className="text-xs text-ink-muted">
                    Create an environment on the left to add and toggle
                    variables.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line bg-surface-subtle/40 px-4 py-3">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <input
                        type="text"
                        value={draftName}
                        onChange={(e) => {
                          setDraftName(e.target.value);
                          setSavedNotice(false);
                        }}
                        aria-label="Environment name"
                        placeholder="Environment name"
                        disabled={isSaving}
                        className="min-w-0 flex-1 rounded border border-line-strong bg-input px-2.5 py-1.5 text-xs font-medium text-ink placeholder:text-ink-muted focus:border-blue-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void handleToggleActive(selectedEnvironment.id)
                        }
                        disabled={isUpdatingActive}
                        className={`shrink-0 rounded border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                          isSelectedActive
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300"
                            : "border-line-strong bg-elevated text-ink-secondary hover:bg-hover hover:text-ink"
                        }`}
                      >
                        {isSelectedActive ? "Active" : "Set Active"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onRequestExportEnvironment(selectedEnvironment.id)
                        }
                        disabled={isDirty || isSaving || isUpdatingActive}
                        title={
                          isDirty
                            ? "Save changes before exporting this environment"
                            : "Export this environment as JSON"
                        }
                        className="shrink-0 rounded border border-line-strong bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Export
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {isDirty ? (
                        <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                          Unsaved
                        </span>
                      ) : savedNotice ? (
                        <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          Saved
                        </span>
                      ) : null}

                      <button
                        type="button"
                        onClick={handleReset}
                        disabled={!isDirty || isSaving}
                        className="rounded border border-line-strong bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSave()}
                        disabled={
                          !isDirty || isSaving || draftName.trim() === ""
                        }
                        className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {isSaving ? "Saving..." : "Save"}
                      </button>
                    </div>
                  </div>

                  <div className="min-h-0 flex-1">
                    <KeyValueTable
                      rows={draftRows}
                      onChange={(rows) => {
                        setDraftRows(rows);
                        setSavedNotice(false);
                      }}
                      keyPlaceholder="VARIABLE_NAME"
                      valuePlaceholder="Value"
                      addButtonLabel="Add variable"
                      emptyMessage="No variables in this environment yet."
                      itemLabel="variable"
                    />
                  </div>
                </>
              )}
            </section>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete environment"
        description={
          pendingDelete
            ? pendingDelete.id === activeEnvironmentId
              ? `Are you sure you want to delete "${pendingDelete.name}"? This removes its JSON file from your workspace and resets the active environment to None.`
              : `Are you sure you want to delete "${pendingDelete.name}"? This permanently removes its JSON file from your workspace folder.`
            : ""
        }
        confirmLabel={isDeleting ? "Deleting..." : "Delete"}
        destructive
        busy={isDeleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setPendingDelete(null)}
      />

      <ConfirmDialog
        open={pendingDiscard !== null}
        title="Discard unsaved environment changes?"
        description={
          selectedEnvironment
            ? `You have unsaved changes to "${selectedEnvironment.name}". Discard them?`
            : "You have unsaved environment changes. Discard them?"
        }
        confirmLabel="Discard"
        destructive
        onConfirm={handleConfirmDiscard}
        onCancel={() => setPendingDiscard(null)}
      />
    </div>
  );
}
