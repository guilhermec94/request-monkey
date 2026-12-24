export interface RequestTreeNode {
  id: string;
  name: string;
}

export interface FolderTreeNode {
  id: string;
  name: string;
  folders?: ReadonlyArray<FolderTreeNode> | null;
  requests?: ReadonlyArray<RequestTreeNode> | null;
}

export interface CollectionTreeNode {
  id: string;
  name: string;
  folders?: ReadonlyArray<FolderTreeNode> | null;
  requests?: ReadonlyArray<RequestTreeNode> | null;
}

export interface RequestLocation {
  collectionId: string;
  collectionName: string;
  folderIds: string[];
  folderNames: string[];
  folderId: string | null;
}

export interface FolderDescendantStats {
  subfolderCount: number;
  requestCount: number;
  folderIds: Set<string>;
  requestIds: Set<string>;
}

export interface FlattenedFolderOption {
  id: string;
  name: string;
  depth: number;
  pathLabel: string;
}

export const REQUEST_DRAG_MIME_TYPE = "application/x-request-monkey-request";

export interface DraggedRequestPayload {
  collectionId: string;
  requestId: string;
  sourceFolderId: string;
}

export interface DropTargetContainer {
  collectionId: string;
  folderId: string;
}

export type RequestDropReason =
  | "ok"
  | "same-container"
  | "cross-collection"
  | "none";

export interface RequestDropEvaluation {
  allowed: boolean;
  reason: RequestDropReason;
}

export interface MoveDestinationOption {
  id: string;
  name: string;
  depth: number;
  pathLabel: string;
  isCurrent: boolean;
}

function findRequestInFolders(
  folders: ReadonlyArray<FolderTreeNode>,
  requestId: string,
  ancestorIds: string[],
  ancestorNames: string[]
): { folderIds: string[]; folderNames: string[] } | null {
  for (const folder of folders) {
    const nextIds = [...ancestorIds, folder.id];
    const nextNames = [...ancestorNames, folder.name];
    if ((folder.requests ?? []).some((req) => req.id === requestId)) {
      return { folderIds: nextIds, folderNames: nextNames };
    }
    const nested = findRequestInFolders(
      folder.folders ?? [],
      requestId,
      nextIds,
      nextNames
    );
    if (nested) {
      return nested;
    }
  }
  return null;
}

/**
 * Locates a saved request anywhere inside a collection tree (root or nested folder)
 * and returns its collection name and ordered ancestor folder path.
 */
export function findRequestLocation(
  collections: ReadonlyArray<CollectionTreeNode>,
  collectionId: string,
  requestId: string
): RequestLocation | null {
  const collection = collections.find((c) => c.id === collectionId);
  if (!collection) {
    return null;
  }

  if ((collection.requests ?? []).some((req) => req.id === requestId)) {
    return {
      collectionId: collection.id,
      collectionName: collection.name,
      folderIds: [],
      folderNames: [],
      folderId: null,
    };
  }

  const nested = findRequestInFolders(
    collection.folders ?? [],
    requestId,
    [],
    []
  );
  if (!nested) {
    return null;
  }

  return {
    collectionId: collection.id,
    collectionName: collection.name,
    folderIds: nested.folderIds,
    folderNames: nested.folderNames,
    folderId: nested.folderIds[nested.folderIds.length - 1] ?? null,
  };
}

/**
 * Collects descendant subfolder/request counts and all contained IDs for a folder
 * (folderIds includes the folder itself so callers can prune expanded state cleanly).
 */
export function collectFolderDescendantStats(
  folder: FolderTreeNode
): FolderDescendantStats {
  const folderIds = new Set<string>([folder.id]);
  const requestIds = new Set<string>();
  let subfolderCount = 0;
  let requestCount = 0;

  function visit(node: FolderTreeNode, isRoot: boolean) {
    if (!isRoot) {
      subfolderCount += 1;
      folderIds.add(node.id);
    }
    for (const req of node.requests ?? []) {
      requestIds.add(req.id);
      requestCount += 1;
    }
    for (const child of node.folders ?? []) {
      visit(child, false);
    }
  }

  visit(folder, true);

  return {
    subfolderCount,
    requestCount,
    folderIds,
    requestIds,
  };
}

/**
 * Returns every folder ID contained anywhere inside a collection.
 */
export function collectCollectionFolderIds(
  collection: CollectionTreeNode
): string[] {
  const ids: string[] = [];

  function visit(folders: ReadonlyArray<FolderTreeNode>) {
    for (const folder of folders) {
      ids.push(folder.id);
      visit(folder.folders ?? []);
    }
  }

  visit(collection.folders ?? []);
  return ids;
}

/**
 * Finds the ordered chain of folder IDs from collection root down to targetFolderId (inclusive).
 * Returns an empty array if the folder does not exist in the collection.
 */
export function findFolderAncestorIds(
  collection: CollectionTreeNode,
  targetFolderId: string
): string[] {
  function visit(
    folders: ReadonlyArray<FolderTreeNode>,
    path: string[]
  ): string[] | null {
    for (const folder of folders) {
      const nextPath = [...path, folder.id];
      if (folder.id === targetFolderId) {
        return nextPath;
      }
      const nested = visit(folder.folders ?? [], nextPath);
      if (nested) {
        return nested;
      }
    }
    return null;
  }

  return visit(collection.folders ?? [], []) ?? [];
}

/**
 * Flattens all folders inside a collection in depth-first display order
 * for folder pickers such as SaveRequestModal.
 */
export function flattenCollectionFolders(
  collection: CollectionTreeNode | null | undefined
): FlattenedFolderOption[] {
  if (!collection) {
    return [];
  }

  const options: FlattenedFolderOption[] = [];

  function visit(
    folders: ReadonlyArray<FolderTreeNode>,
    depth: number,
    parentPath: string[]
  ) {
    for (const folder of folders) {
      const nextPath = [...parentPath, folder.name];
      options.push({
        id: folder.id,
        name: folder.name,
        depth,
        pathLabel: nextPath.join(" / "),
      });
      visit(folder.folders ?? [], depth + 1, nextPath);
    }
  }

  visit(collection.folders ?? [], 0, []);
  return options;
}

/**
 * Evaluates whether a dragged request can be dropped onto a target collection root
 * (folderId === "") or folder within the sidebar.
 */
export function evaluateRequestDrop(
  dragged: DraggedRequestPayload | null | undefined,
  target: DropTargetContainer
): RequestDropEvaluation {
  if (!dragged || !dragged.collectionId || !dragged.requestId) {
    return { allowed: false, reason: "none" };
  }
  if (dragged.collectionId !== target.collectionId) {
    return { allowed: false, reason: "cross-collection" };
  }
  const sourceFolderId = dragged.sourceFolderId || "";
  const targetFolderId = target.folderId || "";
  if (sourceFolderId === targetFolderId) {
    return { allowed: false, reason: "same-container" };
  }
  return { allowed: true, reason: "ok" };
}

/**
 * Serializes a dragged request reference for HTML5 DataTransfer interoperability.
 */
export function serializeDraggedRequest(
  payload: DraggedRequestPayload
): string {
  return JSON.stringify({
    collectionId: payload.collectionId,
    requestId: payload.requestId,
    sourceFolderId: payload.sourceFolderId || "",
  });
}

/**
 * Parses a serialized dragged request payload from HTML5 DataTransfer.
 */
export function parseDraggedRequest(
  raw: string | null | undefined
): DraggedRequestPayload | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    if (
      typeof record.collectionId !== "string" ||
      record.collectionId.trim() === "" ||
      typeof record.requestId !== "string" ||
      record.requestId.trim() === ""
    ) {
      return null;
    }
    const sourceFolderId =
      typeof record.sourceFolderId === "string" ? record.sourceFolderId : "";
    return {
      collectionId: record.collectionId,
      requestId: record.requestId,
      sourceFolderId,
    };
  } catch {
    return null;
  }
}

/**
 * Builds the ordered destination list (Collection root + nested folders)
 * for moving a request within the same collection, marking its current parent container.
 */
export function buildMoveDestinationOptions(
  collection: CollectionTreeNode | null | undefined,
  currentFolderId: string
): MoveDestinationOption[] {
  if (!collection) {
    return [];
  }

  const normalizedCurrent = currentFolderId || "";
  const options: MoveDestinationOption[] = [
    {
      id: "",
      name: "Collection root",
      depth: 0,
      pathLabel: "Collection root",
      isCurrent: normalizedCurrent === "",
    },
  ];

  for (const folder of flattenCollectionFolders(collection)) {
    options.push({
      id: folder.id,
      name: folder.name,
      depth: folder.depth + 1,
      pathLabel: folder.pathLabel,
      isCurrent: folder.id === normalizedCurrent,
    });
  }

  return options;
}
