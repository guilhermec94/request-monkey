import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Dialogs, Events, Window } from "@wailsio/runtime";
import {
  HTTPService,
  WorkspaceService,
  type CollectionSummary,
  type Environment,
  type EnvironmentInput,
  type ExportResult,
  type HTTPResponse,
  type SaveRequestInput,
  type SavedRequest,
  type SavedRequestSummary,
  type WorkspaceState,
} from "../bindings/github.com/guilhermec94/request-monkey/services";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { EnvironmentManagerModal } from "./components/EnvironmentManagerModal";
import {
  ExportModal,
  type ExportModalInitialTarget,
} from "./components/ExportModal";
import {
  ImportResultModal,
  type ImportModalState,
} from "./components/ImportResultModal";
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
import {
  AUTO_SAVE_DELAY_MS,
  AutoSaveController,
  type AutoSaveCandidate,
} from "./utils/autoSave";
import { extractErrorMessage, isDialogCancelledError } from "./utils/errors";
import {
  buildVariableResolutionContext,
  findUnresolvedVariables,
} from "./utils/interpolation";
import { matchAppShortcut } from "./utils/shortcuts";
import {
  DEFAULT_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  SIDEBAR_KEYBOARD_STEP,
  clampSidebarWidth,
  getEffectiveMaxSidebarWidth,
} from "./utils/sidebarWidth";
import { formatWindowTitle } from "./utils/windowTitle";

const EVENT_BEFORE_CLOSE = "app:before-close";
const EVENT_CLOSE_READY = "app:close-ready";

const INITIAL_WORKSPACE_STATE: WorkspaceState = {
  status: "unconfigured",
  path: "",
  missingPath: "",
  collections: [],
  environments: [],
  activeEnvironmentId: "",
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
  const [editorSessionId, setEditorSessionId] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saved" | "error">(
    "idle"
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(true);
  const [isUpdatingAutoSave, setIsUpdatingAutoSave] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SIDEBAR_WIDTH);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const sidebarWidthRef = useRef(sidebarWidth);
  sidebarWidthRef.current = sidebarWidth;
  const sidebarDragStartRef = useRef<{
    startX: number;
    startWidth: number;
  } | null>(null);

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

  const [environmentModalOpen, setEnvironmentModalOpen] = useState(false);
  const [isUpdatingActiveEnvironment, setIsUpdatingActiveEnvironment] =
    useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportInitialTarget, setExportInitialTarget] =
    useState<ExportModalInitialTarget | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importModalState, setImportModalState] =
    useState<ImportModalState | null>(null);

  const collections = workspaceState.collections ?? [];
  const environments = workspaceState.environments ?? [];
  const activeEnvironmentId = workspaceState.activeEnvironmentId ?? "";
  const workspaceReady = workspaceState.status === "ready";
  const currentSnapshot = useMemo(() => serializeRequestDraft(draft), [draft]);
  const isDirty = currentSnapshot !== baselineSnapshot;
  const canSaveToWorkspace = workspaceReady && collections.length > 0;

  const draftRef = useRef(draft);
  draftRef.current = draft;
  const currentSnapshotRef = useRef(currentSnapshot);
  currentSnapshotRef.current = currentSnapshot;
  const baselineSnapshotRef = useRef(baselineSnapshot);
  baselineSnapshotRef.current = baselineSnapshot;
  const activeSavedRefCurrent = useRef(activeSavedRef);
  activeSavedRefCurrent.current = activeSavedRef;
  const autoSaveEnabledRef = useRef(autoSaveEnabled);
  autoSaveEnabledRef.current = autoSaveEnabled;
  const isFlushingNavigationRef = useRef(false);

  const performSavedRequestUpdateRef = useRef<
    (candidate: AutoSaveCandidate<SaveRequestInput>) => Promise<void>
  >(async () => {});

  const autoSaveControllerRef = useRef<AutoSaveController<SaveRequestInput> | null>(
    null
  );
  if (autoSaveControllerRef.current === null) {
    autoSaveControllerRef.current = new AutoSaveController<SaveRequestInput>({
      delayMs: AUTO_SAVE_DELAY_MS,
      initialEnabled: true,
      getPendingCandidate: () => {
        const target = activeSavedRefCurrent.current;
        if (!target) {
          return null;
        }
        const snapshot = currentSnapshotRef.current;
        if (snapshot === baselineSnapshotRef.current) {
          return null;
        }
        return {
          target: { ...target },
          snapshot,
          payload: toSaveRequestInput(target.name, draftRef.current),
        };
      },
      performSave: (candidate) => performSavedRequestUpdateRef.current(candidate),
    });
  }

  performSavedRequestUpdateRef.current = async (candidate) => {
    setIsSaving(true);
    setSaveError(null);

    try {
      await WorkspaceService.UpdateRequest(
        candidate.target.collectionId,
        candidate.target.requestId,
        candidate.payload
      );

      const currentTarget = activeSavedRefCurrent.current;
      const stillOnTarget =
        currentTarget !== null &&
        currentTarget.collectionId === candidate.target.collectionId &&
        currentTarget.requestId === candidate.target.requestId;

      if (stillOnTarget) {
        baselineSnapshotRef.current = candidate.snapshot;
        setBaselineSnapshot(candidate.snapshot);
        if (currentSnapshotRef.current === candidate.snapshot) {
          setSaveStatus("saved");
        } else {
          setSaveStatus("idle");
        }
        setSaveError(null);
      }

      try {
        await refreshCollections();
      } catch (refreshErr: unknown) {
        setWorkspaceError(
          extractErrorMessage(refreshErr, "Failed to refresh collections.")
        );
      }
    } catch (err: unknown) {
      const currentTarget = activeSavedRefCurrent.current;
      const stillOnTarget =
        currentTarget !== null &&
        currentTarget.collectionId === candidate.target.collectionId &&
        currentTarget.requestId === candidate.target.requestId;

      if (stillOnTarget) {
        setSaveStatus("error");
        setSaveError(extractErrorMessage(err, "Failed to save request."));
      }
      throw err;
    } finally {
      setIsSaving(false);
    }
  };

  const activeCollectionName = useMemo(() => {
    if (!activeSavedRef) {
      return null;
    }
    return (
      collections.find((c) => c.id === activeSavedRef.collectionId)?.name ??
      null
    );
  }, [activeSavedRef, collections]);

  const activeEnvironment = useMemo(
    () => environments.find((env) => env.id === activeEnvironmentId) ?? null,
    [environments, activeEnvironmentId]
  );

  const variableContext = useMemo(
    () =>
      buildVariableResolutionContext(
        activeEnvironment?.name ?? null,
        activeEnvironment?.variables
      ),
    [activeEnvironment]
  );

  const unresolvedVariables = useMemo(
    () => findUnresolvedVariables(draft, activeEnvironment?.variables),
    [draft, activeEnvironment]
  );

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
    pendingDiscardAction !== null ||
    environmentModalOpen ||
    exportModalOpen ||
    importModalState !== null;

  useEffect(() => {
    let active = true;

    async function loadInitialState() {
      const [workspaceResult, autoSaveResult, sidebarWidthResult] =
        await Promise.allSettled([
          WorkspaceService.GetWorkspaceState(),
          WorkspaceService.GetAutoSave(),
          WorkspaceService.GetSidebarWidth(),
        ]);

      if (!active) {
        return;
      }

      if (workspaceResult.status === "fulfilled") {
        setWorkspaceState({
          ...workspaceResult.value,
          collections: workspaceResult.value.collections ?? [],
          environments: workspaceResult.value.environments ?? [],
          activeEnvironmentId: workspaceResult.value.activeEnvironmentId ?? "",
        });
        setWorkspaceError(null);
      } else {
        setWorkspaceError(
          extractErrorMessage(
            workspaceResult.reason,
            "Failed to load workspace state."
          )
        );
      }

      if (autoSaveResult.status === "fulfilled") {
        setAutoSaveEnabled(autoSaveResult.value);
        autoSaveEnabledRef.current = autoSaveResult.value;
        autoSaveControllerRef.current?.setEnabled(autoSaveResult.value);
      }

      if (sidebarWidthResult.status === "fulfilled") {
        const clamped = clampSidebarWidth(
          sidebarWidthResult.value,
          window.innerWidth
        );
        sidebarWidthRef.current = clamped;
        setSidebarWidth(clamped);
      }

      setWorkspaceLoading(false);
    }

    void loadInitialState();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    function handleWindowResize() {
      setSidebarWidth((prev) => {
        const clamped = clampSidebarWidth(prev, window.innerWidth);
        sidebarWidthRef.current = clamped;
        return clamped;
      });
    }

    window.addEventListener("resize", handleWindowResize);
    return () => window.removeEventListener("resize", handleWindowResize);
  }, []);

  useEffect(() => {
    if (!isResizingSidebar) {
      return;
    }

    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    function handlePointerMove(event: PointerEvent) {
      const drag = sidebarDragStartRef.current;
      if (!drag) {
        return;
      }
      const next = clampSidebarWidth(
        drag.startWidth + (event.clientX - drag.startX),
        window.innerWidth
      );
      sidebarWidthRef.current = next;
      setSidebarWidth(next);
    }

    function finishResize() {
      sidebarDragStartRef.current = null;
      setIsResizingSidebar(false);
      void WorkspaceService.SetSidebarWidth(sidebarWidthRef.current).catch(
        () => {
          // Ignore non-critical persistence errors during resize.
        }
      );
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", finishResize);
    window.addEventListener("pointercancel", finishResize);

    return () => {
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", finishResize);
      window.removeEventListener("pointercancel", finishResize);
    };
  }, [isResizingSidebar]);

  function persistSidebarWidth(nextWidth: number) {
    const clamped = clampSidebarWidth(nextWidth, window.innerWidth);
    sidebarWidthRef.current = clamped;
    setSidebarWidth(clamped);
    void WorkspaceService.SetSidebarWidth(clamped).catch(() => {
      // Ignore non-critical persistence errors during resize.
    });
  }

  function handleSidebarResizePointerDown(
    event: ReactPointerEvent<HTMLDivElement>
  ) {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    sidebarDragStartRef.current = {
      startX: event.clientX,
      startWidth: sidebarWidthRef.current,
    };
    setIsResizingSidebar(true);
  }

  function handleSidebarResizeKeyDown(
    event: ReactKeyboardEvent<HTMLDivElement>
  ) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      persistSidebarWidth(sidebarWidthRef.current - SIDEBAR_KEYBOARD_STEP);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      persistSidebarWidth(sidebarWidthRef.current + SIDEBAR_KEYBOARD_STEP);
    } else if (event.key === "Home") {
      event.preventDefault();
      persistSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
    }
  }

  useEffect(() => {
    const title = formatWindowTitle({
      activeRequestName: activeSavedRef?.name ?? null,
      isDirty,
    });
    document.title = title;
    void Window.SetTitle(title).catch(() => {
      // Ignore outside native Wails runtime (e.g., Vite browser preview).
    });
  }, [activeSavedRef?.name, isDirty]);

  useEffect(() => {
    const controller = autoSaveControllerRef.current;
    if (!controller) {
      return;
    }
    controller.setEnabled(autoSaveEnabled);
    controller.notifyChange();
  }, [autoSaveEnabled, currentSnapshot, baselineSnapshot, activeSavedRef]);

  useEffect(() => {
    const controller = autoSaveControllerRef.current;
    return () => {
      controller?.dispose();
    };
  }, []);

  useEffect(() => {
    const unsubscribe = Events.On(EVENT_BEFORE_CLOSE, () => {
      void (async () => {
        try {
          await autoSaveControllerRef.current?.flush();
        } finally {
          await Events.Emit(EVENT_CLOSE_READY, null);
        }
      })();
    });
    return () => {
      unsubscribe();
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
    autoSaveControllerRef.current?.cancelPending();
    resetResponseState();
    const nextDraft = savedRequestToDraft(req);
    const nextSnapshot = serializeRequestDraft(nextDraft);
    const nextRef: ActiveSavedRef = {
      collectionId,
      requestId: req.id,
      name: req.name,
    };
    draftRef.current = nextDraft;
    currentSnapshotRef.current = nextSnapshot;
    baselineSnapshotRef.current = nextSnapshot;
    activeSavedRefCurrent.current = nextRef;
    setDraft(nextDraft);
    setBaselineSnapshot(nextSnapshot);
    setActiveSavedRef(nextRef);
    setEditorSessionId((prev) => prev + 1);
    setSaveStatus("idle");
    setSaveError(null);
  }

  function resetEditorToEmpty() {
    autoSaveControllerRef.current?.cancelPending();
    resetResponseState();
    const emptyDraft = createEmptyRequestDraft();
    const emptySnapshot = serializeRequestDraft(emptyDraft);
    draftRef.current = emptyDraft;
    currentSnapshotRef.current = emptySnapshot;
    baselineSnapshotRef.current = emptySnapshot;
    activeSavedRefCurrent.current = null;
    setDraft(emptyDraft);
    setBaselineSnapshot(emptySnapshot);
    setActiveSavedRef(null);
    setEditorSessionId((prev) => prev + 1);
    setSaveStatus("idle");
    setSaveError(null);
  }

  async function flushAutoSaveIfApplicable(): Promise<boolean> {
    if (isFlushingNavigationRef.current) {
      return false;
    }
    const controller = autoSaveControllerRef.current;
    if (!controller) {
      return true;
    }
    if (!autoSaveEnabledRef.current || activeSavedRefCurrent.current === null) {
      return true;
    }
    const hasPendingChanges =
      currentSnapshotRef.current !== baselineSnapshotRef.current ||
      controller.isSaving();
    if (!hasPendingChanges) {
      return true;
    }

    isFlushingNavigationRef.current = true;
    try {
      return await controller.flush();
    } finally {
      isFlushingNavigationRef.current = false;
    }
  }

  async function handleToggleAutoSave() {
    if (isUpdatingAutoSave) {
      return;
    }

    const previous = autoSaveEnabled;
    const next = !previous;
    setIsUpdatingAutoSave(true);
    setAutoSaveEnabled(next);
    autoSaveEnabledRef.current = next;
    autoSaveControllerRef.current?.setEnabled(next);

    try {
      const persisted = await WorkspaceService.SetAutoSave(next);
      setAutoSaveEnabled(persisted);
      autoSaveEnabledRef.current = persisted;
      autoSaveControllerRef.current?.setEnabled(persisted);
    } catch (err: unknown) {
      setAutoSaveEnabled(previous);
      autoSaveEnabledRef.current = previous;
      autoSaveControllerRef.current?.setEnabled(previous);
      setWorkspaceError(
        extractErrorMessage(err, "Failed to update auto-save preference.")
      );
    } finally {
      setIsUpdatingAutoSave(false);
    }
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

  async function refreshEnvironments() {
    const items = await WorkspaceService.ListEnvironments();
    const list = items ?? [];
    setWorkspaceState((prev) => ({
      ...prev,
      environments: list,
      activeEnvironmentId: list.some((e) => e.id === prev.activeEnvironmentId)
        ? prev.activeEnvironmentId
        : "",
    }));
  }

  async function handleSelectActiveEnvironment(id: string) {
    if (isUpdatingActiveEnvironment) {
      return;
    }
    setIsUpdatingActiveEnvironment(true);
    try {
      const persisted = await WorkspaceService.SetActiveEnvironment(id);
      setWorkspaceState((prev) => ({
        ...prev,
        activeEnvironmentId: persisted ?? "",
      }));
    } finally {
      setIsUpdatingActiveEnvironment(false);
    }
  }

  async function handleTopBarSelectEnvironment(id: string) {
    setWorkspaceError(null);
    try {
      await handleSelectActiveEnvironment(id);
    } catch (err: unknown) {
      setWorkspaceError(
        extractErrorMessage(err, "Failed to switch active environment.")
      );
    }
  }

  async function handleCreateEnvironment(name: string): Promise<Environment> {
    const created = await WorkspaceService.CreateEnvironment(name);
    await refreshEnvironments();
    return created;
  }

  async function handleRenameEnvironment(
    id: string,
    name: string
  ): Promise<Environment> {
    const renamed = await WorkspaceService.RenameEnvironment(id, name);
    await refreshEnvironments();
    return renamed;
  }

  async function handleUpdateEnvironment(
    id: string,
    input: EnvironmentInput
  ): Promise<Environment> {
    const updated = await WorkspaceService.UpdateEnvironment(id, input);
    await refreshEnvironments();
    return updated;
  }

  async function handleDeleteEnvironment(id: string): Promise<void> {
    await WorkspaceService.DeleteEnvironment(id);
    await refreshEnvironments();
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
          environments: nextState.environments ?? [],
          activeEnvironmentId: nextState.activeEnvironmentId ?? "",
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

  async function handleRequestSelectWorkspace() {
    if (isDirty) {
      if (autoSaveEnabled && activeSavedRef !== null) {
        const flushed = await flushAutoSaveIfApplicable();
        if (!flushed) {
          return;
        }
        void performSelectWorkspace();
        return;
      }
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
    const affectsActive =
      activeSavedRefCurrent.current?.collectionId === deletedId;
    if (affectsActive) {
      autoSaveControllerRef.current?.cancelPending();
    }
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
      if (activeSavedRefCurrent.current?.collectionId === deletedId) {
        resetEditorToEmpty();
      }
      setPendingDeleteCollection(null);
    } catch (err: unknown) {
      if (affectsActive) {
        autoSaveControllerRef.current?.notifyChange();
      }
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

  async function handleSelectRequest(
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
      if (autoSaveEnabled && activeSavedRef !== null) {
        const flushed = await flushAutoSaveIfApplicable();
        if (!flushed) {
          return;
        }
        await performOpenRequest(collectionId, requestId);
        return;
      }
      setPendingDiscardAction({
        type: "open-request",
        collectionId,
        requestId,
        requestName,
      });
      return;
    }

    await performOpenRequest(collectionId, requestId);
  }

  async function handleNewRequest() {
    if (isDirty) {
      if (autoSaveEnabled && activeSavedRef !== null) {
        const flushed = await flushAutoSaveIfApplicable();
        if (!flushed) {
          return;
        }
        resetEditorToEmpty();
        return;
      }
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
    let canSwitchToCreated = !isDirty;
    if (isDirty && autoSaveEnabled && activeSavedRef !== null) {
      canSwitchToCreated = await flushAutoSaveIfApplicable();
    }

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
      if (canSwitchToCreated) {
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
      if (
        activeSavedRefCurrent.current?.collectionId === collectionId &&
        activeSavedRefCurrent.current?.requestId === requestId
      ) {
        activeSavedRefCurrent.current = {
          ...activeSavedRefCurrent.current,
          name: renamed.name,
        };
      }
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
    let canSwitchToDuplicated = !isDirty;
    if (isDirty && autoSaveEnabled && activeSavedRef !== null) {
      canSwitchToDuplicated = await flushAutoSaveIfApplicable();
    }

    try {
      const duplicated = await WorkspaceService.DuplicateRequest(
        collectionId,
        requestId,
        ""
      );
      await refreshCollections();
      expandCollection(collectionId);
      if (canSwitchToDuplicated) {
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
    const affectsActive =
      activeSavedRefCurrent.current?.collectionId === collection.id &&
      activeSavedRefCurrent.current?.requestId === request.id;
    if (affectsActive) {
      autoSaveControllerRef.current?.cancelPending();
    }
    setIsDeletingRequest(true);
    setWorkspaceError(null);
    try {
      await WorkspaceService.DeleteRequest(collection.id, request.id);
      await refreshCollections();
      if (
        activeSavedRefCurrent.current?.collectionId === collection.id &&
        activeSavedRefCurrent.current?.requestId === request.id
      ) {
        resetEditorToEmpty();
      }
      setPendingDeleteRequest(null);
    } catch (err: unknown) {
      if (affectsActive) {
        autoSaveControllerRef.current?.notifyChange();
      }
      setWorkspaceError(extractErrorMessage(err, "Failed to delete request."));
      setPendingDeleteRequest(null);
    } finally {
      setIsDeletingRequest(false);
    }
  }

  async function handleSave() {
    if (!activeSavedRef) {
      if (isSaving) {
        return;
      }
      if (canSaveToWorkspace) {
        setSaveModalError(null);
        setSaveModalMode("save");
      }
      return;
    }

    await autoSaveControllerRef.current?.saveManual();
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

    autoSaveControllerRef.current?.cancelPending();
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
      const nextRef: ActiveSavedRef = {
        collectionId,
        requestId: created.id,
        name: created.name,
      };
      activeSavedRefCurrent.current = nextRef;
      baselineSnapshotRef.current = snapshotBeingSaved;
      setActiveSavedRef(nextRef);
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
  const sendShortcutRef = useRef(handleSend);
  sendShortcutRef.current = handleSend;

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const shortcut = matchAppShortcut(event);
      if (shortcut === "save") {
        event.preventDefault();
        if (!anyModalOpen) {
          void saveShortcutRef.current();
        }
        return;
      }
      if (shortcut === "send" && !anyModalOpen) {
        event.preventDefault();
        event.stopPropagation();
        void sendShortcutRef.current();
      }
    }

    // Use capture phase so Ctrl/Cmd+Enter and Ctrl/Cmd+S work reliably inside CodeMirror.
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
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

  async function handleOpenExportModal(
    target: ExportModalInitialTarget | null
  ) {
    if (!workspaceReady) {
      return;
    }
    if (isDirty && autoSaveEnabled && activeSavedRef !== null) {
      await flushAutoSaveIfApplicable();
    }
    setExportInitialTarget(target);
    setExportModalOpen(true);
  }

  async function handleExportCollection(
    collectionId: string,
    destPath: string
  ): Promise<ExportResult> {
    return WorkspaceService.ExportCollection(collectionId, destPath);
  }

  async function handleExportEnvironment(
    environmentId: string,
    destPath: string
  ): Promise<ExportResult> {
    return WorkspaceService.ExportEnvironment(environmentId, destPath);
  }

  async function handleExportBundle(
    collectionId: string,
    environmentIds: string[],
    destPath: string
  ): Promise<ExportResult> {
    return WorkspaceService.ExportBundle(collectionId, environmentIds, destPath);
  }

  async function handleImportFromFile() {
    if (!workspaceReady || isImporting) {
      return;
    }

    setIsImporting(true);
    let selectedPath = "";

    try {
      const picked = await Dialogs.OpenFile({
        Title: "Import Collection or Environment JSON",
        Message:
          "Choose a RequestMonkey JSON export (collection, environment, or bundle) or a Postman Collection v2.1 JSON file to import.",
        CanChooseFiles: true,
        CanChooseDirectories: false,
        AllowsMultipleSelection: false,
        Filters: [
          {
            DisplayName: "JSON Files (*.json)",
            Pattern: "*.json",
          },
        ],
      });

      if (typeof picked !== "string" || picked.trim() === "") {
        return;
      }

      selectedPath = picked;
      const result = await WorkspaceService.ImportFile(selectedPath);

      try {
        await Promise.all([refreshCollections(), refreshEnvironments()]);
      } catch (refreshErr: unknown) {
        setWorkspaceError(
          extractErrorMessage(
            refreshErr,
            "Imported successfully, but failed to refresh workspace view."
          )
        );
      }

      if (result.collection?.id) {
        expandCollection(result.collection.id);
      }

      setImportModalState({
        status: "success",
        result,
      });
    } catch (err: unknown) {
      if (!isDialogCancelledError(err)) {
        setImportModalState({
          status: "error",
          filePath: selectedPath,
          error: extractErrorMessage(err, "Failed to import JSON file."),
        });
      }
    } finally {
      setIsImporting(false);
    }
  }

  const deleteCollectionDescription = pendingDeleteCollection
    ? (() => {
        const count = pendingDeleteCollection.requestCount;
        const reqPart =
          count > 0
            ? ` and its ${count} saved ${count === 1 ? "request" : "requests"}`
            : "";
        const isActiveCol =
          activeSavedRef?.collectionId === pendingDeleteCollection.id;
        const activePart = isActiveCol
          ? isDirty
            ? " The currently open request belongs to this collection and its unsaved changes will be discarded."
            : " The currently open request belongs to this collection and will be cleared from the editor."
          : "";
        return `Are you sure you want to delete "${pendingDeleteCollection.name}"${reqPart}? This permanently removes its JSON file from your workspace folder.${activePart}`;
      })()
    : "";

  const deleteRequestDescription = pendingDeleteRequest
    ? (() => {
        const isActiveReq =
          activeSavedRef?.collectionId ===
            pendingDeleteRequest.collection.id &&
          activeSavedRef?.requestId === pendingDeleteRequest.request.id;
        const activePart = isActiveReq
          ? isDirty
            ? " This request is currently open with unsaved changes and will be cleared from the editor."
            : " This request is currently open and will be cleared from the editor."
          : "";
        return `Are you sure you want to delete "${pendingDeleteRequest.request.name}" from "${pendingDeleteRequest.collection.name}"?${activePart}`;
      })()
    : "";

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
      <header className="flex h-11 shrink-0 items-center justify-end border-b border-slate-800 bg-slate-900 px-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!workspaceReady || isImporting}
              onClick={() => void handleImportFromFile()}
              title={
                !workspaceReady
                  ? "Select a workspace folder to import"
                  : "Import a RequestMonkey JSON export or a Postman Collection v2.1 JSON file"
              }
              className="cursor-pointer rounded border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-xs text-slate-300 transition-colors hover:border-slate-600 hover:bg-slate-800 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isImporting ? "Importing..." : "Import"}
            </button>
            <button
              type="button"
              disabled={
                !workspaceReady ||
                (collections.length === 0 && environments.length === 0)
              }
              onClick={() => void handleOpenExportModal(null)}
              title={
                !workspaceReady
                  ? "Select a workspace folder to export"
                  : collections.length === 0 && environments.length === 0
                    ? "Create a collection or environment before exporting"
                    : "Export a collection, environment, or bundle to JSON"
              }
              className="cursor-pointer rounded border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-xs text-slate-300 transition-colors hover:border-slate-600 hover:bg-slate-800 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Export
            </button>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoSaveEnabled}
            aria-label="Toggle auto-save"
            disabled={isUpdatingAutoSave}
            onClick={() => void handleToggleAutoSave()}
            title={
              autoSaveEnabled
                ? "Auto-save is on (saves dirty requests after 5s of inactivity)"
                : "Auto-save is off (use Ctrl+S or Save button to save)"
            }
            className="inline-flex cursor-pointer items-center gap-2 rounded border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-xs text-slate-300 transition-colors hover:border-slate-600 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span>Auto-save</span>
            <span
              aria-hidden="true"
              className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                autoSaveEnabled ? "bg-blue-600" : "bg-slate-600"
              }`}
            >
              <span
                className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
                  autoSaveEnabled ? "translate-x-3.5" : "translate-x-0.5"
                }`}
              />
            </span>
          </button>
          <div className="flex items-center gap-1.5">
            <label
              htmlFor="active-environment-select"
              className="flex items-center gap-1.5 text-xs text-slate-400"
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  activeEnvironmentId ? "bg-emerald-400" : "bg-slate-600"
                }`}
              />
              <span className="sr-only">Active environment</span>
            </label>
            <select
              id="active-environment-select"
              value={activeEnvironmentId}
              disabled={!workspaceReady || isUpdatingActiveEnvironment}
              onChange={(e) =>
                void handleTopBarSelectEnvironment(e.target.value)
              }
              title={
                workspaceReady
                  ? "Select active environment"
                  : "Select a workspace folder to choose an environment"
              }
              className="max-w-44 cursor-pointer rounded border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs text-slate-200 transition-colors hover:border-slate-600 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value="" className="bg-slate-900 text-slate-300">
                Environment: None
              </option>
              {environments.map((env) => (
                <option
                  key={env.id}
                  value={env.id}
                  className="bg-slate-900 text-slate-100"
                >
                  {env.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!workspaceReady}
              onClick={() => setEnvironmentModalOpen(true)}
              title={
                workspaceReady
                  ? "Manage environments and variables"
                  : "Select a workspace folder to manage environments"
              }
              className="cursor-pointer rounded border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-xs text-slate-300 transition-colors hover:border-slate-600 hover:bg-slate-800 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Manage
            </button>
          </div>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex min-h-0 flex-1">
        {/* Workspace & Collections Sidebar */}
        <WorkspaceSidebar
          width={sidebarWidth}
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
          isImporting={isImporting}
          error={workspaceError}
          onDismissError={() => setWorkspaceError(null)}
          onSelectWorkspace={() => void handleRequestSelectWorkspace()}
          onImportFromFile={() => void handleImportFromFile()}
          onCreateCollection={handleCreateCollection}
          onRenameCollection={handleRenameCollection}
          onExportCollection={(collection) =>
            void handleOpenExportModal({
              mode: "collection",
              collectionId: collection.id,
            })
          }
          onRequestDeleteCollection={setPendingDeleteCollection}
          onSelectRequest={(collectionId, requestId, requestName) =>
            void handleSelectRequest(collectionId, requestId, requestName)
          }
          onCreateRequest={handleCreateRequest}
          onRenameRequest={handleRenameRequest}
          onDuplicateRequest={handleDuplicateRequest}
          onRequestDeleteRequest={(collection, request) =>
            setPendingDeleteRequest({ collection, request })
          }
        />

        {/* Sidebar Resize Handle */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuemin={MIN_SIDEBAR_WIDTH}
          aria-valuemax={getEffectiveMaxSidebarWidth(
            typeof window !== "undefined" ? window.innerWidth : undefined
          )}
          aria-valuenow={sidebarWidth}
          tabIndex={0}
          title="Drag to resize sidebar (double-click to reset)"
          onPointerDown={handleSidebarResizePointerDown}
          onDoubleClick={() => persistSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
          onKeyDown={handleSidebarResizeKeyDown}
          className="group relative z-10 -mx-1 w-2 shrink-0 cursor-col-resize select-none focus:outline-none"
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 transition-colors ${
              isResizingSidebar
                ? "bg-blue-500"
                : "bg-transparent group-hover:bg-blue-500/70 group-focus-visible:bg-blue-500"
            }`}
          />
        </div>

        {/* Request & Response Area */}
        <main className="flex min-w-0 flex-1 flex-col">
          <RequestPanel
            editorSessionId={editorSessionId}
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
            workspaceReady={workspaceReady}
            canSaveToWorkspace={canSaveToWorkspace}
            onSave={() => void handleSave()}
            onSaveAs={handleOpenSaveAs}
            onNewRequest={() => void handleNewRequest()}
            activeEnvironmentName={activeEnvironment?.name ?? null}
            variableContext={variableContext}
            unresolvedVariables={unresolvedVariables}
            canManageEnvironments={workspaceReady}
            onOpenEnvironments={() => setEnvironmentModalOpen(true)}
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
        onSelectWorkspace={() => void handleRequestSelectWorkspace()}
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
        description={deleteCollectionDescription}
        confirmLabel={isDeletingCollection ? "Deleting..." : "Delete"}
        destructive
        busy={isDeletingCollection}
        onConfirm={() => void handleConfirmDeleteCollection()}
        onCancel={() => setPendingDeleteCollection(null)}
      />

      <ConfirmDialog
        open={pendingDeleteRequest !== null}
        title="Delete request"
        description={deleteRequestDescription}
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

      <EnvironmentManagerModal
        open={environmentModalOpen}
        workspaceReady={workspaceReady}
        environments={environments}
        activeEnvironmentId={activeEnvironmentId}
        onCreateEnvironment={handleCreateEnvironment}
        onRenameEnvironment={handleRenameEnvironment}
        onUpdateEnvironment={handleUpdateEnvironment}
        onDeleteEnvironment={handleDeleteEnvironment}
        onSelectActiveEnvironment={handleSelectActiveEnvironment}
        onRequestExportEnvironment={(environmentId) => {
          setEnvironmentModalOpen(false);
          void handleOpenExportModal({
            mode: "environment",
            environmentId,
          });
        }}
        onClose={() => setEnvironmentModalOpen(false)}
      />

      <ExportModal
        open={exportModalOpen}
        workspaceReady={workspaceReady}
        collections={collections}
        environments={environments}
        activeEnvironmentId={activeEnvironmentId}
        initialTarget={exportInitialTarget}
        unsavedCollectionId={isDirty ? activeSavedRef?.collectionId ?? null : null}
        onExportCollection={handleExportCollection}
        onExportEnvironment={handleExportEnvironment}
        onExportBundle={handleExportBundle}
        onClose={() => setExportModalOpen(false)}
      />

      <ImportResultModal
        state={importModalState}
        busy={isImporting}
        onImportAnother={() => void handleImportFromFile()}
        onClose={() => setImportModalState(null)}
      />
    </div>
  );
}

export default App;
