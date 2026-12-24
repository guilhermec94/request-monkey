import { FormEvent, useEffect, useMemo, useState } from "react";
import type {
  CollectionSummary,
  SavedRequestSummary,
} from "../../bindings/github.com/guilhermec94/request-monkey/services";
import { buildMoveDestinationOptions } from "../utils/collectionTree";
import { getMethodTextClass } from "./RequestPanel";

interface MoveRequestModalProps {
  open: boolean;
  collection: CollectionSummary | null;
  request: SavedRequestSummary | null;
  currentFolderId: string;
  busy?: boolean;
  error?: string | null;
  onMove: (targetFolderId: string) => void;
  onCancel: () => void;
}

export function MoveRequestModal({
  open,
  collection,
  request,
  currentFolderId,
  busy = false,
  error = null,
  onMove,
  onCancel,
}: MoveRequestModalProps) {
  const normalizedCurrentFolderId = currentFolderId || "";
  const [selectedFolderId, setSelectedFolderId] = useState(
    normalizedCurrentFolderId
  );

  const destinationOptions = useMemo(
    () => buildMoveDestinationOptions(collection, normalizedCurrentFolderId),
    [collection, normalizedCurrentFolderId]
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    setSelectedFolderId(normalizedCurrentFolderId);
  }, [open, normalizedCurrentFolderId, collection?.id, request?.id]);

  useEffect(() => {
    if (!open) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onCancel();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, busy, onCancel]);

  if (!open || !collection || !request) {
    return null;
  }

  const hasOtherDestinations = destinationOptions.length > 1;
  const isUnchanged = selectedFolderId === normalizedCurrentFolderId;
  const canSubmit = !busy && !isUnchanged;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }
    onMove(selectedFolderId);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-[1px]"
      onClick={() => {
        if (!busy) {
          onCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="move-request-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-lg border border-line-strong bg-surface p-5 shadow-2xl"
      >
        <h2
          id="move-request-modal-title"
          className="text-sm font-semibold text-ink"
        >
          Move Request
        </h2>

        <div className="mt-2 flex items-center gap-2 rounded border border-line bg-surface-subtle px-2.5 py-2 text-xs">
          <span
            className={`shrink-0 font-mono text-[10px] font-semibold ${getMethodTextClass(
              request.method
            )}`}
          >
            {request.method}
          </span>
          <span className="truncate font-medium text-ink">{request.name}</span>
          <span className="ml-auto shrink-0 text-[11px] text-ink-muted">
            {collection.name}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="mt-3.5 space-y-3">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-ink-secondary">
              Destination folder
            </div>

            <div
              role="radiogroup"
              aria-label={`Destination folder in ${collection.name}`}
              className="max-h-60 overflow-y-auto rounded border border-line-strong bg-input p-1"
            >
              {destinationOptions.map((option) => {
                const isSelected = selectedFolderId === option.id;
                const indentPx = 10 + Math.min(option.depth, 6) * 14;
                return (
                  <label
                    key={option.id || "__root__"}
                    title={option.pathLabel}
                    style={{ paddingLeft: `${indentPx}px` }}
                    className={`flex cursor-pointer items-center gap-2 rounded py-1.5 pr-2.5 text-xs transition-colors ${
                      isSelected
                        ? "bg-blue-600/15 text-ink ring-1 ring-inset ring-blue-500/50 dark:bg-blue-600/20"
                        : "text-ink-secondary hover:bg-hover/70 hover:text-ink"
                    } ${busy ? "cursor-not-allowed opacity-60" : ""}`}
                  >
                    <input
                      type="radio"
                      name="move-request-destination"
                      value={option.id}
                      checked={isSelected}
                      disabled={busy}
                      onChange={() => setSelectedFolderId(option.id)}
                      className="h-3.5 w-3.5 shrink-0 accent-blue-600"
                    />
                    {option.id === "" ? (
                      <svg
                        className="h-3.5 w-3.5 shrink-0 text-ink-muted"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.35"
                        aria-hidden="true"
                      >
                        <rect x="2.25" y="2.75" width="11.5" height="10.5" rx="1.25" />
                        <path d="M2.25 6h11.5" />
                      </svg>
                    ) : (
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
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      {option.name}
                    </span>
                    {option.isCurrent && (
                      <span className="shrink-0 rounded bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                        Current
                      </span>
                    )}
                  </label>
                );
              })}
            </div>

            {!hasOtherDestinations && (
              <p className="text-[11px] text-ink-muted">
                Create a folder in this collection to move requests into it.
              </p>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="rounded border border-line-strong bg-elevated px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? "Moving..." : "Move"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
