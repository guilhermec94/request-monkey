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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="workspace-prompt-title"
        aria-describedby="workspace-prompt-description"
        className="w-full max-w-lg rounded-lg border border-slate-700 bg-slate-900 p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="workspace-prompt-title"
              className="text-base font-semibold text-slate-100"
            >
              {isMissing
                ? "Workspace folder not found"
                : "Choose a workspace folder"}
            </h2>
            <p
              id="workspace-prompt-description"
              className="mt-1.5 text-xs leading-relaxed text-slate-300"
            >
              {isMissing
                ? "Your previously selected workspace folder is missing or unavailable. Pick an existing folder or create a new one to continue working with collections."
                : "RequestMonkey stores your collections as readable JSON files inside a local folder you choose — easy to inspect, back up, or version with Git."}
            </p>
          </div>
        </div>

        {isMissing && missingPath && (
          <div className="mt-4 rounded border border-amber-500/30 bg-amber-950/30 px-3 py-2">
            <div className="text-[11px] font-medium uppercase tracking-wider text-amber-300">
              Missing folder
            </div>
            <div className="mt-0.5 break-all font-mono text-xs text-amber-200/90">
              {missingPath}
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 rounded border border-rose-500/30 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={isSelecting}
            onClick={onDismiss}
            className="rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-700 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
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
