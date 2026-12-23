import { useEffect, useRef, useState } from "react";
import { Dialogs } from "@wailsio/runtime";
import {
  HTTPService,
  WorkspaceService,
  type CollectionSummary,
  type HTTPResponse,
  type WorkspaceState,
} from "../bindings/github.com/guilhermec94/request-monkey/services";
import { ConfirmDialog } from "./components/ConfirmDialog";
import {
  RequestPanel,
  createEmptyRequestDraft,
  toHTTPRequestPayload,
  type RequestDraft,
} from "./components/RequestPanel";
import { ResponsePanel } from "./components/ResponsePanel";
import { WorkspacePromptModal } from "./components/WorkspacePromptModal";
import { WorkspaceSidebar } from "./components/WorkspaceSidebar";
import { extractErrorMessage, isDialogCancelledError } from "./utils/errors";

const INITIAL_WORKSPACE_STATE: WorkspaceState = {
  status: "unconfigured",
  path: "",
  missingPath: "",
  collections: [],
};

function App() {
  const [draft, setDraft] = useState<RequestDraft>(createEmptyRequestDraft);
  const [isLoading, setIsLoading] = useState(false);
  const [response, setResponse] = useState<HTTPResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeRequestId = useRef(0);

  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [workspaceState, setWorkspaceState] = useState<WorkspaceState>(
    INITIAL_WORKSPACE_STATE
  );
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [isPickingWorkspace, setIsPickingWorkspace] = useState(false);
  const [promptDismissed, setPromptDismissed] = useState(false);
  const [pendingDeleteCollection, setPendingDeleteCollection] =
    useState<CollectionSummary | null>(null);
  const [isDeletingCollection, setIsDeletingCollection] = useState(false);

  const collections = workspaceState.collections ?? [];

  useEffect(() => {
    let active = true;

    async function loadWorkspace() {
      try {
        const state = await WorkspaceService.GetWorkspaceState();
        if (!active) {
          return;
        }
        setWorkspaceState({
          ...state,
          collections: state.collections ?? [],
        });
        setWorkspaceError(null);
      } catch (err: unknown) {
        if (!active) {
          return;
        }
        setWorkspaceError(
          extractErrorMessage(err, "Failed to load workspace state.")
        );
      } finally {
        if (active) {
          setWorkspaceLoading(false);
        }
      }
    }

    void loadWorkspace();
    return () => {
      active = false;
    };
  }, []);

  async function refreshCollections() {
    const items = await WorkspaceService.ListCollections();
    setWorkspaceState((prev) => ({
      ...prev,
      collections: items ?? [],
    }));
  }

  async function handleSelectWorkspace() {
    if (isPickingWorkspace) {
      return;
    }

    setIsPickingWorkspace(true);
    setWorkspaceError(null);

    try {
      const selectedPath = await Dialogs.OpenFile({
        Title: "Select Workspace Folder",
        CanChooseDirectories: true,
        CanChooseFiles: false,
        CanCreateDirectories: true,
        AllowsMultipleSelection: false,
        Directory: workspaceState.path || undefined,
      });

      if (typeof selectedPath === "string" && selectedPath.trim() !== "") {
        const nextState = await WorkspaceService.SelectWorkspace(selectedPath);
        setWorkspaceState({
          ...nextState,
          collections: nextState.collections ?? [],
        });
        setPromptDismissed(false);
      }
    } catch (err: unknown) {
      if (!isDialogCancelledError(err)) {
        setWorkspaceError(
          extractErrorMessage(err, "Failed to select workspace folder.")
        );
      }
    } finally {
      setIsPickingWorkspace(false);
    }
  }

  async function handleCreateCollection(name: string): Promise<boolean> {
    setWorkspaceError(null);
    try {
      await WorkspaceService.CreateCollection(name);
      await refreshCollections();
      return true;
    } catch (err: unknown) {
      setWorkspaceError(
        extractErrorMessage(err, "Failed to create collection.")
      );
      return false;
    }
  }

  async function handleRenameCollection(
    id: string,
    name: string
  ): Promise<boolean> {
    setWorkspaceError(null);
    try {
      await WorkspaceService.RenameCollection(id, name);
      await refreshCollections();
      return true;
    } catch (err: unknown) {
      setWorkspaceError(
        extractErrorMessage(err, "Failed to rename collection.")
      );
      return false;
    }
  }

  async function handleConfirmDeleteCollection() {
    if (!pendingDeleteCollection || isDeletingCollection) {
      return;
    }

    setIsDeletingCollection(true);
    setWorkspaceError(null);
    try {
      await WorkspaceService.DeleteCollection(pendingDeleteCollection.id);
      await refreshCollections();
      setPendingDeleteCollection(null);
    } catch (err: unknown) {
      setWorkspaceError(
        extractErrorMessage(err, "Failed to delete collection.")
      );
      setPendingDeleteCollection(null);
    } finally {
      setIsDeletingCollection(false);
    }
  }

  async function handleSend() {
    if (isLoading || draft.url.trim() === "") {
      return;
    }

    const requestId = activeRequestId.current + 1;
    activeRequestId.current = requestId;

    setIsLoading(true);
    setError(null);
    setResponse(null);

    try {
      const result = await HTTPService.SendRequest(toHTTPRequestPayload(draft));
      if (activeRequestId.current === requestId) {
        setResponse(result);
      }
    } catch (err: unknown) {
      if (activeRequestId.current === requestId) {
        setError(
          extractErrorMessage(
            err,
            "An unexpected error occurred while sending the request."
          )
        );
      }
    } finally {
      if (activeRequestId.current === requestId) {
        setIsLoading(false);
      }
    }
  }

  function handleCancel() {
    if (!isLoading) {
      return;
    }
    void HTTPService.CancelRequest().catch(() => {
      // Ignore cancel transport errors; SendRequest rejection updates UI state.
    });
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900 px-4">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold tracking-tight text-slate-100">
            RequestMonkey
          </span>
        </div>
        <div className="flex items-center gap-2">
          <div className="rounded border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-xs text-slate-400">
            Environment: None
          </div>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex min-h-0 flex-1">
        {/* Workspace & Collections Sidebar */}
        <WorkspaceSidebar
          status={workspaceState.status}
          workspacePath={workspaceState.path}
          missingPath={workspaceState.missingPath}
          collections={collections}
          isLoading={workspaceLoading}
          isPickingWorkspace={isPickingWorkspace}
          error={workspaceError}
          onDismissError={() => setWorkspaceError(null)}
          onSelectWorkspace={() => void handleSelectWorkspace()}
          onCreateCollection={handleCreateCollection}
          onRenameCollection={handleRenameCollection}
          onRequestDeleteCollection={setPendingDeleteCollection}
        />

        {/* Request & Response Area */}
        <main className="flex min-w-0 flex-1 flex-col">
          <RequestPanel
            draft={draft}
            onChange={setDraft}
            isLoading={isLoading}
            onSend={() => void handleSend()}
            onCancel={handleCancel}
          />
          <ResponsePanel
            isLoading={isLoading}
            response={response}
            error={error}
          />
        </main>
      </div>

      <WorkspacePromptModal
        open={
          !workspaceLoading &&
          !promptDismissed &&
          (workspaceState.status === "unconfigured" ||
            workspaceState.status === "missing")
        }
        status={
          workspaceState.status === "missing" ? "missing" : "unconfigured"
        }
        missingPath={workspaceState.missingPath}
        isSelecting={isPickingWorkspace}
        error={workspaceError}
        onSelectWorkspace={() => void handleSelectWorkspace()}
        onDismiss={() => setPromptDismissed(true)}
      />

      <ConfirmDialog
        open={pendingDeleteCollection !== null}
        title="Delete collection"
        description={
          pendingDeleteCollection
            ? `Are you sure you want to delete "${pendingDeleteCollection.name}"? This permanently removes its JSON file from your workspace folder.`
            : ""
        }
        confirmLabel={isDeletingCollection ? "Deleting..." : "Delete"}
        destructive
        busy={isDeletingCollection}
        onConfirm={() => void handleConfirmDeleteCollection()}
        onCancel={() => setPendingDeleteCollection(null)}
      />
    </div>
  );
}

export default App;
