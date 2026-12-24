import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CollectionSummary,
  Environment,
  EnvironmentInput,
  HTTPAuth,
  KeyValue,
} from "../../bindings/github.com/guilhermec94/request-monkey/services";
import {
  COLLECTION_AUTH_TYPES,
  type CollectionAuthType,
} from "./AuthEditor";
import { ConfirmDialog } from "./ConfirmDialog";
import {
  KeyValueTable,
  createKeyValueRow,
  type KeyValueRow,
} from "./KeyValueTable";
import { VariableInput } from "./VariableInput";
import { extractErrorMessage } from "../utils/errors";
import {
  EMPTY_EFFECTIVE_AUTH,
  normalizeCollectionAuth,
  type EffectiveAuth,
  type VariableResolutionContext,
} from "../utils/interpolation";

export type ManagerModalSection = "environments" | "collection-auth";

interface EnvironmentManagerModalProps {
  open: boolean;
  initialSection?: ManagerModalSection;
  initialCollectionId?: string | null;
  workspaceReady: boolean;
  environments: Environment[];
  activeEnvironmentId: string;
  collections: CollectionSummary[];
  variableContext: VariableResolutionContext;
  onCreateEnvironment: (name: string) => Promise<Environment>;
  onRenameEnvironment: (id: string, name: string) => Promise<Environment>;
  onUpdateEnvironment: (
    id: string,
    input: EnvironmentInput
  ) => Promise<Environment>;
  onDeleteEnvironment: (id: string) => Promise<void>;
  onSelectActiveEnvironment: (id: string) => Promise<void>;
  onUpdateCollectionAuth: (
    collectionId: string,
    auth: HTTPAuth
  ) => Promise<CollectionSummary>;
  onRequestExportEnvironment: (id: string) => void;
  onClose: () => void;
}

type PendingDiscard =
  | { type: "close" }
  | { type: "select-env"; environmentId: string }
  | { type: "select-collection"; collectionId: string }
  | { type: "switch-section"; section: ManagerModalSection };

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

function serializeCollectionAuthDraft(auth: EffectiveAuth): string {
  return JSON.stringify({
    type: auth.type,
    username: auth.username,
    password: auth.password,
    token: auth.token,
  });
}

function getCollectionAuthListBadge(type: CollectionAuthType): {
  label: string;
  className: string;
} {
  switch (type) {
    case "basic":
      return {
        label: "Basic",
        className:
          "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300",
      };
    case "bearer":
      return {
        label: "Bearer",
        className:
          "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
      };
    case "none":
      return {
        label: "None",
        className: "border-line bg-surface-subtle text-ink-muted",
      };
  }
}

export function EnvironmentManagerModal({
  open,
  initialSection = "environments",
  initialCollectionId = null,
  workspaceReady,
  environments,
  activeEnvironmentId,
  collections,
  variableContext,
  onCreateEnvironment,
  onRenameEnvironment,
  onUpdateEnvironment,
  onDeleteEnvironment,
  onSelectActiveEnvironment,
  onUpdateCollectionAuth,
  onRequestExportEnvironment,
  onClose,
}: EnvironmentManagerModalProps) {
  const [activeSection, setActiveSection] =
    useState<ManagerModalSection>(initialSection);

  // Environments state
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

  // Collection Auth state
  const [selectedCollectionId, setSelectedCollectionId] = useState<
    string | null
  >(null);
  const [draftCollectionAuth, setDraftCollectionAuth] = useState<EffectiveAuth>(
    () => ({ ...EMPTY_EFFECTIVE_AUTH })
  );
  const [collectionAuthBaseline, setCollectionAuthBaseline] = useState("");
  const [collectionAuthSavedNotice, setCollectionAuthSavedNotice] =
    useState(false);
  const [isSavingCollectionAuth, setIsSavingCollectionAuth] = useState(false);
  const [showCollectionPassword, setShowCollectionPassword] = useState(false);

  // Shared modal state
  const [pendingDiscard, setPendingDiscard] = useState<PendingDiscard | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);

  const selectedEnvironment = useMemo(
    () => environments.find((env) => env.id === selectedId) ?? null,
    [environments, selectedId]
  );

  const selectedCollection = useMemo(
    () => collections.find((col) => col.id === selectedCollectionId) ?? null,
    [collections, selectedCollectionId]
  );

  const currentSnapshot = useMemo(
    () => serializeEnvironmentDraft(draftName, draftRows),
    [draftName, draftRows]
  );
  const isEnvDirty =
    selectedEnvironment !== null && currentSnapshot !== baselineSnapshot;

  const currentCollectionAuthSnapshot = useMemo(
    () => serializeCollectionAuthDraft(draftCollectionAuth),
    [draftCollectionAuth]
  );
  const isCollectionAuthDirty =
    selectedCollection !== null &&
    currentCollectionAuthSnapshot !== collectionAuthBaseline;

  const isActiveSectionDirty =
    activeSection === "environments" ? isEnvDirty : isCollectionAuthDirty;

  const busy =
    isCreating ||
    isRenaming ||
    isSaving ||
    isDeleting ||
    isUpdatingActive ||
    isSavingCollectionAuth;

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

  const loadCollectionIntoEditor = useCallback(
    (col: CollectionSummary | null) => {
      setShowCollectionPassword(false);
      if (!col) {
        setSelectedCollectionId(null);
        setDraftCollectionAuth({ ...EMPTY_EFFECTIVE_AUTH });
        setCollectionAuthBaseline("");
        setCollectionAuthSavedNotice(false);
        return;
      }
      const normalized = normalizeCollectionAuth(col.auth);
      setSelectedCollectionId(col.id);
      setDraftCollectionAuth(normalized);
      setCollectionAuthBaseline(serializeCollectionAuthDraft(normalized));
      setCollectionAuthSavedNotice(false);
    },
    []
  );

  // Initialize selection and active section when modal opens.
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setActiveSection(initialSection);
      setError(null);
      setNewEnvName("");
      setRenamingId(null);
      setRenameValue("");
      setPendingDelete(null);
      setPendingDiscard(null);

      const initialEnv =
        environments.find((env) => env.id === activeEnvironmentId) ??
        environments[0] ??
        null;
      loadEnvironmentIntoEditor(initialEnv);

      const initialCol =
        (initialCollectionId
          ? collections.find((col) => col.id === initialCollectionId)
          : null) ??
        collections[0] ??
        null;
      loadCollectionIntoEditor(initialCol);
    }
    wasOpenRef.current = open;
  }, [
    open,
    initialSection,
    initialCollectionId,
    environments,
    activeEnvironmentId,
    collections,
    loadEnvironmentIntoEditor,
    loadCollectionIntoEditor,
  ]);

  // Keep selections valid if lists change externally.
  useEffect(() => {
    if (!open) {
      return;
    }
    if (selectedId && !environments.some((env) => env.id === selectedId)) {
      loadEnvironmentIntoEditor(environments[0] ?? null);
    }
  }, [open, environments, selectedId, loadEnvironmentIntoEditor]);

  useEffect(() => {
    if (!open) {
      return;
    }
    if (
      selectedCollectionId &&
      !collections.some((col) => col.id === selectedCollectionId)
    ) {
      loadCollectionIntoEditor(collections[0] ?? null);
    }
  }, [open, collections, selectedCollectionId, loadCollectionIntoEditor]);

  const requestClose = useCallback(() => {
    if (busy) {
      return;
    }
    if (isActiveSectionDirty) {
      setPendingDiscard({ type: "close" });
      return;
    }
    onClose();
  }, [busy, isActiveSectionDirty, onClose]);

  const handleSaveEnvironment = useCallback(async () => {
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

  const handleSaveCollectionAuth = useCallback(async () => {
    if (!selectedCollection || isSavingCollectionAuth) {
      return;
    }

    setIsSavingCollectionAuth(true);
    setError(null);
    try {
      const updated = await onUpdateCollectionAuth(selectedCollection.id, {
        type: draftCollectionAuth.type,
        username: draftCollectionAuth.username,
        password: draftCollectionAuth.password,
        token: draftCollectionAuth.token,
      });
      const normalized = normalizeCollectionAuth(updated.auth);
      setDraftCollectionAuth(normalized);
      setCollectionAuthBaseline(serializeCollectionAuthDraft(normalized));
      setCollectionAuthSavedNotice(true);
    } catch (err: unknown) {
      setError(
        extractErrorMessage(err, "Failed to save collection authentication.")
      );
    } finally {
      setIsSavingCollectionAuth(false);
    }
  }, [
    selectedCollection,
    isSavingCollectionAuth,
    draftCollectionAuth,
    onUpdateCollectionAuth,
  ]);

  useEffect(() => {
    if (!open) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented) {
        return;
      }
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
        if (activeSection === "environments") {
          if (isEnvDirty && !isSaving) {
            void handleSaveEnvironment();
          }
        } else if (isCollectionAuthDirty && !isSavingCollectionAuth) {
          void handleSaveCollectionAuth();
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    open,
    activeSection,
    pendingDelete,
    pendingDiscard,
    renamingId,
    requestClose,
    isEnvDirty,
    isSaving,
    handleSaveEnvironment,
    isCollectionAuthDirty,
    isSavingCollectionAuth,
    handleSaveCollectionAuth,
  ]);

  if (!open) {
    return null;
  }

  function handleSwitchSection(nextSection: ManagerModalSection) {
    if (nextSection === activeSection || busy) {
      return;
    }
    if (isActiveSectionDirty) {
      setPendingDiscard({ type: "switch-section", section: nextSection });
      return;
    }
    setError(null);
    setRenamingId(null);
    setRenameValue("");
    setActiveSection(nextSection);
  }

  function handleSelectEnvironment(env: Environment) {
    if (env.id === selectedId || busy) {
      return;
    }
    if (isEnvDirty) {
      setPendingDiscard({ type: "select-env", environmentId: env.id });
      return;
    }
    setError(null);
    loadEnvironmentIntoEditor(env);
  }

  function handleSelectCollection(col: CollectionSummary) {
    if (col.id === selectedCollectionId || busy) {
      return;
    }
    if (isCollectionAuthDirty) {
      setPendingDiscard({ type: "select-collection", collectionId: col.id });
      return;
    }
    setError(null);
    loadCollectionIntoEditor(col);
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
      if (!isEnvDirty) {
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
        if (!isEnvDirty) {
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

  function handleResetEnvironment() {
    if (!selectedEnvironment) {
      return;
    }
    setError(null);
    loadEnvironmentIntoEditor(selectedEnvironment);
  }

  function handleResetCollectionAuth() {
    if (!selectedCollection) {
      return;
    }
    setError(null);
    loadCollectionIntoEditor(selectedCollection);
  }

  function handleConfirmDiscard() {
    const action = pendingDiscard;
    setPendingDiscard(null);
    if (!action) {
      return;
    }
    setError(null);

    if (action.type === "close") {
      onClose();
      return;
    }

    if (action.type === "switch-section") {
      if (activeSection === "environments") {
        loadEnvironmentIntoEditor(selectedEnvironment);
      } else {
        loadCollectionIntoEditor(selectedCollection);
      }
      setRenamingId(null);
      setRenameValue("");
      setActiveSection(action.section);
      return;
    }

    if (action.type === "select-env") {
      const target =
        environments.find((env) => env.id === action.environmentId) ?? null;
      loadEnvironmentIntoEditor(target);
      return;
    }

    const targetCol =
      collections.find((col) => col.id === action.collectionId) ?? null;
    loadCollectionIntoEditor(targetCol);
  }

  const isSelectedActive =
    selectedEnvironment !== null &&
    selectedEnvironment.id === activeEnvironmentId;

  const discardDialogTitle =
    activeSection === "environments"
      ? "Discard unsaved environment changes?"
      : "Discard unsaved authentication changes?";

  const discardDialogDescription =
    activeSection === "environments"
      ? selectedEnvironment
        ? `You have unsaved changes to "${selectedEnvironment.name}". Discard them?`
        : "You have unsaved environment changes. Discard them?"
      : selectedCollection
        ? `You have unsaved authentication changes for "${selectedCollection.name}". Discard them?`
        : "You have unsaved collection authentication changes. Discard them?";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-[1px]"
      onClick={requestClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="workspace-manager-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="flex h-[min(78vh,640px)] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-line-strong bg-surface shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-line px-5 py-3">
          <div>
            <h2
              id="workspace-manager-modal-title"
              className="text-sm font-semibold text-ink"
            >
              Manage Workspace
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Configure workspace environments, variables, and collection-level
              authentication.
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={busy}
            aria-label="Close workspace manager"
            className="rounded px-2 py-1 text-base leading-none text-ink-muted transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            ×
          </button>
        </div>

        {/* Section Tabs */}
        <div
          role="tablist"
          aria-label="Workspace manager sections"
          className="flex shrink-0 items-center gap-1 border-b border-line bg-surface-subtle/50 px-5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === "environments"}
            disabled={busy}
            onClick={() => handleSwitchSection("environments")}
            className={`inline-flex cursor-pointer items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              activeSection === "environments"
                ? "border-blue-500 text-ink"
                : "border-transparent text-ink-muted hover:text-ink-secondary"
            }`}
          >
            <span>Environments</span>
            <span className="rounded-full bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
              {environments.length}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === "collection-auth"}
            disabled={busy}
            onClick={() => handleSwitchSection("collection-auth")}
            className={`inline-flex cursor-pointer items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              activeSection === "collection-auth"
                ? "border-blue-500 text-ink"
                : "border-transparent text-ink-muted hover:text-ink-secondary"
            }`}
          >
            <span>Collection Auth</span>
            <span className="rounded-full bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
              {collections.length}
            </span>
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
            Select a workspace folder before managing environments or collection
            authentication.
          </div>
        ) : activeSection === "environments" ? (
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
                                title={
                                  isActive ? "Active environment" : undefined
                                }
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
                        disabled={isEnvDirty || isSaving || isUpdatingActive}
                        title={
                          isEnvDirty
                            ? "Save changes before exporting this environment"
                            : "Export this environment as JSON"
                        }
                        className="shrink-0 rounded border border-line-strong bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Export
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {isEnvDirty ? (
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
                        onClick={handleResetEnvironment}
                        disabled={!isEnvDirty || isSaving}
                        className="rounded border border-line-strong bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveEnvironment()}
                        disabled={
                          !isEnvDirty || isSaving || draftName.trim() === ""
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
        ) : (
          <div className="flex min-h-0 flex-1">
            {/* Left pane: Collection list */}
            <aside className="flex w-64 shrink-0 flex-col border-r border-line bg-surface-subtle/60">
              <div className="shrink-0 border-b border-line px-3 py-2.5 text-[11px] font-medium uppercase tracking-wide text-ink-muted">
                Collections
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-2">
                {collections.length === 0 ? (
                  <p className="px-2 py-6 text-center text-xs text-ink-muted">
                    No collections yet. Create a collection in the sidebar to
                    configure collection authentication.
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {collections.map((col) => {
                      const isSelected = col.id === selectedCollectionId;
                      const normalized = normalizeCollectionAuth(col.auth);
                      const badge = getCollectionAuthListBadge(normalized.type);

                      return (
                        <li key={col.id}>
                          <button
                            type="button"
                            onClick={() => handleSelectCollection(col)}
                            className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-2 text-left text-xs transition-colors ${
                              isSelected
                                ? "bg-elevated text-ink"
                                : "text-ink-secondary hover:bg-hover/70 hover:text-ink"
                            }`}
                          >
                            <span className="truncate font-medium">
                              {col.name}
                            </span>
                            <span
                              className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </aside>

            {/* Right pane: Selected collection auth editor */}
            <section className="flex min-w-0 flex-1 flex-col bg-canvas">
              {!selectedCollection ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-1 p-8 text-center">
                  <p className="text-xs font-medium text-ink-secondary">
                    No collection selected
                  </p>
                  <p className="text-xs text-ink-muted">
                    Create a collection in the sidebar to configure shared
                    authentication for its requests.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line bg-surface-subtle/40 px-4 py-3">
                    <div className="min-w-0">
                      <h3 className="truncate text-xs font-semibold text-ink">
                        {selectedCollection.name}
                      </h3>
                      <p className="mt-0.5 text-[11px] text-ink-muted">
                        Applied to requests set to Inherit from collection.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {isCollectionAuthDirty ? (
                        <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                          Unsaved
                        </span>
                      ) : collectionAuthSavedNotice ? (
                        <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          Saved
                        </span>
                      ) : null}

                      <button
                        type="button"
                        onClick={handleResetCollectionAuth}
                        disabled={
                          !isCollectionAuthDirty || isSavingCollectionAuth
                        }
                        className="rounded border border-line-strong bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveCollectionAuth()}
                        disabled={
                          !isCollectionAuthDirty || isSavingCollectionAuth
                        }
                        className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {isSavingCollectionAuth ? "Saving..." : "Save"}
                      </button>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-surface-subtle/30 px-4 py-2">
                    <div
                      role="radiogroup"
                      aria-label="Collection authentication type"
                      className="flex items-center gap-1 rounded border border-line bg-canvas p-0.5"
                    >
                      {COLLECTION_AUTH_TYPES.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          role="radio"
                          aria-checked={
                            draftCollectionAuth.type === option.value
                          }
                          disabled={isSavingCollectionAuth}
                          onClick={() => {
                            setDraftCollectionAuth((prev) => ({
                              ...prev,
                              type: option.value,
                            }));
                            setCollectionAuthSavedNotice(false);
                          }}
                          className={`rounded px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                            draftCollectionAuth.type === option.value
                              ? "bg-elevated text-ink"
                              : "text-ink-muted hover:text-ink"
                          }`}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto p-4">
                    {draftCollectionAuth.type === "none" ? (
                      <div className="max-w-lg space-y-2 rounded-md border border-line bg-surface-subtle/50 p-4 text-xs text-ink-muted">
                        <p className="font-medium text-ink-secondary">
                          No collection authentication configured.
                        </p>
                        <p>
                          Requests set to{" "}
                          <span className="font-medium text-ink">
                            Inherit from collection
                          </span>{" "}
                          will not add an{" "}
                          <code className="font-mono text-[11px]">
                            Authorization
                          </code>{" "}
                          header unless configured here or overridden on the
                          request.
                        </p>
                      </div>
                    ) : draftCollectionAuth.type === "basic" ? (
                      <div className="max-w-lg space-y-3">
                        <div className="space-y-1">
                          <label
                            htmlFor="collection-auth-basic-username"
                            className="block text-xs font-medium text-ink-secondary"
                          >
                            Username
                          </label>
                          <VariableInput
                            id="collection-auth-basic-username"
                            value={draftCollectionAuth.username}
                            onChange={(username) => {
                              setDraftCollectionAuth((prev) => ({
                                ...prev,
                                username,
                              }));
                              setCollectionAuthSavedNotice(false);
                            }}
                            variableContext={variableContext}
                            variant="field"
                            placeholder="Username or {{variable}}"
                            autoComplete="off"
                          />
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor="collection-auth-basic-password"
                            className="block text-xs font-medium text-ink-secondary"
                          >
                            Password
                          </label>
                          <div className="flex items-center gap-2">
                            <VariableInput
                              id="collection-auth-basic-password"
                              value={draftCollectionAuth.password}
                              onChange={(password) => {
                                setDraftCollectionAuth((prev) => ({
                                  ...prev,
                                  password,
                                }));
                                setCollectionAuthSavedNotice(false);
                              }}
                              variableContext={variableContext}
                              variant="field"
                              containerClassName="flex-1"
                              masked={!showCollectionPassword}
                              placeholder="Password or {{variable}}"
                              autoComplete="off"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setShowCollectionPassword((prev) => !prev)
                              }
                              aria-label={
                                showCollectionPassword
                                  ? "Hide password"
                                  : "Show password"
                              }
                              className="rounded border border-line-strong bg-elevated/70 px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
                            >
                              {showCollectionPassword ? "Hide" : "Show"}
                            </button>
                          </div>
                        </div>

                        <p className="text-xs text-ink-muted">
                          Supports{" "}
                          <code className="font-mono text-[11px]">
                            {"{{variable}}"}
                          </code>{" "}
                          placeholders resolved from the active environment on
                          send. Requests with an explicit auth mode or manual{" "}
                          <code className="font-mono text-[11px]">
                            Authorization
                          </code>{" "}
                          header take precedence.
                        </p>
                      </div>
                    ) : (
                      <div className="max-w-xl space-y-3">
                        <div className="space-y-1">
                          <label
                            htmlFor="collection-auth-bearer-token"
                            className="block text-xs font-medium text-ink-secondary"
                          >
                            Token
                          </label>
                          <VariableInput
                            id="collection-auth-bearer-token"
                            value={draftCollectionAuth.token}
                            onChange={(token) => {
                              setDraftCollectionAuth((prev) => ({
                                ...prev,
                                token,
                              }));
                              setCollectionAuthSavedNotice(false);
                            }}
                            variableContext={variableContext}
                            variant="field"
                            placeholder="Enter bearer token or {{api_token}}"
                            autoComplete="off"
                          />
                        </div>

                        <p className="text-xs text-ink-muted">
                          Supports{" "}
                          <code className="font-mono text-[11px]">
                            {"{{variable}}"}
                          </code>{" "}
                          placeholders resolved from the active environment on
                          send. Requests with an explicit auth mode or manual{" "}
                          <code className="font-mono text-[11px]">
                            Authorization
                          </code>{" "}
                          header take precedence.
                        </p>
                      </div>
                    )}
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
        title={discardDialogTitle}
        description={discardDialogDescription}
        confirmLabel="Discard"
        destructive
        onConfirm={handleConfirmDiscard}
        onCancel={() => setPendingDiscard(null)}
      />
    </div>
  );
}
