import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import type { CollectionSummary } from "../../bindings/github.com/guilhermec94/request-monkey/services";
import { flattenCollectionFolders } from "../utils/collectionTree";

interface SaveRequestModalProps {
  open: boolean;
  mode: "save" | "save-as";
  collections: CollectionSummary[];
  initialName: string;
  initialCollectionId: string;
  initialFolderId?: string;
  busy?: boolean;
  error?: string | null;
  onSave: (collectionId: string, folderId: string, name: string) => void;
  onCancel: () => void;
}

export function SaveRequestModal({
  open,
  mode,
  collections,
  initialName,
  initialCollectionId,
  initialFolderId = "",
  busy = false,
  error = null,
  onSave,
  onCancel,
}: SaveRequestModalProps) {
  const [name, setName] = useState(initialName);
  const [collectionId, setCollectionId] = useState(initialCollectionId);
  const [folderId, setFolderId] = useState(initialFolderId);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const selectedCollection = useMemo(
    () => collections.find((c) => c.id === collectionId) ?? null,
    [collections, collectionId]
  );

  const folderOptions = useMemo(
    () => flattenCollectionFolders(selectedCollection),
    [selectedCollection]
  );

  useEffect(() => {
    if (!open) {
      return;
    }

    setName(initialName);
    const matchedCol =
      collections.find((c) => c.id === initialCollectionId) ??
      collections[0] ??
      null;
    const resolvedColId = matchedCol?.id ?? "";
    setCollectionId(resolvedColId);

    const availableFolders = flattenCollectionFolders(matchedCol);
    const hasInitialFolder =
      initialFolderId !== "" &&
      availableFolders.some((f) => f.id === initialFolderId);
    setFolderId(hasInitialFolder ? initialFolderId : "");

    // Focus and select name field after render.
    const frame = window.requestAnimationFrame(() => {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, initialName, initialCollectionId, initialFolderId, collections]);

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

  if (!open) {
    return null;
  }

  const canSubmit =
    !busy &&
    collections.length > 0 &&
    collectionId !== "" &&
    name.trim() !== "";

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }
    onSave(collectionId, folderId, name.trim());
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
        aria-labelledby="save-request-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-lg border border-line-strong bg-surface p-5 shadow-2xl"
      >
        <h2
          id="save-request-modal-title"
          className="text-sm font-semibold text-ink"
        >
          {mode === "save-as" ? "Save Request As" : "Save Request"}
        </h2>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div className="space-y-1">
            <label
              htmlFor="save-request-name"
              className="block text-xs font-medium text-ink-secondary"
            >
              Request name
            </label>
            <input
              ref={nameInputRef}
              id="save-request-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. List users"
              disabled={busy}
              className="w-full rounded border border-line-strong bg-input px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="save-request-collection"
              className="block text-xs font-medium text-ink-secondary"
            >
              Collection
            </label>
            {collections.length === 0 ? (
              <p className="rounded border border-line bg-canvas px-3 py-2 text-xs text-ink-muted">
                No collections available. Create a collection in the sidebar
                first.
              </p>
            ) : (
              <select
                id="save-request-collection"
                value={collectionId}
                onChange={(e) => {
                  setCollectionId(e.target.value);
                  setFolderId("");
                }}
                disabled={busy}
                className="w-full cursor-pointer rounded border border-line-strong bg-input px-3 py-1.5 text-xs text-ink focus:border-blue-500 focus:outline-none"
              >
                {collections.map((collection) => (
                  <option
                    key={collection.id}
                    value={collection.id}
                    className="bg-surface text-ink"
                  >
                    {collection.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {collections.length > 0 && (
            <div className="space-y-1">
              <label
                htmlFor="save-request-folder"
                className="block text-xs font-medium text-ink-secondary"
              >
                Folder
              </label>
              <select
                id="save-request-folder"
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                disabled={busy || folderOptions.length === 0}
                className="w-full cursor-pointer rounded border border-line-strong bg-input px-3 py-1.5 text-xs text-ink focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              >
                <option value="" className="bg-surface text-ink-secondary">
                  Collection root
                </option>
                {folderOptions.map((folder) => (
                  <option
                    key={folder.id}
                    value={folder.id}
                    className="bg-surface text-ink"
                  >
                    {folder.pathLabel}
                  </option>
                ))}
              </select>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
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
              {busy ? "Saving..." : "Save"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
