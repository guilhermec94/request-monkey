import { FormEvent, useEffect, useRef, useState } from "react";
import type { CollectionSummary } from "../../bindings/github.com/guilhermec94/request-monkey/services";

interface WorkspaceSidebarProps {
  status: string;
  workspacePath: string;
  missingPath: string;
  collections: CollectionSummary[];
  isLoading: boolean;
  isPickingWorkspace: boolean;
  error: string | null;
  onDismissError: () => void;
  onSelectWorkspace: () => void;
  onCreateCollection: (name: string) => Promise<boolean>;
  onRenameCollection: (id: string, name: string) => Promise<boolean>;
  onRequestDeleteCollection: (collection: CollectionSummary) => void;
}

function getFolderName(fullPath: string): string {
  const normalized = fullPath.replace(/\\/g, "/").replace(/\/+$/, "");
  const lastSlash = normalized.lastIndexOf("/");
  if (lastSlash < 0) {
    return normalized || fullPath;
  }
  const base = normalized.slice(lastSlash + 1);
  return base || fullPath;
}

export function WorkspaceSidebar({
  status,
  workspacePath,
  missingPath,
  collections,
  isLoading,
  isPickingWorkspace,
  error,
  onDismissError,
  onSelectWorkspace,
  onCreateCollection,
  onRenameCollection,
  onRequestDeleteCollection,
}: WorkspaceSidebarProps) {
  const [isCreating, setIsCreating] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState("");
  const [isSavingNew, setIsSavingNew] = useState(false);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [isSavingRename, setIsSavingRename] = useState(false);

  const createInputRef = useRef<HTMLInputElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  const isReady = status === "ready";

  useEffect(() => {
    if (isCreating) {
      createInputRef.current?.focus();
    }
  }, [isCreating]);

  useEffect(() => {
    if (renamingId !== null) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [renamingId]);

  useEffect(() => {
    // Reset inline forms whenever the active workspace changes.
    setIsCreating(false);
    setNewCollectionName("");
    setRenamingId(null);
    setRenameValue("");
  }, [workspacePath, status]);

  function startCreate() {
    if (!isReady) {
      return;
    }
    setRenamingId(null);
    setNewCollectionName("");
    setIsCreating(true);
  }

  function cancelCreate() {
    if (isSavingNew) {
      return;
    }
    setIsCreating(false);
    setNewCollectionName("");
  }

  async function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newCollectionName.trim();
    if (trimmed === "" || isSavingNew) {
      return;
    }

    setIsSavingNew(true);
    try {
      const ok = await onCreateCollection(trimmed);
      if (ok) {
        setIsCreating(false);
        setNewCollectionName("");
      }
    } finally {
      setIsSavingNew(false);
    }
  }

  function startRename(collection: CollectionSummary) {
    setIsCreating(false);
    setRenamingId(collection.id);
    setRenameValue(collection.name);
  }

  function cancelRename() {
    if (isSavingRename) {
      return;
    }
    setRenamingId(null);
    setRenameValue("");
  }

  async function handleRenameSubmit(
    event: FormEvent<HTMLFormElement>,
    collection: CollectionSummary
  ) {
    event.preventDefault();
    const trimmed = renameValue.trim();
    if (trimmed === "" || isSavingRename) {
      return;
    }
    if (trimmed === collection.name) {
      setRenamingId(null);
      setRenameValue("");
      return;
    }

    setIsSavingRename(true);
    try {
      const ok = await onRenameCollection(collection.id, trimmed);
      if (ok) {
        setRenamingId(null);
        setRenameValue("");
      }
    } finally {
      setIsSavingRename(false);
    }
  }

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-slate-800 bg-slate-900/60">
      {/* Workspace Header */}
      <div className="shrink-0 border-b border-slate-800 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Workspace
          </span>
          <button
            type="button"
            disabled={isPickingWorkspace || isLoading}
            onClick={onSelectWorkspace}
            className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-slate-300 transition-colors hover:border-slate-600 hover:bg-slate-800 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPickingWorkspace
              ? "Opening..."
              : isReady
                ? "Switch"
                : "Select"}
          </button>
        </div>

        {isLoading ? (
          <div className="mt-1.5 text-xs text-slate-500">
            Loading workspace...
          </div>
        ) : isReady ? (
          <div className="mt-1.5 min-w-0" title={workspacePath}>
            <div className="truncate text-xs font-medium text-slate-200">
              {getFolderName(workspacePath)}
            </div>
            <div className="truncate font-mono text-[11px] text-slate-500">
              {workspacePath}
            </div>
          </div>
        ) : status === "missing" ? (
          <div className="mt-1.5 min-w-0" title={missingPath}>
            <div className="text-xs font-medium text-amber-300">
              Folder not found
            </div>
            {missingPath && (
              <div className="truncate font-mono text-[11px] text-amber-200/70">
                {missingPath}
              </div>
            )}
          </div>
        ) : (
          <div className="mt-1.5 text-xs text-slate-500">
            No workspace selected
          </div>
        )}
      </div>

      {/* Collections Section Header */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-slate-800 px-3">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Collections
          </span>
          {isReady && collections.length > 0 && (
            <span className="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
              {collections.length}
            </span>
          )}
        </div>
        <button
          type="button"
          disabled={!isReady || isLoading || isCreating}
          onClick={startCreate}
          aria-label="New collection"
          className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          + New
        </button>
      </div>

      {/* Inline Error Banner */}
      {error && (
        <div
          role="alert"
          className="flex shrink-0 items-start justify-between gap-2 border-b border-rose-500/30 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
        >
          <span className="break-words">{error}</span>
          <button
            type="button"
            onClick={onDismissError}
            aria-label="Dismiss workspace error"
            className="shrink-0 rounded px-1 text-rose-300 transition-colors hover:bg-rose-500/20"
          >
            ×
          </button>
        </div>
      )}

      {/* Collections Body */}
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {isLoading ? (
          <div className="flex h-full items-center justify-center p-4 text-xs text-slate-500">
            Loading collections...
          </div>
        ) : !isReady ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center">
            <p className="text-xs leading-relaxed text-slate-400">
              {status === "missing"
                ? "The previous workspace folder could not be found. Choose another folder to manage collections."
                : "Choose a local folder to store your collections as readable JSON files."}
            </p>
            <button
              type="button"
              disabled={isPickingWorkspace}
              onClick={onSelectWorkspace}
              className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isPickingWorkspace
                ? "Selecting..."
                : "Choose Workspace Folder"}
            </button>
          </div>
        ) : (
          <div className="space-y-1">
            {isCreating && (
              <form
                onSubmit={handleCreateSubmit}
                className="rounded border border-blue-500/50 bg-slate-900 p-2"
              >
                <input
                  ref={createInputRef}
                  type="text"
                  value={newCollectionName}
                  onChange={(e) => setNewCollectionName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      cancelCreate();
                    }
                  }}
                  placeholder="Collection name"
                  aria-label="New collection name"
                  disabled={isSavingNew}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
                <div className="mt-2 flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    disabled={isSavingNew}
                    onClick={cancelCreate}
                    className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300 transition-colors hover:bg-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingNew || newCollectionName.trim() === ""}
                    className="rounded bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSavingNew ? "Creating..." : "Create"}
                  </button>
                </div>
              </form>
            )}

            {collections.length === 0 && !isCreating ? (
              <div className="flex flex-col items-center justify-center gap-2.5 px-3 py-10 text-center">
                <p className="text-xs text-slate-500">No collections yet.</p>
                <button
                  type="button"
                  onClick={startCreate}
                  className="rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 hover:bg-slate-800"
                >
                  + Create collection
                </button>
              </div>
            ) : (
              <ul className="space-y-0.5" aria-label="Collections list">
                {collections.map((collection) => {
                  const isRenaming = renamingId === collection.id;

                  if (isRenaming) {
                    return (
                      <li
                        key={collection.id}
                        className="rounded border border-blue-500/50 bg-slate-900 p-2"
                      >
                        <form
                          onSubmit={(e) =>
                            void handleRenameSubmit(e, collection)
                          }
                        >
                          <input
                            ref={renameInputRef}
                            type="text"
                            value={renameValue}
                            onChange={(e) => setRenameValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") {
                                e.preventDefault();
                                cancelRename();
                              }
                            }}
                            aria-label={`Rename collection ${collection.name}`}
                            disabled={isSavingRename}
                            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                          />
                          <div className="mt-2 flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isSavingRename}
                              onClick={cancelRename}
                              className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300 transition-colors hover:bg-slate-700"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={
                                isSavingRename || renameValue.trim() === ""
                              }
                              className="rounded bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {isSavingRename ? "Saving..." : "Save"}
                            </button>
                          </div>
                        </form>
                      </li>
                    );
                  }

                  return (
                    <li
                      key={collection.id}
                      className="group flex items-center justify-between gap-1 rounded px-2 py-1.5 transition-colors hover:bg-slate-800/70"
                    >
                      <div
                        className="flex min-w-0 flex-1 items-center gap-2"
                        title={collection.name}
                      >
                        <span
                          aria-hidden="true"
                          className="shrink-0 text-xs text-slate-500"
                        >
                          ▸
                        </span>
                        <span className="truncate text-xs font-medium text-slate-200">
                          {collection.name}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={() => startRename(collection)}
                          aria-label={`Rename ${collection.name}`}
                          title="Rename collection"
                          className="rounded px-1.5 py-0.5 text-[11px] text-slate-400 transition-colors hover:bg-slate-700 hover:text-slate-100"
                        >
                          Rename
                        </button>
                        <button
                          type="button"
                          onClick={() => onRequestDeleteCollection(collection)}
                          aria-label={`Delete ${collection.name}`}
                          title="Delete collection"
                          className="rounded px-1.5 py-0.5 text-[11px] text-slate-400 transition-colors hover:bg-rose-500/20 hover:text-rose-300"
                        >
                          Delete
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
