import {
  FormEvent,
  useEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import type {
  CollectionSummary,
  FolderSummary,
  SavedRequestSummary,
} from "../../bindings/github.com/guilhermec94/request-monkey/services";
import { getMethodTextClass } from "./RequestPanel";
import {
  REQUEST_DRAG_MIME_TYPE,
  evaluateRequestDrop,
  parseDraggedRequest,
  serializeDraggedRequest,
  type DraggedRequestPayload,
  type DropTargetContainer,
  type RequestDropEvaluation,
} from "../utils/collectionTree";
import { makeSavedRequestKey } from "../utils/requestTabs";

function isSameDropTarget(
  a: DropTargetContainer | null,
  b: DropTargetContainer
): boolean {
  return (
    a !== null &&
    a.collectionId === b.collectionId &&
    a.folderId === b.folderId
  );
}

function getDropHighlightClass(
  evaluation: RequestDropEvaluation | null
): string {
  if (!evaluation) {
    return "";
  }
  if (evaluation.reason === "ok") {
    return "bg-blue-500/15 ring-1 ring-inset ring-blue-500/70";
  }
  if (evaluation.reason === "cross-collection") {
    return "bg-rose-500/10 ring-1 ring-inset ring-rose-500/50 cursor-not-allowed";
  }
  if (evaluation.reason === "same-container") {
    return "ring-1 ring-inset ring-line-strong/80";
  }
  return "";
}

function DropStatusBadge({
  evaluation,
}: {
  evaluation: RequestDropEvaluation | null;
}) {
  if (!evaluation || evaluation.reason === "none") {
    return null;
  }
  if (evaluation.reason === "ok") {
    return (
      <span className="shrink-0 rounded bg-blue-600/20 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:text-blue-300">
        Drop here
      </span>
    );
  }
  if (evaluation.reason === "cross-collection") {
    return (
      <span className="shrink-0 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 dark:text-rose-300">
        Same collection only
      </span>
    );
  }
  return (
    <span className="shrink-0 rounded bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
      Current
    </span>
  );
}

interface CollectionItemProps {
  collection: CollectionSummary;
  isExpanded: boolean;
  expandedFolderIds: ReadonlySet<string>;
  onToggleExpand: () => void;
  onToggleFolderExpand: (folderId: string) => void;
  isRenamingCollection: boolean;
  onStartRenameCollection: () => void;
  onCancelRenameCollection: () => void;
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
  activeCollectionId: string | null;
  activeRequestId: string | null;
  dirtyRequestKeys: ReadonlySet<string>;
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
  onRequestMoveRequest: (
    collection: CollectionSummary,
    request: SavedRequestSummary,
    currentFolderId: string
  ) => void;
  onRequestDeleteRequest: (
    collection: CollectionSummary,
    request: SavedRequestSummary
  ) => void;
  draggedRequest: DraggedRequestPayload | null;
  activeDropTarget: DropTargetContainer | null;
  onDragStartRequest: (payload: DraggedRequestPayload) => void;
  onDragEndRequest: () => void;
  onDragHoverTarget: (target: DropTargetContainer | null) => void;
  onDropOnTarget: (
    payload: DraggedRequestPayload,
    target: DropTargetContainer
  ) => void;
}

interface InlineNameFormProps {
  initialValue?: string;
  placeholder: string;
  ariaLabel: string;
  submitLabel: string;
  submittingLabel: string;
  selectAllOnFocus?: boolean;
  onSubmit: (trimmedName: string) => Promise<boolean>;
  onCancel: () => void;
}

function InlineNameForm({
  initialValue = "",
  placeholder,
  ariaLabel,
  submitLabel,
  submittingLabel,
  selectAllOnFocus = false,
  onSubmit,
  onCancel,
}: InlineNameFormProps) {
  const [value, setValue] = useState(initialValue);
  const [isSaving, setIsSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    if (selectAllOnFocus) {
      inputRef.current?.select();
    }
  }, [selectAllOnFocus]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = value.trim();
    if (trimmed === "" || isSaving) {
      return;
    }
    if (selectAllOnFocus && trimmed === initialValue.trim()) {
      onCancel();
      return;
    }

    setIsSaving(true);
    try {
      const ok = await onSubmit(trimmed);
      if (ok) {
        onCancel();
      }
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="my-1 rounded border border-blue-500/50 bg-surface-subtle p-2"
    >
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !isSaving) {
            e.preventDefault();
            onCancel();
          }
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        disabled={isSaving}
        className="w-full rounded border border-line-strong bg-input px-2 py-1 text-xs text-ink placeholder:text-ink-muted focus:border-blue-500 focus:outline-none"
      />
      <div className="mt-2 flex items-center justify-end gap-1.5">
        <button
          type="button"
          disabled={isSaving}
          onClick={onCancel}
          className="rounded border border-line-strong bg-elevated px-2 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={isSaving || value.trim() === ""}
          className="rounded bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSaving ? submittingLabel : submitLabel}
        </button>
      </div>
    </form>
  );
}

interface RequestRowItemProps {
  collection: CollectionSummary;
  request: SavedRequestSummary;
  sourceFolderId: string;
  isActive: boolean;
  isDirty: boolean;
  isDragging: boolean;
  isAnyDragging: boolean;
  onSelectRequest: (
    collectionId: string,
    requestId: string,
    requestName: string
  ) => void;
  onRenameRequest: (
    collectionId: string,
    requestId: string,
    name: string
  ) => Promise<boolean>;
  onDuplicateRequest: (
    collectionId: string,
    requestId: string
  ) => Promise<void>;
  onRequestMoveRequest: (
    collection: CollectionSummary,
    request: SavedRequestSummary,
    currentFolderId: string
  ) => void;
  onRequestDeleteRequest: (
    collection: CollectionSummary,
    request: SavedRequestSummary
  ) => void;
  onDragStartRequest: (payload: DraggedRequestPayload) => void;
  onDragEndRequest: () => void;
}

function RequestRowItem({
  collection,
  request,
  sourceFolderId,
  isActive,
  isDirty,
  isDragging,
  isAnyDragging,
  onSelectRequest,
  onRenameRequest,
  onDuplicateRequest,
  onRequestMoveRequest,
  onRequestDeleteRequest,
  onDragStartRequest,
  onDragEndRequest,
}: RequestRowItemProps) {
  const [isRenaming, setIsRenaming] = useState(false);
  const [isDuplicating, setIsDuplicating] = useState(false);

  if (isRenaming) {
    return (
      <li>
        <InlineNameForm
          initialValue={request.name}
          placeholder="Request name"
          ariaLabel={`Rename request ${request.name}`}
          submitLabel="Save"
          submittingLabel="Saving..."
          selectAllOnFocus
          onSubmit={(trimmed) =>
            onRenameRequest(collection.id, request.id, trimmed)
          }
          onCancel={() => setIsRenaming(false)}
        />
      </li>
    );
  }

  async function handleDuplicate() {
    if (isDuplicating) {
      return;
    }
    setIsDuplicating(true);
    try {
      await onDuplicateRequest(collection.id, request.id);
    } finally {
      setIsDuplicating(false);
    }
  }

  function handleDragStart(event: DragEvent<HTMLLIElement>) {
    const payload: DraggedRequestPayload = {
      collectionId: collection.id,
      requestId: request.id,
      sourceFolderId,
    };
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(
      REQUEST_DRAG_MIME_TYPE,
      serializeDraggedRequest(payload)
    );
    event.dataTransfer.setData("text/plain", request.name);
    onDragStartRequest(payload);
  }

  return (
    <li
      draggable={!isRenaming}
      onDragStart={handleDragStart}
      onDragEnd={onDragEndRequest}
      className={`group relative flex items-center justify-between gap-1 rounded px-1.5 py-1 transition-colors ${
        isActive
          ? "bg-blue-600/15 text-ink ring-1 ring-inset ring-blue-500/40 dark:bg-blue-600/20"
          : "text-ink-secondary hover:bg-hover/70 hover:text-ink"
      } ${isDragging ? "opacity-45" : ""}`}
    >
      <button
        type="button"
        onClick={() =>
          onSelectRequest(collection.id, request.id, request.name)
        }
        title={
          request.url
            ? `${request.method} ${request.name}\n${request.url}`
            : `${request.method} ${request.name}`
        }
        className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-left"
      >
        <span
          className={`w-11 shrink-0 font-mono text-[10px] font-semibold ${getMethodTextClass(
            request.method
          )}`}
        >
          {request.method}
        </span>
        <span className="truncate text-xs">{request.name}</span>
        {isDirty && (
          <span
            aria-label="Unsaved changes"
            title="Unsaved changes"
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500 dark:bg-amber-400"
          />
        )}
      </button>

      {!isAnyDragging && (
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          <button
            type="button"
            onClick={() =>
              onRequestMoveRequest(collection, request, sourceFolderId)
            }
            aria-label={`Move ${request.name} to folder`}
            title="Move to folder"
            className="rounded p-1 text-ink-muted transition-colors hover:bg-hover hover:text-ink"
          >
            <svg
              className="h-3 w-3"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.35"
              aria-hidden="true"
            >
              <path
                d="M2.25 4.25A1.25 1.25 0 0 1 3.5 3h2.6l1.1 1.35h5.3a1.25 1.25 0 0 1 1.25 1.25v6.15A1.25 1.25 0 0 1 12.5 13h-9a1.25 1.25 0 0 1-1.25-1.25v-7.5Z"
                strokeLinejoin="round"
              />
              <path
                d="M6.25 8.75h3.5m0 0-1.35-1.35m1.35 1.35-1.35 1.35"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            disabled={isDuplicating}
            onClick={() => void handleDuplicate()}
            aria-label={`Duplicate ${request.name}`}
            title="Duplicate request"
            className="rounded p-1 text-ink-muted transition-colors hover:bg-hover hover:text-ink disabled:opacity-50"
          >
            <svg
              className="h-3 w-3"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              aria-hidden="true"
            >
              <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1" />
              <path d="M10.5 5.5V3.8a1 1 0 0 0-1-1H3.8a1 1 0 0 0-1 1v5.7a1 1 0 0 0 1 1h1.7" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => setIsRenaming(true)}
            aria-label={`Rename ${request.name}`}
            title="Rename request"
            className="rounded p-1 text-ink-muted transition-colors hover:bg-hover hover:text-ink"
          >
            <svg
              className="h-3 w-3"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              aria-hidden="true"
            >
              <path
                d="M11.3 2.7a1.4 1.4 0 0 1 2 2L5.6 12.4 2.5 13.5l1.1-3.1 7.7-7.7Z"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => onRequestDeleteRequest(collection, request)}
            aria-label={`Delete ${request.name}`}
            title="Delete request"
            className="rounded p-1 text-ink-muted transition-colors hover:bg-rose-500/20 hover:text-rose-600 dark:hover:text-rose-300"
          >
            <svg
              className="h-3 w-3"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              aria-hidden="true"
            >
              <path
                d="M3.5 4.5h9M6 4.5V3.2a.7.7 0 0 1 .7-.7h2.6a.7.7 0 0 1 .7.7v1.3m-5 0 .6 8a.8.8 0 0 0 .8.8h3.2a.8.8 0 0 0 .8-.8l.6-8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      )}
    </li>
  );
}

interface FolderTreeItemProps {
  collection: CollectionSummary;
  folder: FolderSummary;
  expandedFolderIds: ReadonlySet<string>;
  onToggleFolderExpand: (folderId: string) => void;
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
  activeCollectionId: string | null;
  activeRequestId: string | null;
  dirtyRequestKeys: ReadonlySet<string>;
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
  onRequestMoveRequest: (
    collection: CollectionSummary,
    request: SavedRequestSummary,
    currentFolderId: string
  ) => void;
  onRequestDeleteRequest: (
    collection: CollectionSummary,
    request: SavedRequestSummary
  ) => void;
  draggedRequest: DraggedRequestPayload | null;
  activeDropTarget: DropTargetContainer | null;
  onDragStartRequest: (payload: DraggedRequestPayload) => void;
  onDragEndRequest: () => void;
  onDragHoverTarget: (target: DropTargetContainer | null) => void;
  onDropOnTarget: (
    payload: DraggedRequestPayload,
    target: DropTargetContainer
  ) => void;
}

function FolderTreeItem({
  collection,
  folder,
  expandedFolderIds,
  onToggleFolderExpand,
  onCreateFolder,
  onRenameFolder,
  onRequestDeleteFolder,
  activeCollectionId,
  activeRequestId,
  dirtyRequestKeys,
  onSelectRequest,
  onCreateRequest,
  onRenameRequest,
  onDuplicateRequest,
  onRequestMoveRequest,
  onRequestDeleteRequest,
  draggedRequest,
  activeDropTarget,
  onDragStartRequest,
  onDragEndRequest,
  onDragHoverTarget,
  onDropOnTarget,
}: FolderTreeItemProps) {
  const isExpanded = expandedFolderIds.has(folder.id);
  const childFolders = folder.folders ?? [];
  const childRequests = folder.requests ?? [];

  const [isRenaming, setIsRenaming] = useState(false);
  const [creatingChildMode, setCreatingChildMode] = useState<
    "request" | "folder" | null
  >(null);

  const folderDropTarget: DropTargetContainer = {
    collectionId: collection.id,
    folderId: folder.id,
  };
  const isDropHovered = isSameDropTarget(activeDropTarget, folderDropTarget);
  const dropEvaluation = isDropHovered
    ? evaluateRequestDrop(draggedRequest, folderDropTarget)
    : null;

  function handleFolderDragOver(event: DragEvent<HTMLElement>) {
    if (!draggedRequest) {
      return;
    }
    event.stopPropagation();
    const evaluation = evaluateRequestDrop(draggedRequest, folderDropTarget);
    if (evaluation.allowed) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
    } else {
      event.dataTransfer.dropEffect = "none";
    }
    onDragHoverTarget(folderDropTarget);
  }

  function handleFolderDragLeave(event: DragEvent<HTMLElement>) {
    if (!draggedRequest) {
      return;
    }
    event.stopPropagation();
    const related = event.relatedTarget as Node | null;
    if (related && event.currentTarget.contains(related)) {
      return;
    }
    if (isSameDropTarget(activeDropTarget, folderDropTarget)) {
      onDragHoverTarget(null);
    }
  }

  function handleFolderDrop(event: DragEvent<HTMLElement>) {
    event.stopPropagation();
    const payload =
      draggedRequest ??
      parseDraggedRequest(event.dataTransfer.getData(REQUEST_DRAG_MIME_TYPE));
    if (!payload) {
      return;
    }
    const evaluation = evaluateRequestDrop(payload, folderDropTarget);
    if (evaluation.allowed) {
      event.preventDefault();
    }
    onDropOnTarget(payload, folderDropTarget);
  }

  function startCreateChild(mode: "request" | "folder") {
    if (!isExpanded) {
      onToggleFolderExpand(folder.id);
    }
    setIsRenaming(false);
    setCreatingChildMode(mode);
  }

  return (
    <li>
      {isRenaming ? (
        <InlineNameForm
          initialValue={folder.name}
          placeholder="Folder name"
          ariaLabel={`Rename folder ${folder.name}`}
          submitLabel="Save"
          submittingLabel="Saving..."
          selectAllOnFocus
          onSubmit={(trimmed) =>
            onRenameFolder(collection.id, folder.id, trimmed)
          }
          onCancel={() => setIsRenaming(false)}
        />
      ) : (
        <div
          onDragOver={handleFolderDragOver}
          onDragLeave={handleFolderDragLeave}
          onDrop={handleFolderDrop}
          className={`group flex items-center justify-between gap-1 rounded px-1.5 py-1 transition-colors ${
            dropEvaluation
              ? getDropHighlightClass(dropEvaluation)
              : "hover:bg-hover/70"
          }`}
        >
          <button
            type="button"
            onClick={() => onToggleFolderExpand(folder.id)}
            aria-expanded={isExpanded}
            title={folder.name}
            className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-left"
          >
            <span
              aria-hidden="true"
              className="w-3 shrink-0 text-center text-[11px] text-ink-muted"
            >
              {isExpanded ? "▾" : "▸"}
            </span>
            <svg
              className="h-3.5 w-3.5 shrink-0 text-amber-600/80 dark:text-amber-400/80"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.35"
              aria-hidden="true"
            >
              <path
                d="M2.25 4.25A1.25 1.25 0 0 1 3.5 3h2.8a1.25 1.25 0 0 1 .95.44l.8 1.06H12.5a1.25 1.25 0 0 1 1.25 1.25v6a1.25 1.25 0 0 1-1.25 1.25h-9a1.25 1.25 0 0 1-1.25-1.25v-7.5Z"
                strokeLinejoin="round"
              />
            </svg>
            <span className="truncate text-xs font-medium text-ink">
              {folder.name}
            </span>
            {folder.requestCount > 0 && !dropEvaluation && (
              <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                {folder.requestCount}
              </span>
            )}
          </button>

          {dropEvaluation ? (
            <DropStatusBadge evaluation={dropEvaluation} />
          ) : !draggedRequest ? (
            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
              <button
                type="button"
                onClick={() => startCreateChild("request")}
                aria-label={`New request in ${folder.name}`}
                title="New request in folder"
                className="rounded p-1 text-ink-muted transition-colors hover:bg-hover hover:text-ink"
              >
                <svg
                  className="h-3 w-3"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  aria-hidden="true"
                >
                  <path d="M8 3.25v9.5M3.25 8h9.5" strokeLinecap="round" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => startCreateChild("folder")}
                aria-label={`New subfolder in ${folder.name}`}
                title="New subfolder"
                className="rounded p-1 text-ink-muted transition-colors hover:bg-hover hover:text-ink"
              >
                <svg
                  className="h-3 w-3"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  aria-hidden="true"
                >
                  <path
                    d="M2.25 4.25A1.25 1.25 0 0 1 3.5 3h2.6l1.1 1.35h5.3a1.25 1.25 0 0 1 1.25 1.25v6.15A1.25 1.25 0 0 1 12.5 13h-9a1.25 1.25 0 0 1-1.25-1.25v-7.5Z"
                    strokeLinejoin="round"
                  />
                  <path d="M8 6.75v3.5M6.25 8.5h3.5" strokeLinecap="round" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatingChildMode(null);
                  setIsRenaming(true);
                }}
                aria-label={`Rename folder ${folder.name}`}
                title="Rename folder"
                className="rounded p-1 text-ink-muted transition-colors hover:bg-hover hover:text-ink"
              >
                <svg
                  className="h-3 w-3"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  aria-hidden="true"
                >
                  <path
                    d="M11.3 2.7a1.4 1.4 0 0 1 2 2L5.6 12.4 2.5 13.5l1.1-3.1 7.7-7.7Z"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => onRequestDeleteFolder(collection, folder)}
                aria-label={`Delete folder ${folder.name}`}
                title="Delete folder"
                className="rounded p-1 text-ink-muted transition-colors hover:bg-rose-500/20 hover:text-rose-600 dark:hover:text-rose-300"
              >
                <svg
                  className="h-3 w-3"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  aria-hidden="true"
                >
                  <path
                    d="M3.5 4.5h9M6 4.5V3.2a.7.7 0 0 1 .7-.7h2.6a.7.7 0 0 1 .7.7v1.3m-5 0 .6 8a.8.8 0 0 0 .8.8h3.2a.8.8 0 0 0 .8-.8l.6-8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
          ) : null}
        </div>
      )}

      {isExpanded && (
        <div
          onDragOver={handleFolderDragOver}
          onDragLeave={handleFolderDragLeave}
          onDrop={handleFolderDrop}
          className={`ml-3 mt-0.5 space-y-0.5 border-l pl-2 transition-colors ${
            dropEvaluation?.reason === "ok"
              ? "border-blue-500/70"
              : dropEvaluation?.reason === "cross-collection"
                ? "border-rose-500/50"
                : "border-line"
          }`}
        >
          {creatingChildMode === "folder" && (
            <InlineNameForm
              placeholder="Subfolder name"
              ariaLabel={`New subfolder name in ${folder.name}`}
              submitLabel="Add"
              submittingLabel="Adding..."
              onSubmit={(trimmed) =>
                onCreateFolder(collection.id, folder.id, trimmed)
              }
              onCancel={() => setCreatingChildMode(null)}
            />
          )}

          {creatingChildMode === "request" && (
            <InlineNameForm
              placeholder="Request name"
              ariaLabel={`New request name in ${folder.name}`}
              submitLabel="Add"
              submittingLabel="Adding..."
              onSubmit={(trimmed) =>
                onCreateRequest(collection.id, folder.id, trimmed)
              }
              onCancel={() => setCreatingChildMode(null)}
            />
          )}

          {childFolders.length === 0 &&
          childRequests.length === 0 &&
          creatingChildMode === null ? (
            <div className="flex items-center justify-between gap-1 px-2 py-1 text-[11px] text-ink-muted">
              <span>Empty folder</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => startCreateChild("request")}
                  className="rounded px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
                >
                  + Req
                </button>
                <button
                  type="button"
                  onClick={() => startCreateChild("folder")}
                  className="rounded px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
                >
                  + Folder
                </button>
              </div>
            </div>
          ) : (
            <ul
              className="space-y-0.5"
              aria-label={`Items in folder ${folder.name}`}
            >
              {childFolders.map((subFolder) => (
                <FolderTreeItem
                  key={subFolder.id}
                  collection={collection}
                  folder={subFolder}
                  expandedFolderIds={expandedFolderIds}
                  onToggleFolderExpand={onToggleFolderExpand}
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
                  onDragStartRequest={onDragStartRequest}
                  onDragEndRequest={onDragEndRequest}
                  onDragHoverTarget={onDragHoverTarget}
                  onDropOnTarget={onDropOnTarget}
                />
              ))}
              {childRequests.map((request) => (
                <RequestRowItem
                  key={request.id}
                  collection={collection}
                  request={request}
                  sourceFolderId={folder.id}
                  isActive={
                    activeCollectionId === collection.id &&
                    activeRequestId === request.id
                  }
                  isDirty={dirtyRequestKeys.has(
                    makeSavedRequestKey(collection.id, request.id)
                  )}
                  isDragging={
                    draggedRequest?.collectionId === collection.id &&
                    draggedRequest?.requestId === request.id
                  }
                  isAnyDragging={draggedRequest !== null}
                  onSelectRequest={onSelectRequest}
                  onRenameRequest={onRenameRequest}
                  onDuplicateRequest={onDuplicateRequest}
                  onRequestMoveRequest={onRequestMoveRequest}
                  onRequestDeleteRequest={onRequestDeleteRequest}
                  onDragStartRequest={onDragStartRequest}
                  onDragEndRequest={onDragEndRequest}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

export function CollectionItem({
  collection,
  isExpanded,
  expandedFolderIds,
  onToggleExpand,
  onToggleFolderExpand,
  isRenamingCollection,
  onStartRenameCollection,
  onCancelRenameCollection,
  onRenameCollection,
  onExportCollection,
  onRequestDeleteCollection,
  onCreateFolder,
  onRenameFolder,
  onRequestDeleteFolder,
  activeCollectionId,
  activeRequestId,
  dirtyRequestKeys,
  onSelectRequest,
  onCreateRequest,
  onRenameRequest,
  onDuplicateRequest,
  onRequestMoveRequest,
  onRequestDeleteRequest,
  draggedRequest,
  activeDropTarget,
  onDragStartRequest,
  onDragEndRequest,
  onDragHoverTarget,
  onDropOnTarget,
}: CollectionItemProps) {
  const folders = collection.folders ?? [];
  const requests = collection.requests ?? [];

  const [creatingRootMode, setCreatingRootMode] = useState<
    "request" | "folder" | null
  >(null);

  const rootDropTarget: DropTargetContainer = {
    collectionId: collection.id,
    folderId: "",
  };
  const isRootDropHovered = isSameDropTarget(activeDropTarget, rootDropTarget);
  const rootDropEvaluation = isRootDropHovered
    ? evaluateRequestDrop(draggedRequest, rootDropTarget)
    : null;

  function handleRootDragOver(event: DragEvent<HTMLElement>) {
    if (!draggedRequest) {
      return;
    }
    event.stopPropagation();
    const evaluation = evaluateRequestDrop(draggedRequest, rootDropTarget);
    if (evaluation.allowed) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
    } else {
      event.dataTransfer.dropEffect = "none";
    }
    onDragHoverTarget(rootDropTarget);
  }

  function handleRootDragLeave(event: DragEvent<HTMLElement>) {
    if (!draggedRequest) {
      return;
    }
    event.stopPropagation();
    const related = event.relatedTarget as Node | null;
    if (related && event.currentTarget.contains(related)) {
      return;
    }
    if (isSameDropTarget(activeDropTarget, rootDropTarget)) {
      onDragHoverTarget(null);
    }
  }

  function handleRootDrop(event: DragEvent<HTMLElement>) {
    event.stopPropagation();
    const payload =
      draggedRequest ??
      parseDraggedRequest(event.dataTransfer.getData(REQUEST_DRAG_MIME_TYPE));
    if (!payload) {
      return;
    }
    const evaluation = evaluateRequestDrop(payload, rootDropTarget);
    if (evaluation.allowed) {
      event.preventDefault();
    }
    onDropOnTarget(payload, rootDropTarget);
  }

  function startCreateRoot(mode: "request" | "folder") {
    if (!isExpanded) {
      onToggleExpand();
    }
    setCreatingRootMode(mode);
  }

  return (
    <li>
      {isRenamingCollection ? (
        <InlineNameForm
          initialValue={collection.name}
          placeholder="Collection name"
          ariaLabel={`Rename collection ${collection.name}`}
          submitLabel="Save"
          submittingLabel="Saving..."
          selectAllOnFocus
          onSubmit={(trimmed) => onRenameCollection(collection.id, trimmed)}
          onCancel={onCancelRenameCollection}
        />
      ) : (
        <div
          onDragOver={handleRootDragOver}
          onDragLeave={handleRootDragLeave}
          onDrop={handleRootDrop}
          className={`group flex items-center justify-between gap-1 rounded px-1.5 py-1 transition-colors ${
            rootDropEvaluation
              ? getDropHighlightClass(rootDropEvaluation)
              : "hover:bg-hover/70"
          }`}
        >
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={isExpanded}
            title={collection.name}
            className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-left"
          >
            <span
              aria-hidden="true"
              className="w-3 shrink-0 text-center text-[11px] text-ink-muted"
            >
              {isExpanded ? "▾" : "▸"}
            </span>
            <span className="truncate text-xs font-medium text-ink">
              {collection.name}
            </span>
            {collection.requestCount > 0 && !rootDropEvaluation && (
              <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                {collection.requestCount}
              </span>
            )}
          </button>

          {rootDropEvaluation ? (
            <DropStatusBadge evaluation={rootDropEvaluation} />
          ) : !draggedRequest ? (
            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
            <button
              type="button"
              onClick={() => startCreateRoot("request")}
              aria-label={`New request in ${collection.name}`}
              title="New request"
              className="rounded p-1 text-ink-muted transition-colors hover:bg-hover hover:text-ink"
            >
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                aria-hidden="true"
              >
                <path d="M8 3.25v9.5M3.25 8h9.5" strokeLinecap="round" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => startCreateRoot("folder")}
              aria-label={`New folder in ${collection.name}`}
              title="New folder"
              className="rounded p-1 text-ink-muted transition-colors hover:bg-hover hover:text-ink"
            >
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.35"
                aria-hidden="true"
              >
                <path
                  d="M2.25 4.25A1.25 1.25 0 0 1 3.5 3h2.6l1.1 1.35h5.3a1.25 1.25 0 0 1 1.25 1.25v6.15A1.25 1.25 0 0 1 12.5 13h-9a1.25 1.25 0 0 1-1.25-1.25v-7.5Z"
                  strokeLinejoin="round"
                />
                <path d="M8 6.75v3.5M6.25 8.5h3.5" strokeLinecap="round" />
              </svg>
            </button>
            <button
              type="button"
              onClick={onStartRenameCollection}
              aria-label={`Rename ${collection.name}`}
              title="Rename collection"
              className="rounded p-1 text-ink-muted transition-colors hover:bg-hover hover:text-ink"
            >
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                aria-hidden="true"
              >
                <path
                  d="M11.3 2.7a1.4 1.4 0 0 1 2 2L5.6 12.4 2.5 13.5l1.1-3.1 7.7-7.7Z"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => onExportCollection(collection)}
              aria-label={`Export ${collection.name}`}
              title="Export collection"
              className="rounded p-1 text-ink-muted transition-colors hover:bg-hover hover:text-ink"
            >
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                aria-hidden="true"
              >
                <path
                  d="M8 10V2.75M5.25 5.5 8 2.75 10.75 5.5M3 10.25v2.25a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-2.25"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => onRequestDeleteCollection(collection)}
              aria-label={`Delete ${collection.name}`}
              title="Delete collection"
              className="rounded p-1 text-ink-muted transition-colors hover:bg-rose-500/20 hover:text-rose-600 dark:hover:text-rose-300"
            >
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                aria-hidden="true"
              >
                <path
                  d="M3.5 4.5h9M6 4.5V3.2a.7.7 0 0 1 .7-.7h2.6a.7.7 0 0 1 .7.7v1.3m-5 0 .6 8a.8.8 0 0 0 .8.8h3.2a.8.8 0 0 0 .8-.8l.6-8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
          ) : null}
        </div>
      )}

      {isExpanded && (
        <div
          onDragOver={handleRootDragOver}
          onDragLeave={handleRootDragLeave}
          onDrop={handleRootDrop}
          className={`ml-3 mt-0.5 space-y-0.5 border-l pl-2 transition-colors ${
            rootDropEvaluation?.reason === "ok"
              ? "border-blue-500/70"
              : rootDropEvaluation?.reason === "cross-collection"
                ? "border-rose-500/50"
                : "border-line"
          }`}
        >
          {creatingRootMode === "folder" && (
            <InlineNameForm
              placeholder="Folder name"
              ariaLabel={`New folder name in ${collection.name}`}
              submitLabel="Add"
              submittingLabel="Adding..."
              onSubmit={(trimmed) => onCreateFolder(collection.id, "", trimmed)}
              onCancel={() => setCreatingRootMode(null)}
            />
          )}

          {creatingRootMode === "request" && (
            <InlineNameForm
              placeholder="Request name"
              ariaLabel={`New request name in ${collection.name}`}
              submitLabel="Add"
              submittingLabel="Adding..."
              onSubmit={(trimmed) =>
                onCreateRequest(collection.id, "", trimmed)
              }
              onCancel={() => setCreatingRootMode(null)}
            />
          )}

          {folders.length === 0 &&
          requests.length === 0 &&
          creatingRootMode === null ? (
            <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-[11px] text-ink-muted">
              <span>No items</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => startCreateRoot("request")}
                  className="rounded px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
                >
                  + Req
                </button>
                <button
                  type="button"
                  onClick={() => startCreateRoot("folder")}
                  className="rounded px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
                >
                  + Folder
                </button>
              </div>
            </div>
          ) : (
            <ul
              className="space-y-0.5"
              aria-label={`Items in ${collection.name}`}
            >
              {folders.map((folder) => (
                <FolderTreeItem
                  key={folder.id}
                  collection={collection}
                  folder={folder}
                  expandedFolderIds={expandedFolderIds}
                  onToggleFolderExpand={onToggleFolderExpand}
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
                  onDragStartRequest={onDragStartRequest}
                  onDragEndRequest={onDragEndRequest}
                  onDragHoverTarget={onDragHoverTarget}
                  onDropOnTarget={onDropOnTarget}
                />
              ))}
              {requests.map((request) => (
                <RequestRowItem
                  key={request.id}
                  collection={collection}
                  request={request}
                  sourceFolderId=""
                  isActive={
                    activeCollectionId === collection.id &&
                    activeRequestId === request.id
                  }
                  isDirty={dirtyRequestKeys.has(
                    makeSavedRequestKey(collection.id, request.id)
                  )}
                  isDragging={
                    draggedRequest?.collectionId === collection.id &&
                    draggedRequest?.requestId === request.id
                  }
                  isAnyDragging={draggedRequest !== null}
                  onSelectRequest={onSelectRequest}
                  onRenameRequest={onRenameRequest}
                  onDuplicateRequest={onDuplicateRequest}
                  onRequestMoveRequest={onRequestMoveRequest}
                  onRequestDeleteRequest={onRequestDeleteRequest}
                  onDragStartRequest={onDragStartRequest}
                  onDragEndRequest={onDragEndRequest}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}
