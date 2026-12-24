import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMoveDestinationOptions,
  collectCollectionFolderIds,
  collectFolderDescendantStats,
  evaluateRequestDrop,
  findFolderAncestorIds,
  findRequestLocation,
  flattenCollectionFolders,
  parseDraggedRequest,
  serializeDraggedRequest,
} from "./collectionTree.ts";

const sampleCollections = [
  {
    id: "col-1",
    name: "Platform API",
    requests: [{ id: "req-root", name: "Health" }],
    folders: [
      {
        id: "fld-users",
        name: "Users",
        requests: [{ id: "req-list", name: "List Users" }],
        folders: [
          {
            id: "fld-admin",
            name: "Admin",
            requests: [
              { id: "req-promote", name: "Promote User" },
              { id: "req-ban", name: "Ban User" },
            ],
            folders: [
              {
                id: "fld-audit",
                name: "Audit",
                requests: [],
                folders: [],
              },
            ],
          },
        ],
      },
      {
        id: "fld-empty",
        name: "Empty",
        requests: [],
        folders: [],
      },
    ],
  },
];

describe("collectionTree utilities", () => {
  it("finds root and deeply nested request locations with ancestor folder paths", () => {
    assert.deepEqual(
      findRequestLocation(sampleCollections, "col-1", "req-root"),
      {
        collectionId: "col-1",
        collectionName: "Platform API",
        folderIds: [],
        folderNames: [],
        folderId: null,
      }
    );

    assert.deepEqual(
      findRequestLocation(sampleCollections, "col-1", "req-promote"),
      {
        collectionId: "col-1",
        collectionName: "Platform API",
        folderIds: ["fld-users", "fld-admin"],
        folderNames: ["Users", "Admin"],
        folderId: "fld-admin",
      }
    );

    assert.equal(
      findRequestLocation(sampleCollections, "col-1", "missing"),
      null
    );
    assert.equal(
      findRequestLocation(sampleCollections, "missing-col", "req-root"),
      null
    );
  });

  it("collects descendant subfolder/request counts and IDs for folder cascade deletion", () => {
    const usersFolder = sampleCollections[0].folders[0];
    const stats = collectFolderDescendantStats(usersFolder);

    assert.equal(stats.subfolderCount, 2);
    assert.equal(stats.requestCount, 3);
    assert.deepEqual(
      [...stats.folderIds].sort(),
      ["fld-admin", "fld-audit", "fld-users"]
    );
    assert.deepEqual(
      [...stats.requestIds].sort(),
      ["req-ban", "req-list", "req-promote"]
    );

    const emptyStats = collectFolderDescendantStats(
      sampleCollections[0].folders[1]
    );
    assert.equal(emptyStats.subfolderCount, 0);
    assert.equal(emptyStats.requestCount, 0);
    assert.deepEqual([...emptyStats.folderIds], ["fld-empty"]);
    assert.deepEqual([...emptyStats.requestIds], []);
  });

  it("collects all folder IDs in a collection and resolves ancestor chains", () => {
    assert.deepEqual(collectCollectionFolderIds(sampleCollections[0]), [
      "fld-users",
      "fld-admin",
      "fld-audit",
      "fld-empty",
    ]);

    assert.deepEqual(
      findFolderAncestorIds(sampleCollections[0], "fld-audit"),
      ["fld-users", "fld-admin", "fld-audit"]
    );
    assert.deepEqual(
      findFolderAncestorIds(sampleCollections[0], "fld-empty"),
      ["fld-empty"]
    );
    assert.deepEqual(
      findFolderAncestorIds(sampleCollections[0], "missing"),
      []
    );
  });

  it("flattens collection folders in depth-first order with readable path labels", () => {
    assert.deepEqual(flattenCollectionFolders(sampleCollections[0]), [
      { id: "fld-users", name: "Users", depth: 0, pathLabel: "Users" },
      {
        id: "fld-admin",
        name: "Admin",
        depth: 1,
        pathLabel: "Users / Admin",
      },
      {
        id: "fld-audit",
        name: "Audit",
        depth: 2,
        pathLabel: "Users / Admin / Audit",
      },
      { id: "fld-empty", name: "Empty", depth: 0, pathLabel: "Empty" },
    ]);

    assert.deepEqual(flattenCollectionFolders(null), []);
  });

  it("evaluates drag-and-drop targets for same-collection, same-container, and cross-collection cases", () => {
    const rootDrag = {
      collectionId: "col-1",
      requestId: "req-root",
      sourceFolderId: "",
    };
    const folderDrag = {
      collectionId: "col-1",
      requestId: "req-list",
      sourceFolderId: "fld-users",
    };

    assert.deepEqual(
      evaluateRequestDrop(rootDrag, {
        collectionId: "col-1",
        folderId: "fld-users",
      }),
      { allowed: true, reason: "ok" }
    );
    assert.deepEqual(
      evaluateRequestDrop(folderDrag, {
        collectionId: "col-1",
        folderId: "fld-admin",
      }),
      { allowed: true, reason: "ok" }
    );
    assert.deepEqual(
      evaluateRequestDrop(folderDrag, {
        collectionId: "col-1",
        folderId: "",
      }),
      { allowed: true, reason: "ok" }
    );

    assert.deepEqual(
      evaluateRequestDrop(rootDrag, {
        collectionId: "col-1",
        folderId: "",
      }),
      { allowed: false, reason: "same-container" }
    );
    assert.deepEqual(
      evaluateRequestDrop(folderDrag, {
        collectionId: "col-1",
        folderId: "fld-users",
      }),
      { allowed: false, reason: "same-container" }
    );

    assert.deepEqual(
      evaluateRequestDrop(folderDrag, {
        collectionId: "col-2",
        folderId: "",
      }),
      { allowed: false, reason: "cross-collection" }
    );
    assert.deepEqual(
      evaluateRequestDrop(folderDrag, {
        collectionId: "col-2",
        folderId: "fld-other",
      }),
      { allowed: false, reason: "cross-collection" }
    );

    assert.deepEqual(
      evaluateRequestDrop(null, { collectionId: "col-1", folderId: "" }),
      { allowed: false, reason: "none" }
    );
  });

  it("serializes and parses dragged request payloads safely", () => {
    const payload = {
      collectionId: "col-1",
      requestId: "req-list",
      sourceFolderId: "fld-users",
    };
    assert.deepEqual(
      parseDraggedRequest(serializeDraggedRequest(payload)),
      payload
    );

    const rootPayload = {
      collectionId: "col-1",
      requestId: "req-root",
      sourceFolderId: "",
    };
    assert.deepEqual(
      parseDraggedRequest(serializeDraggedRequest(rootPayload)),
      rootPayload
    );

    assert.equal(parseDraggedRequest(""), null);
    assert.equal(parseDraggedRequest("not-json"), null);
    assert.equal(
      parseDraggedRequest(JSON.stringify({ collectionId: "col-1" })),
      null
    );
    assert.equal(
      parseDraggedRequest(
        JSON.stringify({ collectionId: "", requestId: "req-1" })
      ),
      null
    );
  });

  it("builds move destination options with Collection root and current location marked", () => {
    assert.deepEqual(buildMoveDestinationOptions(sampleCollections[0], ""), [
      {
        id: "",
        name: "Collection root",
        depth: 0,
        pathLabel: "Collection root",
        isCurrent: true,
      },
      {
        id: "fld-users",
        name: "Users",
        depth: 1,
        pathLabel: "Users",
        isCurrent: false,
      },
      {
        id: "fld-admin",
        name: "Admin",
        depth: 2,
        pathLabel: "Users / Admin",
        isCurrent: false,
      },
      {
        id: "fld-audit",
        name: "Audit",
        depth: 3,
        pathLabel: "Users / Admin / Audit",
        isCurrent: false,
      },
      {
        id: "fld-empty",
        name: "Empty",
        depth: 1,
        pathLabel: "Empty",
        isCurrent: false,
      },
    ]);

    const fromNested = buildMoveDestinationOptions(
      sampleCollections[0],
      "fld-admin"
    );
    assert.equal(fromNested[0].isCurrent, false);
    assert.equal(fromNested[2].id, "fld-admin");
    assert.equal(fromNested[2].isCurrent, true);

    assert.deepEqual(buildMoveDestinationOptions(null, ""), []);
  });
});
