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
