import { useEffect } from "react";

interface WorkspacePromptModalProps {
  open: boolean;
  status: "unconfigured" | "missing";
  missingPath: string;
  isSelecting: boolean;
  error: string | null;
  onSelectWorkspace: () => void;
  onDismiss: () => void;
}

export function WorkspacePromptModal({
  open,
  status,
  missingPath,
  isSelecting,
  error,
  onSelectWorkspace,
  onDismiss,
}: WorkspacePromptModalProps) {
  useEffect(() => {
    if (!open) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSelecting) {
        event.preventDefault();
        onDismiss();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, isSelecting, onDismiss]);

  if (!open) {
    return null;
  }

  const isMissing = status === "missing";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="workspace-prompt-title"
        aria-describedby="workspace-prompt-description"
        className="w-full max-w-lg rounded-lg border border-line-strong bg-surface p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="workspace-prompt-title"
              className="text-base font-semibold text-ink"
            >
              {isMissing
                ? "Workspace folder not found"
                : "Choose a workspace folder"}
            </h2>
            <p
              id="workspace-prompt-description"
              className="mt-1.5 text-xs leading-relaxed text-ink-secondary"
            >
              {isMissing
                ? "Your previously selected workspace folder is missing or unavailable. Pick an existing folder or create a new one to continue working with collections."
                : "RequestMonkey stores your collections as readable JSON files inside a local folder you choose — easy to inspect, back up, or version with Git."}
            </p>
          </div>
        </div>

        {isMissing && missingPath && (
          <div className="mt-4 rounded border border-amber-500/35 bg-amber-500/10 px-3 py-2 dark:bg-amber-950/30">
            <div className="text-[11px] font-medium uppercase tracking-wider text-amber-700 dark:text-amber-300">
              Missing folder
            </div>
            <div className="mt-0.5 break-all font-mono text-xs text-amber-800 dark:text-amber-200/90">
              {missingPath}
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 rounded border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={isSelecting}
            onClick={onDismiss}
            className="rounded border border-line-strong bg-elevated px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            Skip for now
          </button>
          <button
            type="button"
            disabled={isSelecting}
            onClick={onSelectWorkspace}
            className="rounded bg-blue-600 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSelecting ? "Selecting..." : "Choose Workspace Folder"}
          </button>
        </div>
      </div>
    </div>
  );
}
