import { FormEvent, useEffect, useRef, useState } from "react";
import type { CollectionSummary } from "../../bindings/github.com/guilhermec94/request-monkey/services";

interface SaveRequestModalProps {
  open: boolean;
  mode: "save" | "save-as";
  collections: CollectionSummary[];
  initialName: string;
  initialCollectionId: string;
  busy?: boolean;
  error?: string | null;
  onSave: (collectionId: string, name: string) => void;
  onCancel: () => void;
}

export function SaveRequestModal({
  open,
  mode,
  collections,
  initialName,
  initialCollectionId,
  busy = false,
  error = null,
  onSave,
  onCancel,
}: SaveRequestModalProps) {
  const [name, setName] = useState(initialName);
  const [collectionId, setCollectionId] = useState(initialCollectionId);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    setName(initialName);
    const hasInitial = collections.some((c) => c.id === initialCollectionId);
    setCollectionId(hasInitial ? initialCollectionId : (collections[0]?.id ?? ""));

    // Focus and select name field after render.
    const frame = window.requestAnimationFrame(() => {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, initialName, initialCollectionId, collections]);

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
    onSave(collectionId, name.trim());
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-[1px]"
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
        className="w-full max-w-md rounded-lg border border-slate-700 bg-slate-900 p-5 shadow-2xl"
      >
        <h2
          id="save-request-modal-title"
          className="text-sm font-semibold text-slate-100"
        >
          {mode === "save-as" ? "Save Request As" : "Save Request"}
        </h2>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div className="space-y-1">
            <label
              htmlFor="save-request-name"
              className="block text-xs font-medium text-slate-300"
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
              className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="save-request-collection"
              className="block text-xs font-medium text-slate-300"
            >
              Collection
            </label>
            {collections.length === 0 ? (
              <p className="rounded border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-400">
                No collections available. Create a collection in the sidebar
                first.
              </p>
            ) : (
              <select
                id="save-request-collection"
                value={collectionId}
                onChange={(e) => setCollectionId(e.target.value)}
                disabled={busy}
                className="w-full cursor-pointer rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                {collections.map((collection) => (
                  <option
                    key={collection.id}
                    value={collection.id}
                    className="bg-slate-900 text-slate-100"
                  >
                    {collection.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded border border-rose-500/30 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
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
