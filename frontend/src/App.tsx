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
  type FolderSummary,
  type HTTPAuth,
  type HTTPResponse,
  type SaveRequestInput,
  type SavedRequest,
  type SavedRequestSummary,
  type WorkspaceState,
} from "../bindings/github.com/guilhermec94/request-monkey/services";
import { ConfirmDialog } from "./components/ConfirmDialog";
import {
  EnvironmentManagerModal,
  type ManagerModalSection,
} from "./components/EnvironmentManagerModal";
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
import {
  RequestTabBar,
  type RequestTabBarItem,
} from "./components/RequestTabBar";
import { ResponsePanel } from "./components/ResponsePanel";
import { MoveRequestModal } from "./components/MoveRequestModal";
import { SaveRequestModal } from "./components/SaveRequestModal";
import { WorkspacePromptModal } from "./components/WorkspacePromptModal";
import { WorkspaceSidebar } from "./components/WorkspaceSidebar";
import {
  AUTO_SAVE_DELAY_MS,
  MultiTabAutoSaveController,
  type MultiTabAutoSaveCandidate,
} from "./utils/autoSave";
import {
  collectCollectionFolderIds,
  collectFolderDescendantStats,
  findFolderAncestorIds,
  findRequestLocation,
} from "./utils/collectionTree";
import { extractErrorMessage, isDialogCancelledError } from "./utils/errors";
import {
  buildVariableResolutionContext,
  findUnresolvedVariables,
} from "./utils/interpolation";
import {
  closeRequestTab,
  closeTabsMatching,
  createRequestTab,
  findTabBySavedRef,
  formatFullRequestPath,
  formatTabTitle,
  getDirtyCollectionIds,
  getDirtyRequestKeys,
  getDirtyTabs,
  isTabDirty,
  openNewRequestTab,
  openSavedRequestTab,
  type RequestSubTab,
  type RequestTabItem,
  type SavedRequestRef,
} from "./utils/requestTabs";
import { matchAppShortcut } from "./utils/shortcuts";
import {
  DEFAULT_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  SIDEBAR_KEYBOARD_STEP,
  clampSidebarWidth,
  getEffectiveMaxSidebarWidth,
} from "./utils/sidebarWidth";
import {
  applyThemeToDocument,
  normalizeTheme,
  readCachedTheme,
  toggleTheme,
  writeCachedTheme,
  type ThemeMode,
} from "./utils/theme";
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

type AppRequestTab = RequestTabItem<RequestDraft, HTTPResponse>;

type PendingDiscardAction =
  | {
      type: "close-tab";
      tabId: string;
      tabTitle: string;
    }
  | {
      type: "switch-workspace";
      dirtyTabTitles: string[];
    };

function App() {
  const nextTabCounterRef = useRef(1);

  function createEmptyTab(): AppRequestTab {
    const id = `tab-${nextTabCounterRef.current++}`;
    const emptyDraft = createEmptyRequestDraft();
    return createRequestTab<RequestDraft, HTTPResponse>({
      id,
      draft: emptyDraft,
      snapshot: serializeRequestDraft(emptyDraft),
      savedRef: null,
    });
  }

  function createSavedTab(
    collectionId: string,
    req: SavedRequest,
    initialSaveStatus: "idle" | "saved" = "idle"
  ): AppRequestTab {
    const id = `tab-${nextTabCounterRef.current++}`;
    const nextDraft = savedRequestToDraft(req);
    const nextSnapshot = serializeRequestDraft(nextDraft);
    const tab = createRequestTab<RequestDraft, HTTPResponse>({
      id,
      draft: nextDraft,
      snapshot: nextSnapshot,
      savedRef: {
        collectionId,
        requestId: req.id,
        name: req.name,
      },
    });
    return initialSaveStatus === "idle"
      ? tab
      : { ...tab, saveStatus: initialSaveStatus };
  }

  const [initialTab] = useState<AppRequestTab>(() => createEmptyTab());
  const [tabs, setTabs] = useState<AppRequestTab[]>(() => [initialTab]);
  const [activeTabId, setActiveTabId] = useState<string>(() => initialTab.id);

  const [autoSaveEnabled, setAutoSaveEnabled] = useState(true);
  const [isUpdatingAutoSave, setIsUpdatingAutoSave] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(() => readCachedTheme());
  const [isUpdatingTheme, setIsUpdatingTheme] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SIDEBAR_WIDTH);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const sidebarWidthRef = useRef(sidebarWidth);
  sidebarWidthRef.current = sidebarWidth;
  const sidebarDragStartRef = useRef<{
    startX: number;
    startWidth: number;
  } | null>(null);

  const activeHttpRunIdRef = useRef(0);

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
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(
    () => new Set()
  );

  const [pendingDeleteCollection, setPendingDeleteCollection] =
    useState<CollectionSummary | null>(null);
  const [isDeletingCollection, setIsDeletingCollection] = useState(false);

  const [pendingDeleteFolder, setPendingDeleteFolder] = useState<{
    collection: CollectionSummary;
    folder: FolderSummary;
  } | null>(null);
  const [isDeletingFolder, setIsDeletingFolder] = useState(false);

  const [pendingDeleteRequest, setPendingDeleteRequest] = useState<{
    collection: CollectionSummary;
    request: SavedRequestSummary;
  } | null>(null);
  const [isDeletingRequest, setIsDeletingRequest] = useState(false);

  const [pendingMoveRequest, setPendingMoveRequest] = useState<{
    collection: CollectionSummary;
    request: SavedRequestSummary;
    currentFolderId: string;
  } | null>(null);
  const [isMovingRequest, setIsMovingRequest] = useState(false);
  const [moveModalError, setMoveModalError] = useState<string | null>(null);

  const [saveModalState, setSaveModalState] = useState<{
    mode: "save" | "save-as";
    tabId: string;
  } | null>(null);
  const [saveModalError, setSaveModalError] = useState<string | null>(null);
  const [isSubmittingSaveModal, setIsSubmittingSaveModal] = useState(false);

  const [pendingDiscardAction, setPendingDiscardAction] =
    useState<PendingDiscardAction | null>(null);

  const [managerModalState, setManagerModalState] = useState<{
    open: boolean;
    section: ManagerModalSection;
    collectionId: string | null;
  }>({
    open: false,
    section: "environments",
    collectionId: null,
  });
  const [isUpdatingActiveEnvironment, setIsUpdatingActiveEnvironment] =
    useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportInitialTarget, setExportInitialTarget] =
    useState<ExportModalInitialTarget | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importModalState, setImportModalState] =
    useState<ImportModalState | null>(null);

  const tabsRef = useRef<AppRequestTab[]>(tabs);
  tabsRef.current = tabs;
  const activeTabIdRef = useRef<string>(activeTabId);
  activeTabIdRef.current = activeTabId;
  const autoSaveEnabledRef = useRef(autoSaveEnabled);
  autoSaveEnabledRef.current = autoSaveEnabled;
  const isFlushingRef = useRef(false);

  function applyTabsState(nextTabs: AppRequestTab[], nextActiveId?: string) {
    tabsRef.current = nextTabs;
    setTabs(nextTabs);
    if (nextActiveId !== undefined) {
      activeTabIdRef.current = nextActiveId;
      setActiveTabId(nextActiveId);
    }
  }

  function updateTabById(
    tabId: string,
    updater: (tab: AppRequestTab) => AppRequestTab
  ) {
    const next = tabsRef.current.map((tab) =>
      tab.id === tabId ? updater(tab) : tab
    );
    tabsRef.current = next;
    setTabs(next);
  }

  const collections = workspaceState.collections ?? [];
  const environments = workspaceState.environments ?? [];
  const activeEnvironmentId = workspaceState.activeEnvironmentId ?? "";
  const workspaceReady = workspaceState.status === "ready";
  const canSaveToWorkspace = workspaceReady && collections.length > 0;

  const activeTab = useMemo(
    () => tabs.find((tab) => tab.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );

  const activeSavedRef = activeTab.savedRef;
  const isDirty = isTabDirty(activeTab);

  const collectionNameById = useMemo(
    () => new Map(collections.map((c) => [c.id, c.name])),
    [collections]
  );

  function getTabDisplayTitle(tab: AppRequestTab): string {
    if (!tab.savedRef) {
      return formatTabTitle(null, null);
    }
    const location = findRequestLocation(
      collections,
      tab.savedRef.collectionId,
      tab.savedRef.requestId
    );
    const collectionName =
      location?.collectionName ??
      collectionNameById.get(tab.savedRef.collectionId) ??
      null;
    return formatTabTitle(tab.savedRef, collectionName, location?.folderNames);
  }

  const activeRequestLocation = useMemo(
    () =>
      activeSavedRef
        ? findRequestLocation(
            collections,
            activeSavedRef.collectionId,
            activeSavedRef.requestId
          )
        : null,
    [collections, activeSavedRef]
  );

  const activeCollection = useMemo(
    () =>
      activeSavedRef
        ? collections.find((c) => c.id === activeSavedRef.collectionId) ?? null
        : null,
    [collections, activeSavedRef]
  );

  const activeCollectionName = activeSavedRef
    ? activeRequestLocation?.collectionName ??
      activeCollection?.name ??
      collectionNameById.get(activeSavedRef.collectionId) ??
      null
    : null;

  const activeFolderNames = activeRequestLocation?.folderNames ?? [];

  const dirtyRequestKeys = useMemo(() => getDirtyRequestKeys(tabs), [tabs]);
  const dirtyCollectionIds = useMemo(() => getDirtyCollectionIds(tabs), [tabs]);

  const tabBarItems = useMemo<RequestTabBarItem[]>(
    () =>
      tabs.map((tab) => {
        const location = tab.savedRef
          ? findRequestLocation(
              collections,
              tab.savedRef.collectionId,
              tab.savedRef.requestId
            )
          : null;
        const colName = tab.savedRef
          ? location?.collectionName ??
            collectionNameById.get(tab.savedRef.collectionId) ??
            null
          : null;
        return {
          id: tab.id,
          method: tab.draft.method,
          title: formatTabTitle(tab.savedRef, colName, location?.folderNames),
          fullPath: formatFullRequestPath(
            tab.savedRef,
            colName,
            location?.folderNames
          ),
          isSaved: tab.savedRef !== null,
          isDirty: isTabDirty(tab),
          isSaving: tab.isSaving,
          hasSaveError: tab.saveStatus === "error",
          saveError: tab.saveError,
          isLoading: tab.isLoading,
        };
      }),
    [tabs, collections, collectionNameById]
  );

  const buildCandidateForTab = (
    tab: AppRequestTab | undefined
  ): MultiTabAutoSaveCandidate<SaveRequestInput> | null => {
    if (!tab || !tab.savedRef || !isTabDirty(tab)) {
      return null;
    }
    return {
      tabId: tab.id,
      target: { ...tab.savedRef },
      snapshot: tab.snapshot,
      payload: toSaveRequestInput(tab.savedRef.name, tab.draft),
    };
  };

  const performSavedRequestUpdateRef = useRef<
    (candidate: MultiTabAutoSaveCandidate<SaveRequestInput>) => Promise<void>
  >(async () => {});

  const autoSaveControllerRef = useRef<MultiTabAutoSaveController<SaveRequestInput> | null>(
    null
  );
  if (autoSaveControllerRef.current === null) {
    autoSaveControllerRef.current =
      new MultiTabAutoSaveController<SaveRequestInput>({
        delayMs: AUTO_SAVE_DELAY_MS,
        initialEnabled: true,
        getPendingCandidate: (tabId) => {
          const tab = tabsRef.current.find((t) => t.id === tabId);
          return buildCandidateForTab(tab);
        },
        getAllPendingCandidates: () => {
          const candidates: MultiTabAutoSaveCandidate<SaveRequestInput>[] = [];
          for (const tab of tabsRef.current) {
            const candidate = buildCandidateForTab(tab);
            if (candidate) {
              candidates.push(candidate);
            }
          }
          return candidates;
        },
        performSave: (candidate) =>
          performSavedRequestUpdateRef.current(candidate),
      });
  }

  performSavedRequestUpdateRef.current = async (candidate) => {
    updateTabById(candidate.tabId, (tab) => ({
      ...tab,
      isSaving: true,
      saveError: null,
    }));

    try {
      await WorkspaceService.UpdateRequest(
        candidate.target.collectionId,
        candidate.target.requestId,
        candidate.payload
      );

      updateTabById(candidate.tabId, (tab) => {
        const stillMatchesTarget =
          tab.savedRef !== null &&
          tab.savedRef.collectionId === candidate.target.collectionId &&
          tab.savedRef.requestId === candidate.target.requestId;
        if (!stillMatchesTarget) {
          return { ...tab, isSaving: false };
        }
        return {
          ...tab,
          baselineSnapshot: candidate.snapshot,
          isSaving: false,
          saveStatus: tab.snapshot === candidate.snapshot ? "saved" : "idle",
          saveError: null,
        };
      });

      try {
        await refreshCollections();
      } catch (refreshErr: unknown) {
        setWorkspaceError(
          extractErrorMessage(refreshErr, "Failed to refresh collections.")
        );
      }
    } catch (err: unknown) {
      const message = extractErrorMessage(err, "Failed to save request.");
      updateTabById(candidate.tabId, (tab) => {
        const stillMatchesTarget =
          tab.savedRef !== null &&
          tab.savedRef.collectionId === candidate.target.collectionId &&
          tab.savedRef.requestId === candidate.target.requestId;
        if (!stillMatchesTarget) {
          return { ...tab, isSaving: false };
        }
        return {
          ...tab,
          isSaving: false,
          saveStatus: "error",
          saveError: message,
        };
      });
      throw err;
    }
  };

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
    () =>
      findUnresolvedVariables(
        activeTab.draft,
        activeEnvironment?.variables,
        activeCollection?.auth
      ),
    [activeTab.draft, activeEnvironment, activeCollection]
  );

  const workspacePromptOpen =
    !workspaceLoading &&
    !promptDismissed &&
    (workspaceState.status === "unconfigured" ||
      workspaceState.status === "missing");

  const anyModalOpen =
    workspacePromptOpen ||
    saveModalState !== null ||
    pendingMoveRequest !== null ||
    pendingDeleteCollection !== null ||
    pendingDeleteFolder !== null ||
    pendingDeleteRequest !== null ||
    pendingDiscardAction !== null ||
    managerModalState.open ||
    exportModalOpen ||
    importModalState !== null;

  function openManageEnvironments() {
    setManagerModalState({
      open: true,
      section: "environments",
      collectionId: null,
    });
  }

  function openManageCollectionAuth(collectionId?: string | null) {
    setManagerModalState({
      open: true,
      section: "collection-auth",
      collectionId: collectionId ?? null,
    });
  }

  function closeManagerModal() {
    setManagerModalState((prev) => ({
      ...prev,
      open: false,
    }));
  }

  useEffect(() => {
    applyThemeToDocument(theme);
    writeCachedTheme(theme);
  }, [theme]);

  useEffect(() => {
    let active = true;

    async function loadInitialState() {
      const [
        workspaceResult,
        autoSaveResult,
        sidebarWidthResult,
        themeResult,
      ] = await Promise.allSettled([
        WorkspaceService.GetWorkspaceState(),
        WorkspaceService.GetAutoSave(),
        WorkspaceService.GetSidebarWidth(),
        WorkspaceService.GetTheme(),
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

      if (themeResult.status === "fulfilled") {
        const normalized = normalizeTheme(themeResult.value);
        setTheme(normalized);
        applyThemeToDocument(normalized);
        writeCachedTheme(normalized);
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
    return () => {
      controller?.dispose();
    };
  }, []);

  useEffect(() => {
    const unsubscribe = Events.On(EVENT_BEFORE_CLOSE, () => {
      void (async () => {
        try {
          await autoSaveControllerRef.current?.flushAll();
        } finally {
          await Events.Emit(EVENT_CLOSE_READY, null);
        }
      })();
    });
    return () => {
      unsubscribe();
    };
  }, []);

  function updateActiveDraft(updater: (prev: RequestDraft) => RequestDraft) {
    const tabId = activeTabIdRef.current;
    updateTabById(tabId, (tab) => {
      const nextDraft = updater(tab.draft);
      const nextSnapshot = serializeRequestDraft(nextDraft);
      return {
        ...tab,
        draft: nextDraft,
        snapshot: nextSnapshot,
        saveStatus: "idle",
        saveError: null,
      };
    });
    autoSaveControllerRef.current?.notifyChange(tabId);
  }

  function updateActiveSubTab(nextSubTab: RequestSubTab) {
    const tabId = activeTabIdRef.current;
    updateTabById(tabId, (tab) => ({
      ...tab,
      activeSubTab: nextSubTab,
    }));
  }

  function cancelInFlightHttpRequestIfAny(targetTabs?: AppRequestTab[]) {
    const list = targetTabs ?? tabsRef.current;
    if (list.some((t) => t.isLoading)) {
      activeHttpRunIdRef.current += 1;
      void HTTPService.CancelRequest().catch(() => {
        // Ignore transport errors when cancelling in-flight request.
      });
    }
  }

  function resetAllTabsToSingleEmpty() {
    autoSaveControllerRef.current?.cancelAll();
    cancelInFlightHttpRequestIfAny();
    const fresh = createEmptyTab();
    applyTabsState([fresh], fresh.id);
  }

  function handleSelectTab(tabId: string) {
    if (activeTabIdRef.current === tabId) {
      return;
    }
    if (!tabsRef.current.some((t) => t.id === tabId)) {
      return;
    }
    activeTabIdRef.current = tabId;
    setActiveTabId(tabId);
  }

  function performCloseTab(tabId: string) {
    const closingTab = tabsRef.current.find((t) => t.id === tabId);
    if (!closingTab) {
      return;
    }
    autoSaveControllerRef.current?.cancelTab(tabId);
    if (closingTab.isLoading) {
      cancelInFlightHttpRequestIfAny([closingTab]);
    }
    const result = closeRequestTab(
      tabsRef.current,
      activeTabIdRef.current,
      tabId,
      createEmptyTab
    );
    applyTabsState(result.tabs, result.activeTabId);
  }

  async function handleRequestCloseTab(tabId: string) {
    const tab = tabsRef.current.find((t) => t.id === tabId);
    if (!tab) {
      return;
    }

    const controller = autoSaveControllerRef.current;
    const dirty = isTabDirty(tab);
    const saving = controller?.isSaving(tabId) ?? false;

    if (!dirty && !saving) {
      performCloseTab(tabId);
      return;
    }

    if (autoSaveEnabledRef.current && tab.savedRef !== null && controller) {
      const flushed = await controller.flushTab(tabId);
      if (!flushed) {
        // Focus the tab so the user sees its Save failed indicator/error.
        handleSelectTab(tabId);
        return;
      }
      const latest = tabsRef.current.find((t) => t.id === tabId);
      if (!latest || !isTabDirty(latest)) {
        performCloseTab(tabId);
        return;
      }
    }

    handleSelectTab(tabId);
    setPendingDiscardAction({
      type: "close-tab",
      tabId,
      tabTitle: getTabDisplayTitle(tab),
    });
  }

  async function flushAllAutoSavesIfApplicable(): Promise<boolean> {
    if (isFlushingRef.current) {
      return false;
    }
    const controller = autoSaveControllerRef.current;
    if (!controller || !autoSaveEnabledRef.current) {
      return true;
    }

    const hasPending =
      tabsRef.current.some((t) => t.savedRef !== null && isTabDirty(t)) ||
      controller.isSaving();
    if (!hasPending) {
      return true;
    }

    isFlushingRef.current = true;
    try {
      return await controller.flushAll();
    } finally {
      isFlushingRef.current = false;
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

  async function handleToggleTheme() {
    if (isUpdatingTheme) {
      return;
    }

    const previous = theme;
    const next = toggleTheme(previous);
    setTheme(next);
    applyThemeToDocument(next);
    writeCachedTheme(next);
    setIsUpdatingTheme(true);

    try {
      const persisted = normalizeTheme(await WorkspaceService.SetTheme(next));
      setTheme(persisted);
      applyThemeToDocument(persisted);
      writeCachedTheme(persisted);
    } catch (err: unknown) {
      setTheme(previous);
      applyThemeToDocument(previous);
      writeCachedTheme(previous);
      setWorkspaceError(
        extractErrorMessage(err, "Failed to update theme preference.")
      );
    } finally {
      setIsUpdatingTheme(false);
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

  function expandFolderIds(folderIds: ReadonlyArray<string>) {
    if (folderIds.length === 0) {
      return;
    }
    setExpandedFolderIds((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const id of folderIds) {
        if (id && !next.has(id)) {
          next.add(id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }

  function handleToggleFolderExpand(folderId: string) {
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  }

  function expandCollectionAndFolder(
    collectionId: string,
    folderId: string,
    sourceCollections: ReadonlyArray<CollectionSummary> = collections
  ) {
    expandCollection(collectionId);
    if (!folderId) {
      return;
    }
    const targetCol = sourceCollections.find((c) => c.id === collectionId);
    if (!targetCol) {
      expandFolderIds([folderId]);
      return;
    }
    const ancestors = findFolderAncestorIds(targetCol, folderId);
    expandFolderIds(ancestors.length > 0 ? ancestors : [folderId]);
  }

  async function refreshCollections(): Promise<CollectionSummary[]> {
    const items = (await WorkspaceService.ListCollections()) ?? [];
    setWorkspaceState((prev) => ({
      ...prev,
      collections: items,
    }));
    return items;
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

  async function handleUpdateCollectionAuth(
    collectionId: string,
    auth: HTTPAuth
  ): Promise<CollectionSummary> {
    const updated = await WorkspaceService.UpdateCollectionAuth(
      collectionId,
      auth
    );
    await refreshCollections();
    return updated;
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
        setExpandedFolderIds(new Set());
        resetAllTabsToSingleEmpty();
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
    const flushed = await flushAllAutoSavesIfApplicable();
    if (!flushed) {
      return;
    }
    const remainingDirty = getDirtyTabs(tabsRef.current);
    if (remainingDirty.length > 0) {
      setPendingDiscardAction({
        type: "switch-workspace",
        dirtyTabTitles: remainingDirty.map((t) => getTabDisplayTitle(t)),
      });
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
    const deletedFolderIds = collectCollectionFolderIds(
      pendingDeleteCollection
    );
    const affectedTabs = tabsRef.current.filter(
      (t) => t.savedRef?.collectionId === deletedId
    );
    for (const tab of affectedTabs) {
      autoSaveControllerRef.current?.cancelTab(tab.id);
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
      if (deletedFolderIds.length > 0) {
        setExpandedFolderIds((prev) => {
          const next = new Set(prev);
          let changed = false;
          for (const id of deletedFolderIds) {
            if (next.delete(id)) {
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      }

      const closed = closeTabsMatching(
        tabsRef.current,
        activeTabIdRef.current,
        (t) => t.savedRef?.collectionId === deletedId,
        createEmptyTab
      );
      if (closed.removedTabs.length > 0) {
        cancelInFlightHttpRequestIfAny(closed.removedTabs);
        applyTabsState(closed.tabs, closed.activeTabId);
      }
      setPendingDeleteCollection(null);
    } catch (err: unknown) {
      for (const tab of affectedTabs) {
        autoSaveControllerRef.current?.notifyChange(tab.id);
      }
      setWorkspaceError(
        extractErrorMessage(err, "Failed to delete collection.")
      );
      setPendingDeleteCollection(null);
    } finally {
      setIsDeletingCollection(false);
    }
  }

  async function handleCreateFolder(
    collectionId: string,
    parentFolderId: string,
    name: string
  ): Promise<boolean> {
    setWorkspaceError(null);
    try {
      const created = await WorkspaceService.CreateFolder(
        collectionId,
        parentFolderId,
        name
      );
      const nextCollections = await refreshCollections();
      expandCollectionAndFolder(collectionId, created.id, nextCollections);
      return true;
    } catch (err: unknown) {
      setWorkspaceError(extractErrorMessage(err, "Failed to create folder."));
      return false;
    }
  }

  async function handleRenameFolder(
    collectionId: string,
    folderId: string,
    name: string
  ): Promise<boolean> {
    setWorkspaceError(null);
    try {
      await WorkspaceService.RenameFolder(collectionId, folderId, name);
      await refreshCollections();
      return true;
    } catch (err: unknown) {
      setWorkspaceError(extractErrorMessage(err, "Failed to rename folder."));
      return false;
    }
  }

  async function handleConfirmDeleteFolder() {
    if (!pendingDeleteFolder || isDeletingFolder) {
      return;
    }

    const { collection, folder } = pendingDeleteFolder;
    const stats = collectFolderDescendantStats(folder);
    const affectedTabs = tabsRef.current.filter(
      (t) =>
        t.savedRef?.collectionId === collection.id &&
        stats.requestIds.has(t.savedRef.requestId)
    );
    for (const tab of affectedTabs) {
      autoSaveControllerRef.current?.cancelTab(tab.id);
    }

    setIsDeletingFolder(true);
    setWorkspaceError(null);
    try {
      await WorkspaceService.DeleteFolder(collection.id, folder.id);
      await refreshCollections();

      setExpandedFolderIds((prev) => {
        const next = new Set(prev);
        let changed = false;
        for (const id of stats.folderIds) {
          if (next.delete(id)) {
            changed = true;
          }
        }
        return changed ? next : prev;
      });

      const closed = closeTabsMatching(
        tabsRef.current,
        activeTabIdRef.current,
        (t) =>
          t.savedRef?.collectionId === collection.id &&
          stats.requestIds.has(t.savedRef.requestId),
        createEmptyTab
      );
      if (closed.removedTabs.length > 0) {
        cancelInFlightHttpRequestIfAny(closed.removedTabs);
        applyTabsState(closed.tabs, closed.activeTabId);
      }
      setPendingDeleteFolder(null);
    } catch (err: unknown) {
      for (const tab of affectedTabs) {
        autoSaveControllerRef.current?.notifyChange(tab.id);
      }
      setWorkspaceError(extractErrorMessage(err, "Failed to delete folder."));
      setPendingDeleteFolder(null);
    } finally {
      setIsDeletingFolder(false);
    }
  }

  async function handleSelectRequest(collectionId: string, requestId: string) {
    const existing = findTabBySavedRef(
      tabsRef.current,
      collectionId,
      requestId
    );
    if (existing) {
      handleSelectTab(existing.id);
      return;
    }

    setWorkspaceError(null);
    try {
      const req = await WorkspaceService.GetRequest(collectionId, requestId);
      const nextTab = createSavedTab(collectionId, req);
      const opened = openSavedRequestTab(tabsRef.current, nextTab);
      applyTabsState(opened.tabs, opened.activeTabId);
    } catch (err: unknown) {
      setWorkspaceError(
        extractErrorMessage(err, "Failed to open saved request.")
      );
    }
  }

  function handleNewRequest() {
    const nextTab = createEmptyTab();
    const opened = openNewRequestTab(tabsRef.current, nextTab);
    applyTabsState(opened.tabs, opened.activeTabId);
  }

  async function handleCreateRequest(
    collectionId: string,
    folderId: string,
    name: string
  ): Promise<boolean> {
    setWorkspaceError(null);

    try {
      const created = await WorkspaceService.CreateRequestInFolder(
        collectionId,
        folderId,
        {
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
            type: "inherit",
            username: "",
            password: "",
            token: "",
          },
        }
      );
      const nextCollections = await refreshCollections();
      expandCollectionAndFolder(collectionId, folderId, nextCollections);
      const nextTab = createSavedTab(collectionId, created);
      const opened = openSavedRequestTab(tabsRef.current, nextTab);
      applyTabsState(opened.tabs, opened.activeTabId);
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

      const nextTabs = tabsRef.current.map((tab) =>
        tab.savedRef &&
        tab.savedRef.collectionId === collectionId &&
        tab.savedRef.requestId === requestId
          ? {
              ...tab,
              savedRef: { ...tab.savedRef, name: renamed.name },
            }
          : tab
      );
      applyTabsState(nextTabs);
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
      const nextCollections = await refreshCollections();
      const dupLocation = findRequestLocation(
        nextCollections,
        collectionId,
        duplicated.id
      );
      expandCollectionAndFolder(
        collectionId,
        dupLocation?.folderId ?? "",
        nextCollections
      );
      const nextTab = createSavedTab(collectionId, duplicated);
      const opened = openSavedRequestTab(tabsRef.current, nextTab);
      applyTabsState(opened.tabs, opened.activeTabId);
    } catch (err: unknown) {
      setWorkspaceError(
        extractErrorMessage(err, "Failed to duplicate request.")
      );
    }
  }

  async function handleMoveRequest(
    collectionId: string,
    requestId: string,
    targetFolderId: string
  ): Promise<boolean> {
    setWorkspaceError(null);
    try {
      await WorkspaceService.MoveRequest(
        collectionId,
        requestId,
        targetFolderId
      );
      const nextCollections = await refreshCollections();
      expandCollectionAndFolder(collectionId, targetFolderId, nextCollections);
      return true;
    } catch (err: unknown) {
      setWorkspaceError(extractErrorMessage(err, "Failed to move request."));
      return false;
    }
  }

  async function handleConfirmMoveModal(targetFolderId: string) {
    if (!pendingMoveRequest || isMovingRequest) {
      return;
    }

    const { collection, request } = pendingMoveRequest;
    setIsMovingRequest(true);
    setMoveModalError(null);
    try {
      await WorkspaceService.MoveRequest(
        collection.id,
        request.id,
        targetFolderId
      );
      const nextCollections = await refreshCollections();
      expandCollectionAndFolder(collection.id, targetFolderId, nextCollections);
      setPendingMoveRequest(null);
    } catch (err: unknown) {
      setMoveModalError(extractErrorMessage(err, "Failed to move request."));
    } finally {
      setIsMovingRequest(false);
    }
  }

  async function handleConfirmDeleteRequest() {
    if (!pendingDeleteRequest || isDeletingRequest) {
      return;
    }

    const { collection, request } = pendingDeleteRequest;
    const affectedTabs = tabsRef.current.filter(
      (t) =>
        t.savedRef?.collectionId === collection.id &&
        t.savedRef?.requestId === request.id
    );
    for (const tab of affectedTabs) {
      autoSaveControllerRef.current?.cancelTab(tab.id);
    }

    setIsDeletingRequest(true);
    setWorkspaceError(null);
    try {
      await WorkspaceService.DeleteRequest(collection.id, request.id);
      await refreshCollections();

      const closed = closeTabsMatching(
        tabsRef.current,
        activeTabIdRef.current,
        (t) =>
          t.savedRef?.collectionId === collection.id &&
          t.savedRef?.requestId === request.id,
        createEmptyTab
      );
      if (closed.removedTabs.length > 0) {
        cancelInFlightHttpRequestIfAny(closed.removedTabs);
        applyTabsState(closed.tabs, closed.activeTabId);
      }
      setPendingDeleteRequest(null);
    } catch (err: unknown) {
      for (const tab of affectedTabs) {
        autoSaveControllerRef.current?.notifyChange(tab.id);
      }
      setWorkspaceError(extractErrorMessage(err, "Failed to delete request."));
      setPendingDeleteRequest(null);
    } finally {
      setIsDeletingRequest(false);
    }
  }

  async function handleSave() {
    const current = tabsRef.current.find((t) => t.id === activeTabIdRef.current);
    if (!current) {
      return;
    }

    if (!current.savedRef) {
      if (current.isSaving) {
        return;
      }
      if (canSaveToWorkspace) {
        setSaveModalError(null);
        setSaveModalState({ mode: "save", tabId: current.id });
      }
      return;
    }

    await autoSaveControllerRef.current?.saveManual(current.id);
  }

  function handleOpenSaveAs() {
    const current = tabsRef.current.find((t) => t.id === activeTabIdRef.current);
    if (!current || !canSaveToWorkspace || current.isSaving) {
      return;
    }
    setSaveModalError(null);
    setSaveModalState({ mode: "save-as", tabId: current.id });
  }

  async function handleConfirmSaveModal(
    collectionId: string,
    folderId: string,
    name: string
  ) {
    if (isSubmittingSaveModal || !saveModalState) {
      return;
    }

    const sourceTab = tabsRef.current.find(
      (t) => t.id === saveModalState.tabId
    );
    if (!sourceTab) {
      setSaveModalState(null);
      return;
    }

    const isSaveAs = saveModalState.mode === "save-as";
    if (!isSaveAs) {
      autoSaveControllerRef.current?.cancelTab(sourceTab.id);
    }

    const snapshotBeingSaved = sourceTab.snapshot;
    const payload = toSaveRequestInput(name, sourceTab.draft);

    setIsSubmittingSaveModal(true);
    setSaveModalError(null);

    try {
      const created = await WorkspaceService.CreateRequestInFolder(
        collectionId,
        folderId,
        payload
      );
      const nextCollections = await refreshCollections();
      expandCollectionAndFolder(collectionId, folderId, nextCollections);

      if (isSaveAs && sourceTab.savedRef !== null) {
        const copyTab = createSavedTab(collectionId, created, "saved");
        const opened = openSavedRequestTab(tabsRef.current, copyTab);
        applyTabsState(opened.tabs, opened.activeTabId);
      } else {
        const nextRef: SavedRequestRef = {
          collectionId,
          requestId: created.id,
          name: created.name,
        };
        updateTabById(sourceTab.id, (tab) => ({
          ...tab,
          savedRef: nextRef,
          baselineSnapshot: snapshotBeingSaved,
          saveStatus: tab.snapshot === snapshotBeingSaved ? "saved" : "idle",
          saveError: null,
        }));
      }

      setSaveModalState(null);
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
      case "close-tab":
        performCloseTab(action.tabId);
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
    const targetTabId = activeTabIdRef.current;
    const targetTab = tabsRef.current.find((t) => t.id === targetTabId);
    if (!targetTab || targetTab.isLoading || targetTab.draft.url.trim() === "") {
      return;
    }

    const runId = activeHttpRunIdRef.current + 1;
    activeHttpRunIdRef.current = runId;

    // HTTPService cancels any previous global in-flight request when a new one starts.
    const nextTabs = tabsRef.current.map((tab) => {
      if (tab.id === targetTabId) {
        return {
          ...tab,
          isLoading: true,
          response: null,
          responseError: null,
        };
      }
      if (tab.isLoading) {
        return {
          ...tab,
          isLoading: false,
        };
      }
      return tab;
    });
    applyTabsState(nextTabs);

    try {
      const result = await HTTPService.SendRequest(
        toHTTPRequestPayload(targetTab.draft, targetTab.savedRef?.collectionId)
      );
      if (activeHttpRunIdRef.current === runId) {
        updateTabById(targetTabId, (tab) => ({
          ...tab,
          isLoading: false,
          response: result,
          responseError: null,
        }));
      }
    } catch (err: unknown) {
      if (activeHttpRunIdRef.current === runId) {
        const message = extractErrorMessage(
          err,
          "An unexpected error occurred while sending the request."
        );
        updateTabById(targetTabId, (tab) => ({
          ...tab,
          isLoading: false,
          responseError: message,
        }));
      }
    }
  }

  function handleCancel() {
    const current = tabsRef.current.find((t) => t.id === activeTabIdRef.current);
    if (!current || !current.isLoading) {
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
    await flushAllAutoSavesIfApplicable();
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
          "Choose a RequestMonkey JSON export (collection, environment, or bundle), a Postman Collection v2.1, or a Postman Environment JSON file to import.",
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
        const folderCount = pendingDeleteCollection.folderCount ?? 0;
        const count = pendingDeleteCollection.requestCount;
        const itemParts: string[] = [];
        if (folderCount > 0) {
          itemParts.push(
            `${folderCount} ${folderCount === 1 ? "folder" : "folders"}`
          );
        }
        if (count > 0) {
          itemParts.push(
            `${count} saved ${count === 1 ? "request" : "requests"}`
          );
        }
        const contentsPart =
          itemParts.length > 0 ? ` and its ${itemParts.join(" and ")}` : "";
        const affectedTabs = tabs.filter(
          (t) => t.savedRef?.collectionId === pendingDeleteCollection.id
        );
        const affectedDirtyCount = affectedTabs.filter(isTabDirty).length;
        const openPart =
          affectedTabs.length > 0
            ? affectedDirtyCount > 0
              ? ` ${affectedTabs.length} open ${
                  affectedTabs.length === 1 ? "tab belongs" : "tabs belong"
                } to this collection (${affectedDirtyCount} with unsaved changes) and will be closed.`
              : ` ${affectedTabs.length} open ${
                  affectedTabs.length === 1 ? "tab belongs" : "tabs belong"
                } to this collection and will be closed.`
            : "";
        return `Are you sure you want to delete "${pendingDeleteCollection.name}"${contentsPart}? This permanently removes its JSON file from your workspace folder.${openPart}`;
      })()
    : "";

  const deleteFolderDescription = pendingDeleteFolder
    ? (() => {
        const stats = collectFolderDescendantStats(pendingDeleteFolder.folder);
        const itemParts: string[] = [];
        if (stats.subfolderCount > 0) {
          itemParts.push(
            `${stats.subfolderCount} ${
              stats.subfolderCount === 1 ? "subfolder" : "subfolders"
            }`
          );
        }
        if (stats.requestCount > 0) {
          itemParts.push(
            `${stats.requestCount} saved ${
              stats.requestCount === 1 ? "request" : "requests"
            }`
          );
        }
        const contentsPart =
          itemParts.length > 0 ? ` and its ${itemParts.join(" and ")}` : "";

        const affectedTabs = tabs.filter(
          (t) =>
            t.savedRef?.collectionId === pendingDeleteFolder.collection.id &&
            stats.requestIds.has(t.savedRef.requestId)
        );
        const affectedDirtyCount = affectedTabs.filter(isTabDirty).length;
        const openPart =
          affectedTabs.length > 0
            ? affectedDirtyCount > 0
              ? ` ${affectedTabs.length} open ${
                  affectedTabs.length === 1 ? "tab belongs" : "tabs belong"
                } to this folder (${affectedDirtyCount} with unsaved changes) and will be closed.`
              : ` ${affectedTabs.length} open ${
                  affectedTabs.length === 1 ? "tab belongs" : "tabs belong"
                } to this folder and will be closed.`
            : "";
        return `Are you sure you want to delete folder "${pendingDeleteFolder.folder.name}" from "${pendingDeleteFolder.collection.name}"${contentsPart}?${openPart}`;
      })()
    : "";

  const deleteRequestDescription = pendingDeleteRequest
    ? (() => {
        const openTab = findTabBySavedRef(
          tabs,
          pendingDeleteRequest.collection.id,
          pendingDeleteRequest.request.id
        );
        const openPart = openTab
          ? isTabDirty(openTab)
            ? " This request is currently open in a tab with unsaved changes and will be closed."
            : " This request is currently open in a tab and will be closed."
          : "";
        return `Are you sure you want to delete "${pendingDeleteRequest.request.name}" from "${pendingDeleteRequest.collection.name}"?${openPart}`;
      })()
    : "";

  const discardDescription = pendingDiscardAction
    ? pendingDiscardAction.type === "close-tab"
      ? `You have unsaved changes in "${pendingDiscardAction.tabTitle}". Discard them and close this tab?`
      : pendingDiscardAction.dirtyTabTitles.length === 1
        ? `You have unsaved changes in "${pendingDiscardAction.dirtyTabTitles[0]}". Discard them and switch workspace?`
        : `You have unsaved changes in ${pendingDiscardAction.dirtyTabTitles.length} open tabs (${pendingDiscardAction.dirtyTabTitles.join(", ")}). Discard them and switch workspace?`
    : "";

  const saveModalSourceTab = saveModalState
    ? tabs.find((t) => t.id === saveModalState.tabId) ?? null
    : null;

  const saveModalInitialFolderId = saveModalSourceTab?.savedRef
    ? findRequestLocation(
        collections,
        saveModalSourceTab.savedRef.collectionId,
        saveModalSourceTab.savedRef.requestId
      )?.folderId ?? ""
    : "";

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-canvas text-ink">
      {/* Top Bar */}
      <header className="flex h-11 shrink-0 items-center justify-end border-b border-line bg-surface px-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!workspaceReady || isImporting}
              onClick={() => void handleImportFromFile()}
              title={
                !workspaceReady
                  ? "Select a workspace folder to import"
                  : "Import a RequestMonkey JSON export, Postman Collection v2.1, or Postman Environment JSON file"
              }
              className="cursor-pointer rounded border border-line-strong bg-elevated/70 px-2.5 py-1 text-xs text-ink-secondary transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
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
              className="cursor-pointer rounded border border-line-strong bg-elevated/70 px-2.5 py-1 text-xs text-ink-secondary transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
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
                ? "Auto-save is on (saves all dirty saved tabs after 5s of inactivity)"
                : "Auto-save is off (use Ctrl+S or Save button to save)"
            }
            className="inline-flex cursor-pointer items-center gap-2 rounded border border-line-strong bg-elevated/70 px-2.5 py-1 text-xs text-ink-secondary transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span>Auto-save</span>
            <span
              aria-hidden="true"
              className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                autoSaveEnabled ? "bg-blue-600" : "bg-line-strong"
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
              className="flex items-center gap-1.5 text-xs text-ink-muted"
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  activeEnvironmentId
                    ? "bg-emerald-500 dark:bg-emerald-400"
                    : "bg-line-strong"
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
              className="max-w-44 cursor-pointer rounded border border-line-strong bg-input px-2.5 py-1 text-xs text-ink transition-colors hover:border-blue-500/60 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value="" className="bg-surface text-ink-secondary">
                Environment: None
              </option>
              {environments.map((env) => (
                <option
                  key={env.id}
                  value={env.id}
                  className="bg-surface text-ink"
                >
                  {env.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!workspaceReady}
              onClick={openManageEnvironments}
              title={
                workspaceReady
                  ? "Manage environments and collection authentication"
                  : "Select a workspace folder to manage workspace settings"
              }
              className="cursor-pointer rounded border border-line-strong bg-elevated/70 px-2.5 py-1 text-xs text-ink-secondary transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
            >
              Manage
            </button>
          </div>
          <button
            type="button"
            disabled={isUpdatingTheme}
            onClick={() => void handleToggleTheme()}
            aria-label={
              theme === "dark" ? "Switch to light theme" : "Switch to dark theme"
            }
            title={
              theme === "dark" ? "Switch to light theme" : "Switch to dark theme"
            }
            className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-line-strong bg-elevated/70 px-2.5 py-1 text-xs text-ink-secondary transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
          >
            {theme === "dark" ? (
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                aria-hidden="true"
              >
                <path
                  d="M12.9 9.7A5.25 5.25 0 0 1 6.3 3.1a5.5 5.5 0 1 0 6.6 6.6Z"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                aria-hidden="true"
              >
                <circle cx="8" cy="8" r="2.75" />
                <path
                  d="M8 2v1.25M8 12.75V14M2 8h1.25M12.75 8H14M3.76 3.76l.88.88M11.36 11.36l.88.88M12.24 3.76l-.88.88M4.64 11.36l-.88.88"
                  strokeLinecap="round"
                />
              </svg>
            )}
            <span>{theme === "dark" ? "Dark" : "Light"}</span>
          </button>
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
          expandedFolderIds={expandedFolderIds}
          onToggleCollectionExpand={handleToggleCollectionExpand}
          onToggleFolderExpand={handleToggleFolderExpand}
          activeCollectionId={activeSavedRef?.collectionId ?? null}
          activeRequestId={activeSavedRef?.requestId ?? null}
          dirtyRequestKeys={dirtyRequestKeys}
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
          onCreateFolder={handleCreateFolder}
          onRenameFolder={handleRenameFolder}
          onRequestDeleteFolder={(collection, folder) =>
            setPendingDeleteFolder({ collection, folder })
          }
          onSelectRequest={(collectionId, requestId) =>
            void handleSelectRequest(collectionId, requestId)
          }
          onCreateRequest={handleCreateRequest}
          onRenameRequest={handleRenameRequest}
          onDuplicateRequest={handleDuplicateRequest}
          onMoveRequest={handleMoveRequest}
          onRequestMoveRequest={(collection, request, currentFolderId) => {
            setMoveModalError(null);
            setPendingMoveRequest({ collection, request, currentFolderId });
          }}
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
          <RequestTabBar
            tabs={tabBarItems}
            activeTabId={activeTab.id}
            onSelectTab={handleSelectTab}
            onCloseTab={(tabId) => void handleRequestCloseTab(tabId)}
            onNewTab={handleNewRequest}
          />
          <RequestPanel
            editorSessionId={activeTab.id}
            draft={activeTab.draft}
            onChange={updateActiveDraft}
            activeSubTab={activeTab.activeSubTab}
            onChangeActiveSubTab={updateActiveSubTab}
            activeCollectionName={activeCollectionName}
            activeCollectionAuth={activeCollection?.auth ?? null}
            activeFolderNames={activeFolderNames}
            activeRequestName={activeSavedRef?.name ?? null}
            isSavedRequest={activeSavedRef !== null}
            isDirty={isDirty}
            isSaving={activeTab.isSaving}
            saveStatus={activeTab.saveStatus}
            saveError={activeTab.saveError}
            onDismissSaveError={() => {
              const tabId = activeTab.id;
              updateTabById(tabId, (tab) => ({
                ...tab,
                saveError: null,
                saveStatus: tab.saveStatus === "error" ? "idle" : tab.saveStatus,
              }));
            }}
            workspaceReady={workspaceReady}
            canSaveToWorkspace={canSaveToWorkspace}
            onSave={() => void handleSave()}
            onSaveAs={handleOpenSaveAs}
            onNewRequest={handleNewRequest}
            activeEnvironmentName={activeEnvironment?.name ?? null}
            variableContext={variableContext}
            unresolvedVariables={unresolvedVariables}
            canManageEnvironments={workspaceReady}
            onOpenEnvironments={openManageEnvironments}
            onOpenCollectionAuth={() =>
              openManageCollectionAuth(activeSavedRef?.collectionId ?? null)
            }
            isLoading={activeTab.isLoading}
            onSend={() => void handleSend()}
            onCancel={handleCancel}
            theme={theme}
          />
          <ResponsePanel
            isLoading={activeTab.isLoading}
            response={activeTab.response}
            error={activeTab.responseError}
            theme={theme}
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
        open={saveModalState !== null}
        mode={saveModalState?.mode === "save-as" ? "save-as" : "save"}
        collections={collections}
        initialName={
          saveModalState?.mode === "save-as" && saveModalSourceTab?.savedRef
            ? `${saveModalSourceTab.savedRef.name} (copy)`
            : ""
        }
        initialCollectionId={
          saveModalSourceTab?.savedRef?.collectionId ?? collections[0]?.id ?? ""
        }
        initialFolderId={saveModalInitialFolderId}
        busy={isSubmittingSaveModal}
        error={saveModalError}
        onSave={(collectionId, folderId, name) =>
          void handleConfirmSaveModal(collectionId, folderId, name)
        }
        onCancel={() => {
          setSaveModalState(null);
          setSaveModalError(null);
        }}
      />

      <MoveRequestModal
        open={pendingMoveRequest !== null}
        collection={
          pendingMoveRequest
            ? collections.find(
                (c) => c.id === pendingMoveRequest.collection.id
              ) ?? pendingMoveRequest.collection
            : null
        }
        request={pendingMoveRequest?.request ?? null}
        currentFolderId={pendingMoveRequest?.currentFolderId ?? ""}
        busy={isMovingRequest}
        error={moveModalError}
        onMove={(targetFolderId) => void handleConfirmMoveModal(targetFolderId)}
        onCancel={() => {
          setPendingMoveRequest(null);
          setMoveModalError(null);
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
        open={pendingDeleteFolder !== null}
        title="Delete folder"
        description={deleteFolderDescription}
        confirmLabel={isDeletingFolder ? "Deleting..." : "Delete"}
        destructive
        busy={isDeletingFolder}
        onConfirm={() => void handleConfirmDeleteFolder()}
        onCancel={() => setPendingDeleteFolder(null)}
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
        open={managerModalState.open}
        initialSection={managerModalState.section}
        initialCollectionId={managerModalState.collectionId}
        workspaceReady={workspaceReady}
        environments={environments}
        activeEnvironmentId={activeEnvironmentId}
        collections={collections}
        variableContext={variableContext}
        onCreateEnvironment={handleCreateEnvironment}
        onRenameEnvironment={handleRenameEnvironment}
        onUpdateEnvironment={handleUpdateEnvironment}
        onDeleteEnvironment={handleDeleteEnvironment}
        onSelectActiveEnvironment={handleSelectActiveEnvironment}
        onUpdateCollectionAuth={handleUpdateCollectionAuth}
        onRequestExportEnvironment={(environmentId) => {
          closeManagerModal();
          void handleOpenExportModal({
            mode: "environment",
            environmentId,
          });
        }}
        onClose={closeManagerModal}
      />

      <ExportModal
        open={exportModalOpen}
        workspaceReady={workspaceReady}
        collections={collections}
        environments={environments}
        activeEnvironmentId={activeEnvironmentId}
        initialTarget={exportInitialTarget}
        unsavedCollectionIds={dirtyCollectionIds}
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
