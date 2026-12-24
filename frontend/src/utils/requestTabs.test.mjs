import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  closeRequestTab,
  closeTabsMatching,
  createRequestTab,
  findTabBySavedRef,
  formatFullRequestPath,
  formatTabTitle,
  getDirtyCollectionIds,
  getDirtyRequestKeys,
  getDirtySavedTabs,
  getDirtyTabs,
  isTabDirty,
  makeSavedRequestKey,
  openNewRequestTab,
  openSavedRequestTab,
} from "./requestTabs.ts";

let nextId = 1;
function makeTab(overrides = {}) {
  const id = overrides.id ?? `tab-${nextId++}`;
  const base = createRequestTab({
    id,
    draft: overrides.draft ?? { url: "" },
    snapshot: overrides.snapshot ?? '{"url":""}',
    savedRef: overrides.savedRef ?? null,
  });
  return { ...base, ...overrides };
}

describe("requestTabs utilities", () => {
  it("formats tab titles as Collection / Request for saved tabs and Unsaved Request otherwise", () => {
    assert.equal(formatTabTitle(null, null), "Unsaved Request");
    assert.equal(formatTabTitle(null, "Users API"), "Unsaved Request");
    assert.equal(
      formatTabTitle(
        { collectionId: "col-1", requestId: "req-1", name: "List Users" },
        "Users API"
      ),
      "Users API / List Users"
    );
    assert.equal(
      formatTabTitle(
        { collectionId: "col-1", requestId: "req-1", name: "List Users" },
        null
      ),
      "List Users"
    );
    assert.equal(
      formatTabTitle(
        { collectionId: "col-1", requestId: "req-1", name: "  " },
        "Users API"
      ),
      "Users API / Untitled Request"
    );
  });

  it("formats compact tab titles and full paths when requests live inside nested folders", () => {
    const savedRef = {
      collectionId: "col-1",
      requestId: "req-1",
      name: "Promote User",
    };

    assert.equal(
      formatTabTitle(savedRef, "Platform API", ["Users"]),
      "Platform API / Users / Promote User"
    );
    assert.equal(
      formatTabTitle(savedRef, "Platform API", ["Users", "Admin"]),
      "Platform API / … / Admin / Promote User"
    );
    assert.equal(
      formatFullRequestPath(savedRef, "Platform API", ["Users", "Admin"]),
      "Platform API / Users / Admin / Promote User"
    );
    assert.equal(formatFullRequestPath(null, "Platform API", ["Users"]), "Unsaved Request");
  });

  it("opens saved requests from different collections in new tabs and focuses already-open tabs", () => {
    const initial = makeTab({ id: "tab-init" });
    const usersTab = makeTab({
      id: "tab-users",
      savedRef: { collectionId: "col-a", requestId: "req-1", name: "Get Users" },
    });
    const ordersTab = makeTab({
      id: "tab-orders",
      savedRef: { collectionId: "col-b", requestId: "req-2", name: "Get Orders" },
    });

    const step1 = openSavedRequestTab([initial], usersTab);
    assert.equal(step1.created, true);
    assert.equal(step1.activeTabId, "tab-users");
    assert.deepEqual(
      step1.tabs.map((t) => t.id),
      ["tab-init", "tab-users"]
    );

    const step2 = openSavedRequestTab(step1.tabs, ordersTab);
    assert.equal(step2.created, true);
    assert.equal(step2.activeTabId, "tab-orders");
    assert.deepEqual(
      step2.tabs.map((t) => t.id),
      ["tab-init", "tab-users", "tab-orders"]
    );

    // Clicking an already-open saved request focuses its existing tab without duplicating.
    const duplicateUsersTab = makeTab({
      id: "tab-users-dup",
      savedRef: { collectionId: "col-a", requestId: "req-1", name: "Get Users" },
    });
    const step3 = openSavedRequestTab(step2.tabs, duplicateUsersTab);
    assert.equal(step3.created, false);
    assert.equal(step3.activeTabId, "tab-users");
    assert.equal(step3.tabs.length, 3);
    assert.equal(
      findTabBySavedRef(step3.tabs, "col-a", "req-1")?.id,
      "tab-users"
    );
  });

  it("opens new unsaved requests in a new tab without disturbing existing tabs", () => {
    const tab1 = makeTab({
      id: "tab-1",
      snapshot: '{"url":"https://a.test"}',
      baselineSnapshot: '{"url":""}',
    });
    const tab2 = makeTab({ id: "tab-2" });

    const result = openNewRequestTab([tab1], tab2);
    assert.equal(result.activeTabId, "tab-2");
    assert.deepEqual(
      result.tabs.map((t) => t.id),
      ["tab-1", "tab-2"]
    );
    assert.equal(isTabDirty(result.tabs[0]), true);
    assert.equal(isTabDirty(result.tabs[1]), false);
  });

  it("closes tabs, activates an adjacent tab, and creates a fallback tab when closing the last tab", () => {
    const tab1 = makeTab({ id: "tab-1" });
    const tab2 = makeTab({ id: "tab-2" });
    const tab3 = makeTab({ id: "tab-3" });

    // Closing inactive tab keeps active tab unchanged.
    const r1 = closeRequestTab([tab1, tab2, tab3], "tab-2", "tab-1", () =>
      makeTab({ id: "fallback" })
    );
    assert.equal(r1.activeTabId, "tab-2");
    assert.deepEqual(
      r1.tabs.map((t) => t.id),
      ["tab-2", "tab-3"]
    );

    // Closing rightmost active tab activates previous tab.
    const r2 = closeRequestTab(r1.tabs, "tab-3", "tab-3", () =>
      makeTab({ id: "fallback" })
    );
    assert.equal(r2.activeTabId, "tab-2");
    assert.deepEqual(
      r2.tabs.map((t) => t.id),
      ["tab-2"]
    );

    // Closing the last remaining tab creates a clean fallback tab.
    const r3 = closeRequestTab(r2.tabs, "tab-2", "tab-2", () =>
      makeTab({ id: "tab-fresh" })
    );
    assert.equal(r3.activeTabId, "tab-fresh");
    assert.deepEqual(
      r3.tabs.map((t) => t.id),
      ["tab-fresh"]
    );
  });

  it("closes all tabs belonging to a deleted collection and preserves unrelated tabs", () => {
    const tabA1 = makeTab({
      id: "tab-a1",
      savedRef: { collectionId: "col-a", requestId: "r1", name: "R1" },
    });
    const tabA2 = makeTab({
      id: "tab-a2",
      savedRef: { collectionId: "col-a", requestId: "r2", name: "R2" },
    });
    const tabB1 = makeTab({
      id: "tab-b1",
      savedRef: { collectionId: "col-b", requestId: "r3", name: "R3" },
    });

    const result = closeTabsMatching(
      [tabA1, tabA2, tabB1],
      "tab-a2",
      (t) => t.savedRef?.collectionId === "col-a",
      () => makeTab({ id: "fallback" })
    );

    assert.deepEqual(
      result.removedTabs.map((t) => t.id),
      ["tab-a1", "tab-a2"]
    );
    assert.deepEqual(
      result.tabs.map((t) => t.id),
      ["tab-b1"]
    );
    assert.equal(result.activeTabId, "tab-b1");
  });

  it("tracks per-tab dirty state, dirty saved tabs, request keys, and collection IDs", () => {
    const dirtySavedA = makeTab({
      id: "tab-a",
      savedRef: { collectionId: "col-1", requestId: "req-1", name: "A" },
      snapshot: "v2",
      baselineSnapshot: "v1",
    });
    const cleanSavedB = makeTab({
      id: "tab-b",
      savedRef: { collectionId: "col-2", requestId: "req-2", name: "B" },
      snapshot: "v1",
      baselineSnapshot: "v1",
    });
    const dirtyScratch = makeTab({
      id: "tab-c",
      savedRef: null,
      snapshot: "draft",
      baselineSnapshot: "empty",
    });

    const tabs = [dirtySavedA, cleanSavedB, dirtyScratch];

    assert.deepEqual(
      getDirtyTabs(tabs).map((t) => t.id),
      ["tab-a", "tab-c"]
    );
    assert.deepEqual(
      getDirtySavedTabs(tabs).map((t) => t.id),
      ["tab-a"]
    );
    assert.deepEqual(
      [...getDirtyRequestKeys(tabs)],
      [makeSavedRequestKey("col-1", "req-1")]
    );
    assert.deepEqual([...getDirtyCollectionIds(tabs)], ["col-1"]);
  });
});
