import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  collectCollectionFolderIds,
  collectFolderDescendantStats,
  findFolderAncestorIds,
  findRequestLocation,
  flattenCollectionFolders,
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
});
