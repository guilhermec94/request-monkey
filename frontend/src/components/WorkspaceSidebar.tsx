import { FormEvent, useEffect, useRef, useState } from "react";
import type {
  CollectionSummary,
  FolderSummary,
  SavedRequestSummary,
} from "../../bindings/github.com/guilhermec94/request-monkey/services";
import {
  evaluateRequestDrop,
  type DraggedRequestPayload,
  type DropTargetContainer,
} from "../utils/collectionTree";
import { CollectionItem } from "./CollectionItem";

interface WorkspaceSidebarProps {
  width: number;
  status: string;
  workspacePath: string;
  missingPath: string;
  collections: CollectionSummary[];
  expandedCollectionIds: ReadonlySet<string>;
  expandedFolderIds: ReadonlySet<string>;
  onToggleCollectionExpand: (collectionId: string) => void;
  onToggleFolderExpand: (folderId: string) => void;
  activeCollectionId: string | null;
  activeRequestId: string | null;
  dirtyRequestKeys: ReadonlySet<string>;
  isLoading: boolean;
  isPickingWorkspace: boolean;
  isImporting: boolean;
  error: string | null;
  onDismissError: () => void;
  onSelectWorkspace: () => void;
  onImportFromFile: () => void;
  onCreateCollection: (name: string) => Promise<boolean>;
  onRenameCollection: (id: string, name: string) => Promise<boolean>;
  onExportCollection: (collection: CollectionSummary) => void;
  onRequestDeleteCollection: (collection: CollectionSummary) => void;
  onCreateFolder: (
    collectionId: string,
    parentFolderId: string,
    name: string
  ) => Promise<boolean>;
  onRenameFolder: (
    collectionId: string,
    folderId: string,
    name: string
  ) => Promise<boolean>;
  onRequestDeleteFolder: (
    collection: CollectionSummary,
    folder: FolderSummary
  ) => void;
  onSelectRequest: (
    collectionId: string,
    requestId: string,
    requestName: string
  ) => void;
  onCreateRequest: (
    collectionId: string,
    folderId: string,
    name: string
  ) => Promise<boolean>;
  onRenameRequest: (
    collectionId: string,
    requestId: string,
    name: string
  ) => Promise<boolean>;
  onDuplicateRequest: (
    collectionId: string,
    requestId: string
  ) => Promise<void>;
  onMoveRequest: (
    collectionId: string,
    requestId: string,
    targetFolderId: string
  ) => Promise<boolean>;
  onRequestMoveRequest: (
    collection: CollectionSummary,
    request: SavedRequestSummary,
    currentFolderId: string
  ) => void;
  onRequestDeleteRequest: (
    collection: CollectionSummary,
    request: SavedRequestSummary
  ) => void;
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
  width,
  status,
  workspacePath,
  missingPath,
  collections,
  expandedCollectionIds,
  expandedFolderIds,
  onToggleCollectionExpand,
  onToggleFolderExpand,
  activeCollectionId,
  activeRequestId,
  dirtyRequestKeys,
  isLoading,
  isPickingWorkspace,
  isImporting,
  error,
  onDismissError,
  onSelectWorkspace,
  onImportFromFile,
  onCreateCollection,
  onRenameCollection,
  onExportCollection,
  onRequestDeleteCollection,
  onCreateFolder,
  onRenameFolder,
  onRequestDeleteFolder,
  onSelectRequest,
  onCreateRequest,
  onRenameRequest,
  onDuplicateRequest,
  onMoveRequest,
  onRequestMoveRequest,
  onRequestDeleteRequest,
}: WorkspaceSidebarProps) {
  const [isCreating, setIsCreating] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState("");
  const [isSavingNew, setIsSavingNew] = useState(false);

  const [renamingCollectionId, setRenamingCollectionId] = useState<
    string | null
  >(null);
  const [draggedRequest, setDraggedRequest] =
    useState<DraggedRequestPayload | null>(null);
  const [activeDropTarget, setActiveDropTarget] =
    useState<DropTargetContainer | null>(null);

  const createInputRef = useRef<HTMLInputElement | null>(null);

  const isReady = status === "ready";

  useEffect(() => {
    if (isCreating) {
      createInputRef.current?.focus();
    }
  }, [isCreating]);

  useEffect(() => {
    // Reset inline forms and drag state whenever the active workspace changes.
    setIsCreating(false);
    setNewCollectionName("");
    setRenamingCollectionId(null);
    setDraggedRequest(null);
    setActiveDropTarget(null);
  }, [workspacePath, status]);

  function handleDragStartRequest(payload: DraggedRequestPayload) {
    setDraggedRequest(payload);
    setActiveDropTarget(null);
  }

  function handleDragEndRequest() {
    setDraggedRequest(null);
    setActiveDropTarget(null);
  }

  function handleDragHoverTarget(target: DropTargetContainer | null) {
    setActiveDropTarget((prev) => {
      if (target === null) {
        return prev === null ? prev : null;
      }
      if (
        prev !== null &&
        prev.collectionId === target.collectionId &&
        prev.folderId === target.folderId
      ) {
        return prev;
      }
      return target;
    });
  }

  function handleDropOnTarget(
    payload: DraggedRequestPayload,
    target: DropTargetContainer
  ) {
    setDraggedRequest(null);
    setActiveDropTarget(null);
    if (!evaluateRequestDrop(payload, target).allowed) {
      return;
    }
    void onMoveRequest(
      payload.collectionId,
      payload.requestId,
      target.folderId
    );
  }

  function startCreate() {
    if (!isReady) {
      return;
    }
    setRenamingCollectionId(null);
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

  return (
    <aside
      style={{ width: `${width}px` }}
      className="flex min-w-0 shrink-0 flex-col border-r border-line bg-surface"
    >
      {/* Workspace Header */}
      <div className="shrink-0 border-b border-line px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            Workspace
          </span>
          <button
            type="button"
            disabled={isPickingWorkspace || isLoading}
            onClick={onSelectWorkspace}
            className="rounded border border-line-strong bg-elevated/70 px-2 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPickingWorkspace
              ? "Opening..."
              : isReady
                ? "Switch"
                : "Select"}
          </button>
        </div>

        {isLoading ? (
          <div className="mt-1.5 text-xs text-ink-muted">
            Loading workspace...
          </div>
        ) : isReady ? (
          <div className="mt-1.5 min-w-0" title={workspacePath}>
            <div className="truncate text-xs font-medium text-ink">
              {getFolderName(workspacePath)}
            </div>
            <div className="truncate font-mono text-[11px] text-ink-muted">
              {workspacePath}
            </div>
          </div>
        ) : status === "missing" ? (
          <div className="mt-1.5 min-w-0" title={missingPath}>
            <div className="text-xs font-medium text-amber-700 dark:text-amber-300">
              Folder not found
            </div>
            {missingPath && (
              <div className="truncate font-mono text-[11px] text-amber-700/80 dark:text-amber-200/70">
                {missingPath}
              </div>
            )}
          </div>
        ) : (
          <div className="mt-1.5 text-xs text-ink-muted">
            No workspace selected
          </div>
        )}
      </div>

      {/* Collections Section Header */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-line px-3">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium uppercase tracking-wider text-ink-muted">
            Collections
          </span>
          {isReady && collections.length > 0 && (
            <span className="rounded-full bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
              {collections.length}
            </span>
          )}
        </div>
        <button
          type="button"
          disabled={!isReady || isLoading || isCreating}
          onClick={startCreate}
          aria-label="New collection"
          className="rounded border border-line-strong bg-elevated/70 px-2 py-0.5 text-xs font-medium text-ink transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40"
        >
          + New
        </button>
      </div>

      {/* Inline Error Banner */}
      {error && (
        <div
          role="alert"
          className="flex shrink-0 items-start justify-between gap-2 border-b border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <span className="break-words">{error}</span>
          <button
            type="button"
            onClick={onDismissError}
            aria-label="Dismiss workspace error"
            className="shrink-0 rounded px-1 text-rose-600 transition-colors hover:bg-rose-500/20 dark:text-rose-300"
          >
            ×
          </button>
        </div>
      )}

      {/* Collections Body */}
      <div
        className="min-h-0 flex-1 overflow-y-auto p-2"
        onDragLeave={(e) => {
          const related = e.relatedTarget as Node | null;
          if (!related || !e.currentTarget.contains(related)) {
            handleDragHoverTarget(null);
          }
        }}
      >
        {isLoading ? (
          <div className="flex h-full items-center justify-center p-4 text-xs text-ink-muted">
            Loading collections...
          </div>
        ) : !isReady ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center">
            <p className="text-xs leading-relaxed text-ink-muted">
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
                className="rounded border border-blue-500/50 bg-surface-subtle p-2"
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
                  className="w-full rounded border border-line-strong bg-input px-2 py-1 text-xs text-ink placeholder:text-ink-muted focus:border-blue-500 focus:outline-none"
                />
                <div className="mt-2 flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    disabled={isSavingNew}
                    onClick={cancelCreate}
                    className="rounded border border-line-strong bg-elevated px-2 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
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
                <p className="text-xs text-ink-muted">No collections yet.</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={startCreate}
                    className="rounded border border-line-strong bg-elevated/70 px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-hover"
                  >
                    + Create collection
                  </button>
                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={onImportFromFile}
                    className="rounded border border-line-strong bg-elevated/70 px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isImporting ? "Importing..." : "Import JSON"}
                  </button>
                </div>
              </div>
            ) : (
              <ul className="space-y-0.5" aria-label="Collections list">
                {collections.map((collection) => (
                  <CollectionItem
                    key={collection.id}
                    collection={collection}
                    isExpanded={expandedCollectionIds.has(collection.id)}
                    expandedFolderIds={expandedFolderIds}
                    onToggleExpand={() =>
                      onToggleCollectionExpand(collection.id)
                    }
                    onToggleFolderExpand={onToggleFolderExpand}
                    isRenamingCollection={
                      renamingCollectionId === collection.id
                    }
                    onStartRenameCollection={() => {
                      setIsCreating(false);
                      setRenamingCollectionId(collection.id);
                    }}
                    onCancelRenameCollection={() =>
                      setRenamingCollectionId(null)
                    }
                    onRenameCollection={onRenameCollection}
                    onExportCollection={onExportCollection}
                    onRequestDeleteCollection={onRequestDeleteCollection}
                    onCreateFolder={onCreateFolder}
                    onRenameFolder={onRenameFolder}
                    onRequestDeleteFolder={onRequestDeleteFolder}
                    activeCollectionId={activeCollectionId}
                    activeRequestId={activeRequestId}
                    dirtyRequestKeys={dirtyRequestKeys}
                    onSelectRequest={onSelectRequest}
                    onCreateRequest={onCreateRequest}
                    onRenameRequest={onRenameRequest}
                    onDuplicateRequest={onDuplicateRequest}
                    onRequestMoveRequest={onRequestMoveRequest}
                    onRequestDeleteRequest={onRequestDeleteRequest}
                    draggedRequest={draggedRequest}
                    activeDropTarget={activeDropTarget}
                    onDragStartRequest={handleDragStartRequest}
                    onDragEndRequest={handleDragEndRequest}
                    onDragHoverTarget={handleDragHoverTarget}
                    onDropOnTarget={handleDropOnTarget}
                  />
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
