import { useEffect, useMemo, useRef, useState } from "react";
import { Dialogs } from "@wailsio/runtime";
import {
  HTTPService,
  WorkspaceService,
  type CollectionSummary,
  type HTTPResponse,
  type SavedRequest,
  type SavedRequestSummary,
  type WorkspaceState,
} from "../bindings/github.com/guilhermec94/request-monkey/services";
import { ConfirmDialog } from "./components/ConfirmDialog";
import {
  RequestPanel,
  createEmptyRequestDraft,
  savedRequestToDraft,
  serializeRequestDraft,
  toHTTPRequestPayload,
  toSaveRequestInput,
  type RequestDraft,
} from "./components/RequestPanel";
import { ResponsePanel } from "./components/ResponsePanel";
import { SaveRequestModal } from "./components/SaveRequestModal";
import { WorkspacePromptModal } from "./components/WorkspacePromptModal";
import { WorkspaceSidebar } from "./components/WorkspaceSidebar";
import { extractErrorMessage, isDialogCancelledError } from "./utils/errors";

const INITIAL_WORKSPACE_STATE: WorkspaceState = {
  status: "unconfigured",
  path: "",
  missingPath: "",
  collections: [],
};

interface ActiveSavedRef {
  collectionId: string;
  requestId: string;
  name: string;
}

type PendingDiscardAction =
  | {
      type: "open-request";
      collectionId: string;
      requestId: string;
      requestName: string;
    }
  | { type: "new-request" }
  | { type: "switch-workspace" };

function App() {
  const [initialEditorState] = useState(() => {
    const initialDraft = createEmptyRequestDraft();
    return {
      draft: initialDraft,
      snapshot: serializeRequestDraft(initialDraft),
    };
  });

  const [draft, setDraft] = useState<RequestDraft>(initialEditorState.draft);
  const [baselineSnapshot, setBaselineSnapshot] = useState<string>(
    initialEditorState.snapshot
  );
  const [activeSavedRef, setActiveSavedRef] = useState<ActiveSavedRef | null>(
    null
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saved" | "error">(
    "idle"
  );
  const [saveError, setSaveError] = useState<string | null>(null);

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
  const [expandedCollectionIds, setExpandedCollectionIds] = useState<
    Set<string>
  >(() => new Set());

  const [pendingDeleteCollection, setPendingDeleteCollection] =
    useState<CollectionSummary | null>(null);
  const [isDeletingCollection, setIsDeletingCollection] = useState(false);

  const [pendingDeleteRequest, setPendingDeleteRequest] = useState<{
    collection: CollectionSummary;
    request: SavedRequestSummary;
  } | null>(null);
  const [isDeletingRequest, setIsDeletingRequest] = useState(false);

  const [saveModalMode, setSaveModalMode] = useState<"save" | "save-as" | null>(
    null
  );
  const [saveModalError, setSaveModalError] = useState<string | null>(null);
  const [isSubmittingSaveModal, setIsSubmittingSaveModal] = useState(false);

  const [pendingDiscardAction, setPendingDiscardAction] =
    useState<PendingDiscardAction | null>(null);

  const collections = workspaceState.collections ?? [];
  const currentSnapshot = useMemo(() => serializeRequestDraft(draft), [draft]);
  const isDirty = currentSnapshot !== baselineSnapshot;
  const canSaveToWorkspace =
    workspaceState.status === "ready" && collections.length > 0;

  const activeCollectionName = useMemo(() => {
    if (!activeSavedRef) {
      return null;
    }
    return (
      collections.find((c) => c.id === activeSavedRef.collectionId)?.name ??
      null
    );
  }, [activeSavedRef, collections]);

  const workspacePromptOpen =
    !workspaceLoading &&
    !promptDismissed &&
    (workspaceState.status === "unconfigured" ||
      workspaceState.status === "missing");

  const anyModalOpen =
    workspacePromptOpen ||
    saveModalMode !== null ||
    pendingDeleteCollection !== null ||
    pendingDeleteRequest !== null ||
    pendingDiscardAction !== null;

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

  function updateDraft(updater: (prev: RequestDraft) => RequestDraft) {
    setDraft(updater);
    setSaveStatus("idle");
    setSaveError(null);
  }

  function resetResponseState() {
    if (isLoading) {
      void HTTPService.CancelRequest().catch(() => {
        // Ignore transport errors when cancelling in-flight request on navigation.
      });
    }
    activeRequestId.current += 1;
    setIsLoading(false);
    setResponse(null);
    setError(null);
  }

  function loadSavedRequestIntoEditor(
    collectionId: string,
    req: SavedRequest
  ) {
    resetResponseState();
    const nextDraft = savedRequestToDraft(req);
    setDraft(nextDraft);
    setBaselineSnapshot(serializeRequestDraft(nextDraft));
    setActiveSavedRef({
      collectionId,
      requestId: req.id,
      name: req.name,
    });
    setSaveStatus("idle");
    setSaveError(null);
  }

  function resetEditorToEmpty() {
    resetResponseState();
    const emptyDraft = createEmptyRequestDraft();
    setDraft(emptyDraft);
    setBaselineSnapshot(serializeRequestDraft(emptyDraft));
    setActiveSavedRef(null);
    setSaveStatus("idle");
    setSaveError(null);
  }

  function expandCollection(collectionId: string) {
    setExpandedCollectionIds((prev) => {
      if (prev.has(collectionId)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(collectionId);
      return next;
    });
  }

  function handleToggleCollectionExpand(collectionId: string) {
    setExpandedCollectionIds((prev) => {
      const next = new Set(prev);
      if (next.has(collectionId)) {
        next.delete(collectionId);
      } else {
        next.add(collectionId);
      }
      return next;
    });
  }

  async function refreshCollections() {
    const items = await WorkspaceService.ListCollections();
    setWorkspaceState((prev) => ({
      ...prev,
      collections: items ?? [],
    }));
  }

  async function performSelectWorkspace() {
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
        setExpandedCollectionIds(new Set());
        resetEditorToEmpty();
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

  function handleRequestSelectWorkspace() {
    if (isDirty) {
      setPendingDiscardAction({ type: "switch-workspace" });
      return;
    }
    void performSelectWorkspace();
  }

  async function handleCreateCollection(name: string): Promise<boolean> {
    setWorkspaceError(null);
    try {
      const created = await WorkspaceService.CreateCollection(name);
      await refreshCollections();
      expandCollection(created.id);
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

    const deletedId = pendingDeleteCollection.id;
    setIsDeletingCollection(true);
    setWorkspaceError(null);
    try {
      await WorkspaceService.DeleteCollection(deletedId);
      await refreshCollections();
      setExpandedCollectionIds((prev) => {
        if (!prev.has(deletedId)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(deletedId);
        return next;
      });
      if (activeSavedRef?.collectionId === deletedId) {
        resetEditorToEmpty();
      }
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

  async function performOpenRequest(collectionId: string, requestId: string) {
    setWorkspaceError(null);
    try {
      const req = await WorkspaceService.GetRequest(collectionId, requestId);
      loadSavedRequestIntoEditor(collectionId, req);
    } catch (err: unknown) {
      setWorkspaceError(
        extractErrorMessage(err, "Failed to open saved request.")
      );
    }
  }

  function handleSelectRequest(
    collectionId: string,
    requestId: string,
    requestName: string
  ) {
    if (
      activeSavedRef?.collectionId === collectionId &&
      activeSavedRef.requestId === requestId
    ) {
      return;
    }

    if (isDirty) {
      setPendingDiscardAction({
        type: "open-request",
        collectionId,
        requestId,
        requestName,
      });
      return;
    }

    void performOpenRequest(collectionId, requestId);
  }

  function handleNewRequest() {
    if (isDirty) {
      setPendingDiscardAction({ type: "new-request" });
      return;
    }
    resetEditorToEmpty();
  }

  async function handleCreateRequest(
    collectionId: string,
    name: string
  ): Promise<boolean> {
    setWorkspaceError(null);
    try {
      const created = await WorkspaceService.CreateRequest(collectionId, {
        name,
        method: "GET",
        url: "",
        params: [],
        headers: [],
        body: {
          mode: "none",
          rawType: "json",
          raw: "",
          formFields: [],
          multipartFields: [],
        },
        auth: {
          type: "none",
          username: "",
          password: "",
          token: "",
        },
      });
      await refreshCollections();
      expandCollection(collectionId);
      if (!isDirty) {
        loadSavedRequestIntoEditor(collectionId, created);
      }
      return true;
    } catch (err: unknown) {
      setWorkspaceError(extractErrorMessage(err, "Failed to create request."));
      return false;
    }
  }

  async function handleRenameRequest(
    collectionId: string,
    requestId: string,
    name: string
  ): Promise<boolean> {
    setWorkspaceError(null);
    try {
      const renamed = await WorkspaceService.RenameRequest(
        collectionId,
        requestId,
        name
      );
      await refreshCollections();
      setActiveSavedRef((prev) =>
        prev &&
        prev.collectionId === collectionId &&
        prev.requestId === requestId
          ? { ...prev, name: renamed.name }
          : prev
      );
      return true;
    } catch (err: unknown) {
      setWorkspaceError(extractErrorMessage(err, "Failed to rename request."));
      return false;
    }
  }

  async function handleDuplicateRequest(
    collectionId: string,
    requestId: string
  ): Promise<void> {
    setWorkspaceError(null);
    try {
      const duplicated = await WorkspaceService.DuplicateRequest(
        collectionId,
        requestId,
        ""
      );
      await refreshCollections();
      expandCollection(collectionId);
      if (!isDirty) {
        loadSavedRequestIntoEditor(collectionId, duplicated);
      }
    } catch (err: unknown) {
      setWorkspaceError(
        extractErrorMessage(err, "Failed to duplicate request.")
      );
    }
  }

  async function handleConfirmDeleteRequest() {
    if (!pendingDeleteRequest || isDeletingRequest) {
      return;
    }

    const { collection, request } = pendingDeleteRequest;
    setIsDeletingRequest(true);
    setWorkspaceError(null);
    try {
      await WorkspaceService.DeleteRequest(collection.id, request.id);
      await refreshCollections();
      if (
        activeSavedRef?.collectionId === collection.id &&
        activeSavedRef.requestId === request.id
      ) {
        resetEditorToEmpty();
      }
      setPendingDeleteRequest(null);
    } catch (err: unknown) {
      setWorkspaceError(extractErrorMessage(err, "Failed to delete request."));
      setPendingDeleteRequest(null);
    } finally {
      setIsDeletingRequest(false);
    }
  }

  async function handleSave() {
    if (isSaving) {
      return;
    }

    if (!activeSavedRef) {
      if (canSaveToWorkspace) {
        setSaveModalError(null);
        setSaveModalMode("save");
      }
      return;
    }

    if (!isDirty) {
      return;
    }

    const targetRef = activeSavedRef;
    const snapshotBeingSaved = currentSnapshot;
    const payload = toSaveRequestInput(targetRef.name, draft);

    setIsSaving(true);
    setSaveError(null);

    try {
      await WorkspaceService.UpdateRequest(
        targetRef.collectionId,
        targetRef.requestId,
        payload
      );
      setBaselineSnapshot(snapshotBeingSaved);
      setSaveStatus("saved");
      await refreshCollections();
    } catch (err: unknown) {
      setSaveStatus("error");
      setSaveError(extractErrorMessage(err, "Failed to save request."));
    } finally {
      setIsSaving(false);
    }
  }

  function handleOpenSaveAs() {
    if (!canSaveToWorkspace || isSaving) {
      return;
    }
    setSaveModalError(null);
    setSaveModalMode("save-as");
  }

  async function handleConfirmSaveModal(collectionId: string, name: string) {
    if (isSubmittingSaveModal) {
      return;
    }

    const snapshotBeingSaved = currentSnapshot;
    const payload = toSaveRequestInput(name, draft);

    setIsSubmittingSaveModal(true);
    setSaveModalError(null);

    try {
      const created = await WorkspaceService.CreateRequest(
        collectionId,
        payload
      );
      await refreshCollections();
      expandCollection(collectionId);
      setActiveSavedRef({
        collectionId,
        requestId: created.id,
        name: created.name,
      });
      setBaselineSnapshot(snapshotBeingSaved);
      setSaveStatus("saved");
      setSaveError(null);
      setSaveModalMode(null);
    } catch (err: unknown) {
      setSaveModalError(extractErrorMessage(err, "Failed to save request."));
    } finally {
      setIsSubmittingSaveModal(false);
    }
  }

  function handleConfirmDiscard() {
    const action = pendingDiscardAction;
    setPendingDiscardAction(null);
    if (!action) {
      return;
    }

    switch (action.type) {
      case "open-request":
        void performOpenRequest(action.collectionId, action.requestId);
        break;
      case "new-request":
        resetEditorToEmpty();
        break;
      case "switch-workspace":
        void performSelectWorkspace();
        break;
    }
  }

  const saveShortcutRef = useRef(handleSave);
  saveShortcutRef.current = handleSave;

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "s"
      ) {
        event.preventDefault();
        if (!anyModalOpen) {
          void saveShortcutRef.current();
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [anyModalOpen]);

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

  const discardDescription = pendingDiscardAction
    ? pendingDiscardAction.type === "open-request"
      ? `You have unsaved changes in ${
          activeSavedRef ? `"${activeSavedRef.name}"` : "the current request"
        }. Discard them and open "${pendingDiscardAction.requestName}"?`
      : pendingDiscardAction.type === "new-request"
        ? `You have unsaved changes in ${
            activeSavedRef ? `"${activeSavedRef.name}"` : "the current request"
          }. Discard them and start a new request?`
        : `You have unsaved changes in ${
            activeSavedRef ? `"${activeSavedRef.name}"` : "the current request"
          }. Discard them and switch workspace?`
    : "";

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
          expandedCollectionIds={expandedCollectionIds}
          onToggleCollectionExpand={handleToggleCollectionExpand}
          activeCollectionId={activeSavedRef?.collectionId ?? null}
          activeRequestId={activeSavedRef?.requestId ?? null}
          activeRequestDirty={isDirty}
          isLoading={workspaceLoading}
          isPickingWorkspace={isPickingWorkspace}
          error={workspaceError}
          onDismissError={() => setWorkspaceError(null)}
          onSelectWorkspace={handleRequestSelectWorkspace}
          onCreateCollection={handleCreateCollection}
          onRenameCollection={handleRenameCollection}
          onRequestDeleteCollection={setPendingDeleteCollection}
          onSelectRequest={handleSelectRequest}
          onCreateRequest={handleCreateRequest}
          onRenameRequest={handleRenameRequest}
          onDuplicateRequest={handleDuplicateRequest}
          onRequestDeleteRequest={(collection, request) =>
            setPendingDeleteRequest({ collection, request })
          }
        />

        {/* Request & Response Area */}
        <main className="flex min-w-0 flex-1 flex-col">
          <RequestPanel
            draft={draft}
            onChange={updateDraft}
            activeCollectionName={activeCollectionName}
            activeRequestName={activeSavedRef?.name ?? null}
            isSavedRequest={activeSavedRef !== null}
            isDirty={isDirty}
            isSaving={isSaving}
            saveStatus={saveStatus}
            saveError={saveError}
            onDismissSaveError={() => {
              setSaveError(null);
              if (saveStatus === "error") {
                setSaveStatus("idle");
              }
            }}
            canSaveToWorkspace={canSaveToWorkspace}
            onSave={() => void handleSave()}
            onSaveAs={handleOpenSaveAs}
            onNewRequest={handleNewRequest}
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
        open={workspacePromptOpen}
        status={
          workspaceState.status === "missing" ? "missing" : "unconfigured"
        }
        missingPath={workspaceState.missingPath}
        isSelecting={isPickingWorkspace}
        error={workspaceError}
        onSelectWorkspace={handleRequestSelectWorkspace}
        onDismiss={() => setPromptDismissed(true)}
      />

      <SaveRequestModal
        open={saveModalMode !== null}
        mode={saveModalMode === "save-as" ? "save-as" : "save"}
        collections={collections}
        initialName={
          saveModalMode === "save-as" && activeSavedRef
            ? `${activeSavedRef.name} (copy)`
            : ""
        }
        initialCollectionId={
          activeSavedRef?.collectionId ?? collections[0]?.id ?? ""
        }
        busy={isSubmittingSaveModal}
        error={saveModalError}
        onSave={(collectionId, name) =>
          void handleConfirmSaveModal(collectionId, name)
        }
        onCancel={() => {
          setSaveModalMode(null);
          setSaveModalError(null);
        }}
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

      <ConfirmDialog
        open={pendingDeleteRequest !== null}
        title="Delete request"
        description={
          pendingDeleteRequest
            ? `Are you sure you want to delete "${pendingDeleteRequest.request.name}" from "${pendingDeleteRequest.collection.name}"?`
            : ""
        }
        confirmLabel={isDeletingRequest ? "Deleting..." : "Delete"}
        destructive
        busy={isDeletingRequest}
        onConfirm={() => void handleConfirmDeleteRequest()}
        onCancel={() => setPendingDeleteRequest(null)}
      />

      <ConfirmDialog
        open={pendingDiscardAction !== null}
        title="Discard unsaved changes?"
        description={discardDescription}
        confirmLabel="Discard"
        destructive
        onConfirm={handleConfirmDiscard}
        onCancel={() => setPendingDiscardAction(null)}
      />
    </div>
  );
}

export default App;
