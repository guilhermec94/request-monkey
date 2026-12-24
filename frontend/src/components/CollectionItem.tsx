import { FormEvent, useEffect, useRef, useState } from "react";
import type {
  CollectionSummary,
  SavedRequestSummary,
} from "../../bindings/github.com/guilhermec94/request-monkey/services";
import { getMethodTextClass } from "./RequestPanel";
import { makeSavedRequestKey } from "../utils/requestTabs";

interface CollectionItemProps {
  collection: CollectionSummary;
  isExpanded: boolean;
  onToggleExpand: () => void;
  isRenamingCollection: boolean;
  onStartRenameCollection: () => void;
  onCancelRenameCollection: () => void;
  onRenameCollection: (id: string, name: string) => Promise<boolean>;
  onExportCollection: (collection: CollectionSummary) => void;
  onRequestDeleteCollection: (collection: CollectionSummary) => void;
  activeCollectionId: string | null;
  activeRequestId: string | null;
  dirtyRequestKeys: ReadonlySet<string>;
  onSelectRequest: (
    collectionId: string,
    requestId: string,
    requestName: string
  ) => void;
  onCreateRequest: (collectionId: string, name: string) => Promise<boolean>;
  onRenameRequest: (
    collectionId: string,
    requestId: string,
    name: string
  ) => Promise<boolean>;
  onDuplicateRequest: (
    collectionId: string,
    requestId: string
  ) => Promise<void>;
  onRequestDeleteRequest: (
    collection: CollectionSummary,
    request: SavedRequestSummary
  ) => void;
}

export function CollectionItem({
  collection,
  isExpanded,
  onToggleExpand,
  isRenamingCollection,
  onStartRenameCollection,
  onCancelRenameCollection,
  onRenameCollection,
  onExportCollection,
  onRequestDeleteCollection,
  activeCollectionId,
  activeRequestId,
  dirtyRequestKeys,
  onSelectRequest,
  onCreateRequest,
  onRenameRequest,
  onDuplicateRequest,
  onRequestDeleteRequest,
}: CollectionItemProps) {
  const requests = collection.requests ?? [];

  const [collectionRenameValue, setCollectionRenameValue] = useState(
    collection.name
  );
  const [isSavingCollectionRename, setIsSavingCollectionRename] =
    useState(false);

  const [isCreatingRequest, setIsCreatingRequest] = useState(false);
  const [newRequestName, setNewRequestName] = useState("");
  const [isSavingNewRequest, setIsSavingNewRequest] = useState(false);

  const [renamingRequestId, setRenamingRequestId] = useState<string | null>(
    null
  );
  const [renameRequestValue, setRenameRequestValue] = useState("");
  const [isSavingRequestRename, setIsSavingRequestRename] = useState(false);
  const [duplicatingRequestId, setDuplicatingRequestId] = useState<
    string | null
  >(null);

  const collectionRenameInputRef = useRef<HTMLInputElement | null>(null);
  const newRequestInputRef = useRef<HTMLInputElement | null>(null);
  const renameRequestInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isRenamingCollection) {
      setCollectionRenameValue(collection.name);
      collectionRenameInputRef.current?.focus();
      collectionRenameInputRef.current?.select();
    }
  }, [isRenamingCollection, collection.name]);

  useEffect(() => {
    if (isCreatingRequest) {
      newRequestInputRef.current?.focus();
    }
  }, [isCreatingRequest]);

  useEffect(() => {
    if (renamingRequestId !== null) {
      renameRequestInputRef.current?.focus();
      renameRequestInputRef.current?.select();
    }
  }, [renamingRequestId]);

  async function handleCollectionRenameSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    const trimmed = collectionRenameValue.trim();
    if (trimmed === "" || isSavingCollectionRename) {
      return;
    }
    if (trimmed === collection.name) {
      onCancelRenameCollection();
      return;
    }

    setIsSavingCollectionRename(true);
    try {
      const ok = await onRenameCollection(collection.id, trimmed);
      if (ok) {
        onCancelRenameCollection();
      }
    } finally {
      setIsSavingCollectionRename(false);
    }
  }

  function startCreateRequest() {
    if (!isExpanded) {
      onToggleExpand();
    }
    setRenamingRequestId(null);
    setNewRequestName("");
    setIsCreatingRequest(true);
  }

  function cancelCreateRequest() {
    if (isSavingNewRequest) {
      return;
    }
    setIsCreatingRequest(false);
    setNewRequestName("");
  }

  async function handleCreateRequestSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newRequestName.trim();
    if (trimmed === "" || isSavingNewRequest) {
      return;
    }

    setIsSavingNewRequest(true);
    try {
      const ok = await onCreateRequest(collection.id, trimmed);
      if (ok) {
        setIsCreatingRequest(false);
        setNewRequestName("");
      }
    } finally {
      setIsSavingNewRequest(false);
    }
  }

  function startRenameRequest(request: SavedRequestSummary) {
    setIsCreatingRequest(false);
    setRenamingRequestId(request.id);
    setRenameRequestValue(request.name);
  }

  function cancelRenameRequest() {
    if (isSavingRequestRename) {
      return;
    }
    setRenamingRequestId(null);
    setRenameRequestValue("");
  }

  async function handleRenameRequestSubmit(
    event: FormEvent<HTMLFormElement>,
    request: SavedRequestSummary
  ) {
    event.preventDefault();
    const trimmed = renameRequestValue.trim();
    if (trimmed === "" || isSavingRequestRename) {
      return;
    }
    if (trimmed === request.name) {
      setRenamingRequestId(null);
      setRenameRequestValue("");
      return;
    }

    setIsSavingRequestRename(true);
    try {
      const ok = await onRenameRequest(collection.id, request.id, trimmed);
      if (ok) {
        setRenamingRequestId(null);
        setRenameRequestValue("");
      }
    } finally {
      setIsSavingRequestRename(false);
    }
  }

  async function handleDuplicate(request: SavedRequestSummary) {
    if (duplicatingRequestId !== null) {
      return;
    }
    setDuplicatingRequestId(request.id);
    try {
      await onDuplicateRequest(collection.id, request.id);
    } finally {
      setDuplicatingRequestId(null);
    }
  }

  return (
    <li>
      {isRenamingCollection ? (
        <div className="rounded border border-blue-500/50 bg-surface-subtle p-2">
          <form onSubmit={(e) => void handleCollectionRenameSubmit(e)}>
            <input
              ref={collectionRenameInputRef}
              type="text"
              value={collectionRenameValue}
              onChange={(e) => setCollectionRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  onCancelRenameCollection();
                }
              }}
              aria-label={`Rename collection ${collection.name}`}
              disabled={isSavingCollectionRename}
              className="w-full rounded border border-line-strong bg-input px-2 py-1 text-xs text-ink focus:border-blue-500 focus:outline-none"
            />
            <div className="mt-2 flex items-center justify-end gap-1.5">
              <button
                type="button"
                disabled={isSavingCollectionRename}
                onClick={onCancelRenameCollection}
                className="rounded border border-line-strong bg-elevated px-2 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  isSavingCollectionRename ||
                  collectionRenameValue.trim() === ""
                }
                className="rounded bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSavingCollectionRename ? "Saving..." : "Save"}
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="group flex items-center justify-between gap-1 rounded px-1.5 py-1 transition-colors hover:bg-hover/70">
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
            {requests.length > 0 && (
              <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                {requests.length}
              </span>
            )}
          </button>

          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
            <button
              type="button"
              onClick={startCreateRequest}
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
        </div>
      )}

      {isExpanded && (
        <div className="ml-3 mt-0.5 space-y-0.5 border-l border-line pl-2">
          {isCreatingRequest && (
            <form
              onSubmit={(e) => void handleCreateRequestSubmit(e)}
              className="my-1 rounded border border-blue-500/50 bg-surface-subtle p-2"
            >
              <input
                ref={newRequestInputRef}
                type="text"
                value={newRequestName}
                onChange={(e) => setNewRequestName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    cancelCreateRequest();
                  }
                }}
                placeholder="Request name"
                aria-label={`New request name in ${collection.name}`}
                disabled={isSavingNewRequest}
                className="w-full rounded border border-line-strong bg-input px-2 py-1 text-xs text-ink placeholder:text-ink-muted focus:border-blue-500 focus:outline-none"
              />
              <div className="mt-2 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  disabled={isSavingNewRequest}
                  onClick={cancelCreateRequest}
                  className="rounded border border-line-strong bg-elevated px-2 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingNewRequest || newRequestName.trim() === ""}
                  className="rounded bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSavingNewRequest ? "Adding..." : "Add"}
                </button>
              </div>
            </form>
          )}

          {requests.length === 0 && !isCreatingRequest ? (
            <div className="flex items-center justify-between px-2 py-1.5 text-[11px] text-ink-muted">
              <span>No requests</span>
              <button
                type="button"
                onClick={startCreateRequest}
                className="rounded px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
              >
                + Add
              </button>
            </div>
          ) : (
            <ul
              className="space-y-0.5"
              aria-label={`Requests in ${collection.name}`}
            >
              {requests.map((request) => {
                const isRenaming = renamingRequestId === request.id;
                const isActive =
                  activeCollectionId === collection.id &&
                  activeRequestId === request.id;
                const isRequestDirty = dirtyRequestKeys.has(
                  makeSavedRequestKey(collection.id, request.id)
                );

                if (isRenaming) {
                  return (
                    <li
                      key={request.id}
                      className="rounded border border-blue-500/50 bg-surface-subtle p-2"
                    >
                      <form
                        onSubmit={(e) =>
                          void handleRenameRequestSubmit(e, request)
                        }
                      >
                        <input
                          ref={renameRequestInputRef}
                          type="text"
                          value={renameRequestValue}
                          onChange={(e) =>
                            setRenameRequestValue(e.target.value)
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Escape") {
                              e.preventDefault();
                              cancelRenameRequest();
                            }
                          }}
                          aria-label={`Rename request ${request.name}`}
                          disabled={isSavingRequestRename}
                          className="w-full rounded border border-line-strong bg-input px-2 py-1 text-xs text-ink focus:border-blue-500 focus:outline-none"
                        />
                        <div className="mt-2 flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isSavingRequestRename}
                            onClick={cancelRenameRequest}
                            className="rounded border border-line-strong bg-elevated px-2 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={
                              isSavingRequestRename ||
                              renameRequestValue.trim() === ""
                            }
                            className="rounded bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {isSavingRequestRename ? "Saving..." : "Save"}
                          </button>
                        </div>
                      </form>
                    </li>
                  );
                }

                return (
                  <li
                    key={request.id}
                    className={`group relative flex items-center justify-between gap-1 rounded px-1.5 py-1 transition-colors ${
                      isActive
                        ? "bg-blue-600/15 text-ink ring-1 ring-inset ring-blue-500/40 dark:bg-blue-600/20"
                        : "text-ink-secondary hover:bg-hover/70 hover:text-ink"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onSelectRequest(
                          collection.id,
                          request.id,
                          request.name
                        )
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
                      {isRequestDirty && (
                        <span
                          aria-label="Unsaved changes"
                          title="Unsaved changes"
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500 dark:bg-amber-400"
                        />
                      )}
                    </button>

                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                      <button
                        type="button"
                        disabled={duplicatingRequestId === request.id}
                        onClick={() => void handleDuplicate(request)}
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
                          <rect
                            x="5.5"
                            y="5.5"
                            width="7.5"
                            height="7.5"
                            rx="1"
                          />
                          <path d="M10.5 5.5V3.8a1 1 0 0 0-1-1H3.8a1 1 0 0 0-1 1v5.7a1 1 0 0 0 1 1h1.7" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        onClick={() => startRenameRequest(request)}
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
                        onClick={() =>
                          onRequestDeleteRequest(collection, request)
                        }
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
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}
