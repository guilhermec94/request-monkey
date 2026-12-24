export type RequestSubTab = "params" | "headers" | "body" | "auth";
export type TabSaveStatus = "idle" | "saved" | "error";

export interface SavedRequestRef {
  collectionId: string;
  requestId: string;
  name: string;
}

export interface RequestTabItem<TDraft, TResponse> {
  id: string;
  draft: TDraft;
  snapshot: string;
  baselineSnapshot: string;
  savedRef: SavedRequestRef | null;
  activeSubTab: RequestSubTab;
  isSaving: boolean;
  saveStatus: TabSaveStatus;
  saveError: string | null;
  isLoading: boolean;
  response: TResponse | null;
  responseError: string | null;
}

export interface CreateRequestTabInput<TDraft> {
  id: string;
  draft: TDraft;
  snapshot: string;
  savedRef?: SavedRequestRef | null;
  activeSubTab?: RequestSubTab;
}

export function makeSavedRequestKey(
  collectionId: string,
  requestId: string
): string {
  return `${collectionId}:${requestId}`;
}

export function isTabDirty<TDraft, TResponse>(
  tab: Pick<RequestTabItem<TDraft, TResponse>, "snapshot" | "baselineSnapshot">
): boolean {
  return tab.snapshot !== tab.baselineSnapshot;
}

export function formatTabTitle(
  savedRef: SavedRequestRef | null,
  collectionName: string | null,
  folderNames?: ReadonlyArray<string> | null
): string {
  if (!savedRef) {
    return "Unsaved Request";
  }
  const trimmedCollection = collectionName?.trim() ?? "";
  const trimmedRequest = savedRef.name.trim() || "Untitled Request";
  const cleanFolders = (folderNames ?? [])
    .map((name) => name.trim())
    .filter((name) => name !== "");

  const segments: string[] = [];
  if (trimmedCollection !== "") {
    segments.push(trimmedCollection);
  }
  if (cleanFolders.length === 1) {
    segments.push(cleanFolders[0]);
  } else if (cleanFolders.length > 1) {
    segments.push("…", cleanFolders[cleanFolders.length - 1]);
  }
  segments.push(trimmedRequest);

  return segments.join(" / ");
}

export function formatFullRequestPath(
  savedRef: SavedRequestRef | null,
  collectionName: string | null,
  folderNames?: ReadonlyArray<string> | null
): string {
  if (!savedRef) {
    return "Unsaved Request";
  }
  const trimmedCollection = collectionName?.trim() ?? "";
  const trimmedRequest = savedRef.name.trim() || "Untitled Request";
  const cleanFolders = (folderNames ?? [])
    .map((name) => name.trim())
    .filter((name) => name !== "");

  const segments: string[] = [];
  if (trimmedCollection !== "") {
    segments.push(trimmedCollection);
  }
  segments.push(...cleanFolders, trimmedRequest);
  return segments.join(" / ");
}

export function createRequestTab<TDraft, TResponse>({
  id,
  draft,
  snapshot,
  savedRef = null,
  activeSubTab = "params",
}: CreateRequestTabInput<TDraft>): RequestTabItem<TDraft, TResponse> {
  return {
    id,
    draft,
    snapshot,
    baselineSnapshot: snapshot,
    savedRef,
    activeSubTab,
    isSaving: false,
    saveStatus: "idle",
    saveError: null,
    isLoading: false,
    response: null,
    responseError: null,
  };
}

export function findTabBySavedRef<TDraft, TResponse>(
  tabs: ReadonlyArray<RequestTabItem<TDraft, TResponse>>,
  collectionId: string,
  requestId: string
): RequestTabItem<TDraft, TResponse> | undefined {
  return tabs.find(
    (tab) =>
      tab.savedRef !== null &&
      tab.savedRef.collectionId === collectionId &&
      tab.savedRef.requestId === requestId
  );
}

/**
 * Opens a saved request in a new tab, or activates the existing tab if the
 * same (collectionId, requestId) is already open.
 */
export function openSavedRequestTab<TDraft, TResponse>(
  tabs: ReadonlyArray<RequestTabItem<TDraft, TResponse>>,
  nextTab: RequestTabItem<TDraft, TResponse>
): {
  tabs: RequestTabItem<TDraft, TResponse>[];
  activeTabId: string;
  created: boolean;
} {
  if (nextTab.savedRef) {
    const existing = findTabBySavedRef(
      tabs,
      nextTab.savedRef.collectionId,
      nextTab.savedRef.requestId
    );
    if (existing) {
      return {
        tabs: [...tabs],
        activeTabId: existing.id,
        created: false,
      };
    }
  }

  return {
    tabs: [...tabs, nextTab],
    activeTabId: nextTab.id,
    created: true,
  };
}

/**
 * Appends a new request tab and makes it active.
 */
export function openNewRequestTab<TDraft, TResponse>(
  tabs: ReadonlyArray<RequestTabItem<TDraft, TResponse>>,
  nextTab: RequestTabItem<TDraft, TResponse>
): {
  tabs: RequestTabItem<TDraft, TResponse>[];
  activeTabId: string;
} {
  return {
    tabs: [...tabs, nextTab],
    activeTabId: nextTab.id,
  };
}

/**
 * Closes a single tab by ID. If it was active, selects an adjacent tab.
 * If closing the last tab, creates and activates a fresh fallback tab.
 */
export function closeRequestTab<TDraft, TResponse>(
  tabs: ReadonlyArray<RequestTabItem<TDraft, TResponse>>,
  activeTabId: string,
  tabIdToClose: string,
  createFallbackTab: () => RequestTabItem<TDraft, TResponse>
): {
  tabs: RequestTabItem<TDraft, TResponse>[];
  activeTabId: string;
} {
  const closedIndex = tabs.findIndex((tab) => tab.id === tabIdToClose);
  if (closedIndex === -1) {
    return { tabs: [...tabs], activeTabId };
  }

  const remaining = tabs.filter((tab) => tab.id !== tabIdToClose);
  if (remaining.length === 0) {
    const fallback = createFallbackTab();
    return { tabs: [fallback], activeTabId: fallback.id };
  }

  if (activeTabId !== tabIdToClose) {
    return { tabs: remaining, activeTabId };
  }

  const nextIndex = Math.min(closedIndex, remaining.length - 1);
  return {
    tabs: remaining,
    activeTabId: remaining[nextIndex].id,
  };
}

/**
 * Closes all tabs matching a predicate (e.g. when a collection or saved request
 * is deleted). Ensures at least one tab remains open.
 */
export function closeTabsMatching<TDraft, TResponse>(
  tabs: ReadonlyArray<RequestTabItem<TDraft, TResponse>>,
  activeTabId: string,
  predicate: (tab: RequestTabItem<TDraft, TResponse>) => boolean,
  createFallbackTab: () => RequestTabItem<TDraft, TResponse>
): {
  tabs: RequestTabItem<TDraft, TResponse>[];
  activeTabId: string;
  removedTabs: RequestTabItem<TDraft, TResponse>[];
} {
  const activeIndex = tabs.findIndex((tab) => tab.id === activeTabId);
  const remaining: RequestTabItem<TDraft, TResponse>[] = [];
  const removedTabs: RequestTabItem<TDraft, TResponse>[] = [];

  for (const tab of tabs) {
    if (predicate(tab)) {
      removedTabs.push(tab);
    } else {
      remaining.push(tab);
    }
  }

  if (removedTabs.length === 0) {
    return { tabs: [...tabs], activeTabId, removedTabs: [] };
  }

  if (remaining.length === 0) {
    const fallback = createFallbackTab();
    return {
      tabs: [fallback],
      activeTabId: fallback.id,
      removedTabs,
    };
  }

  const activeSurvived = remaining.some((tab) => tab.id === activeTabId);
  if (activeSurvived) {
    return { tabs: remaining, activeTabId, removedTabs };
  }

  const nextIndex = Math.min(
    Math.max(activeIndex, 0),
    remaining.length - 1
  );
  return {
    tabs: remaining,
    activeTabId: remaining[nextIndex].id,
    removedTabs,
  };
}

export function getDirtyTabs<TDraft, TResponse>(
  tabs: ReadonlyArray<RequestTabItem<TDraft, TResponse>>
): RequestTabItem<TDraft, TResponse>[] {
  return tabs.filter(isTabDirty);
}

export function getDirtySavedTabs<TDraft, TResponse>(
  tabs: ReadonlyArray<RequestTabItem<TDraft, TResponse>>
): RequestTabItem<TDraft, TResponse>[] {
  return tabs.filter((tab) => tab.savedRef !== null && isTabDirty(tab));
}

export function getDirtyRequestKeys<TDraft, TResponse>(
  tabs: ReadonlyArray<RequestTabItem<TDraft, TResponse>>
): Set<string> {
  const keys = new Set<string>();
  for (const tab of tabs) {
    if (tab.savedRef !== null && isTabDirty(tab)) {
      keys.add(
        makeSavedRequestKey(tab.savedRef.collectionId, tab.savedRef.requestId)
      );
    }
  }
  return keys;
}

export function getDirtyCollectionIds<TDraft, TResponse>(
  tabs: ReadonlyArray<RequestTabItem<TDraft, TResponse>>
): Set<string> {
  const ids = new Set<string>();
  for (const tab of tabs) {
    if (tab.savedRef !== null && isTabDirty(tab)) {
      ids.add(tab.savedRef.collectionId);
    }
  }
  return ids;
}
