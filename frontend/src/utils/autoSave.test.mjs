import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AUTO_SAVE_DELAY_MS,
  AutoSaveController,
  MultiTabAutoSaveController,
} from "./autoSave.ts";

class FakeScheduler {
  now = 0;
  nextId = 1;
  timers = new Map();

  setTimeout = (callback, delayMs) => {
    const id = this.nextId++;
    this.timers.set(id, {
      id,
      callback,
      runAt: this.now + delayMs,
    });
    return id;
  };

  clearTimeout = (handle) => {
    this.timers.delete(handle);
  };

  async advanceBy(ms) {
    const targetTime = this.now + ms;
    while (true) {
      let nextTimer = null;
      for (const timer of this.timers.values()) {
        if (
          timer.runAt <= targetTime &&
          (nextTimer === null || timer.runAt < nextTimer.runAt)
        ) {
          nextTimer = timer;
        }
      }
      if (!nextTimer) {
        break;
      }
      this.timers.delete(nextTimer.id);
      this.now = nextTimer.runAt;
      nextTimer.callback();
      await flushMicrotasks();
    }
    this.now = targetTime;
    await flushMicrotasks();
  }
}

async function flushMicrotasks() {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

function createHarness(options = {}) {
  const scheduler = new FakeScheduler();
  const saves = [];
  let target =
    options.target === undefined
      ? { collectionId: "col-1", requestId: "req-a", name: "Get Users" }
      : options.target;
  let baseline = options.initialValue ?? "v0";
  let draft = options.initialValue ?? "v0";
  let nextSaveHandler = options.performSave ?? null;

  const controller = new AutoSaveController({
    delayMs: options.delayMs ?? AUTO_SAVE_DELAY_MS,
    initialEnabled: options.initialEnabled ?? true,
    scheduler,
    getPendingCandidate: () => {
      if (!target || draft === baseline) {
        return null;
      }
      return {
        target: { ...target },
        snapshot: draft,
        payload: { url: draft, name: target.name },
      };
    },
    performSave: async (candidate) => {
      saves.push(candidate);
      if (nextSaveHandler) {
        await nextSaveHandler(candidate);
      }
      if (
        target &&
        target.collectionId === candidate.target.collectionId &&
        target.requestId === candidate.target.requestId
      ) {
        baseline = candidate.snapshot;
      }
    },
  });

  return {
    scheduler,
    saves,
    controller,
    edit(nextValue) {
      draft = nextValue;
      controller.notifyChange();
    },
    switchRequest(nextTarget, initialValue) {
      controller.cancelPending();
      target = nextTarget;
      baseline = initialValue;
      draft = initialValue;
      controller.notifyChange();
    },
    setSaveHandler(handler) {
      nextSaveHandler = handler;
    },
    isDirty() {
      return draft !== baseline;
    },
    getBaseline() {
      return baseline;
    },
  };
}

describe("AutoSaveController", () => {
  it("debounces auto-save by 5 seconds and resets on subsequent edits", async () => {
    const h = createHarness();

    h.edit("v1");
    assert.equal(h.controller.hasPendingTimer(), true);

    await h.scheduler.advanceBy(3000);
    assert.equal(h.saves.length, 0);

    // Edit again at t=3000ms — should reset the 5s debounce window to t=8000ms.
    h.edit("v2");
    await h.scheduler.advanceBy(4999);
    assert.equal(h.saves.length, 0);

    await h.scheduler.advanceBy(1);
    assert.equal(h.saves.length, 1);
    assert.equal(h.saves[0].target.requestId, "req-a");
    assert.equal(h.saves[0].snapshot, "v2");
    assert.equal(h.isDirty(), false);
  });

  it("skips clean requests and cancels timer if edits revert to baseline", async () => {
    const h = createHarness();

    // Clean initially.
    h.controller.notifyChange();
    assert.equal(h.controller.hasPendingTimer(), false);
    await h.scheduler.advanceBy(10000);
    assert.equal(h.saves.length, 0);

    // Edit dirty then revert back to original baseline before 5s elapses.
    h.edit("v1");
    assert.equal(h.controller.hasPendingTimer(), true);
    await h.scheduler.advanceBy(2000);

    h.edit("v0");
    assert.equal(h.controller.hasPendingTimer(), false);
    await h.scheduler.advanceBy(10000);
    assert.equal(h.saves.length, 0);
  });

  it("skips unsaved scratchpad requests (no active saved target)", async () => {
    const h = createHarness({ target: null });

    h.edit("https://api.example.com");
    assert.equal(h.controller.hasPendingTimer(), false);

    await h.scheduler.advanceBy(10000);
    assert.equal(h.saves.length, 0);

    const flushed = await h.controller.flush();
    assert.equal(flushed, true);
    assert.equal(h.saves.length, 0);
  });

  it("cancels pending auto-save timer on manual save", async () => {
    const h = createHarness();

    h.edit("v1");
    assert.equal(h.controller.hasPendingTimer(), true);
    await h.scheduler.advanceBy(2000);

    const ok = await h.controller.saveManual();
    assert.equal(ok, true);
    assert.equal(h.saves.length, 1);
    assert.equal(h.controller.hasPendingTimer(), false);
    assert.equal(h.isDirty(), false);

    // Advancing past the original 5s deadline must not trigger a second save.
    await h.scheduler.advanceBy(10000);
    assert.equal(h.saves.length, 1);
  });

  it("cancels pending timer when disabled and schedules when re-enabled while dirty", async () => {
    const h = createHarness();

    h.edit("v1");
    assert.equal(h.controller.hasPendingTimer(), true);
    await h.scheduler.advanceBy(2000);

    h.controller.setEnabled(false);
    assert.equal(h.controller.hasPendingTimer(), false);

    await h.scheduler.advanceBy(10000);
    assert.equal(h.saves.length, 0);
    assert.equal(h.isDirty(), true);

    h.controller.setEnabled(true);
    assert.equal(h.controller.hasPendingTimer(), true);

    await h.scheduler.advanceBy(AUTO_SAVE_DELAY_MS);
    assert.equal(h.saves.length, 1);
    assert.equal(h.isDirty(), false);
  });

  it("keeps request dirty without retrying automatically when a save fails", async () => {
    let shouldFail = true;
    const h = createHarness({
      performSave: async () => {
        if (shouldFail) {
          throw new Error("disk full");
        }
      },
    });

    h.edit("v1");
    await h.scheduler.advanceBy(AUTO_SAVE_DELAY_MS);
    assert.equal(h.saves.length, 1);
    assert.equal(h.isDirty(), true);
    assert.equal(h.controller.hasPendingTimer(), false);

    // Waiting longer does not retry in a loop.
    await h.scheduler.advanceBy(20000);
    assert.equal(h.saves.length, 1);

    // Manual retry succeeds once disk recovers.
    shouldFail = false;
    const ok = await h.controller.saveManual();
    assert.equal(ok, true);
    assert.equal(h.saves.length, 2);
    assert.equal(h.isDirty(), false);
  });

  it("flushes pending changes to the original request before switching requests", async () => {
    const h = createHarness();

    h.edit("req-a-updated");
    await h.scheduler.advanceBy(1000);
    assert.equal(h.saves.length, 0);

    // Flush before switching to Request B.
    const flushed = await h.controller.flush();
    assert.equal(flushed, true);
    assert.equal(h.saves.length, 1);
    assert.equal(h.saves[0].target.collectionId, "col-1");
    assert.equal(h.saves[0].target.requestId, "req-a");
    assert.equal(h.saves[0].snapshot, "req-a-updated");
    assert.equal(h.controller.hasPendingTimer(), false);

    // Switch to Request B (clean) and advance timers — no stray writes occur.
    h.switchRequest(
      { collectionId: "col-1", requestId: "req-b", name: "Create User" },
      "req-b-initial"
    );
    await h.scheduler.advanceBy(10000);
    assert.equal(h.saves.length, 1);
  });

  it("returns false from flush when save fails so caller does not silently discard edits", async () => {
    const h = createHarness({
      performSave: async () => {
        throw new Error("permission denied");
      },
    });

    h.edit("unsaved-edit");
    const flushed = await h.controller.flush();
    assert.equal(flushed, false);
    assert.equal(h.isDirty(), true);
  });

  it("flushes newer edits typed while an earlier save is still in flight", async () => {
    let resolveFirstSave;
    let callCount = 0;

    const h = createHarness({
      performSave: async () => {
        callCount += 1;
        if (callCount === 1) {
          await new Promise((resolve) => {
            resolveFirstSave = resolve;
          });
        }
      },
    });

    h.edit("v1");
    await h.scheduler.advanceBy(AUTO_SAVE_DELAY_MS);
    assert.equal(h.saves.length, 1);
    assert.equal(h.controller.isSaving(), true);

    // User types v2 while v1 is still writing.
    h.edit("v2");

    // User switches request (flush) while v1 is still in flight.
    const flushPromise = h.controller.flush();
    resolveFirstSave();

    const ok = await flushPromise;
    assert.equal(ok, true);
    assert.equal(h.saves.length, 2);
    assert.equal(h.saves[0].snapshot, "v1");
    assert.equal(h.saves[1].snapshot, "v2");
    assert.equal(h.isDirty(), false);
  });
});

function createMultiTabHarness(options = {}) {
  const scheduler = new FakeScheduler();
  const saves = [];
  const tabs = new Map(
    (
      options.tabs ?? [
        {
          tabId: "tab-a",
          target: { collectionId: "col-1", requestId: "req-a", name: "Req A" },
          baseline: "a0",
          draft: "a0",
        },
        {
          tabId: "tab-b",
          target: { collectionId: "col-2", requestId: "req-b", name: "Req B" },
          baseline: "b0",
          draft: "b0",
        },
        {
          tabId: "tab-scratch",
          target: null,
          baseline: "s0",
          draft: "s0",
        },
      ]
    ).map((t) => [t.tabId, { ...t }])
  );
  let nextSaveHandler = options.performSave ?? null;

  const getPendingCandidate = (tabId) => {
    const tab = tabs.get(tabId);
    if (!tab || !tab.target || tab.draft === tab.baseline) {
      return null;
    }
    return {
      tabId: tab.tabId,
      target: { ...tab.target },
      snapshot: tab.draft,
      payload: { url: tab.draft, name: tab.target.name },
    };
  };

  const controller = new MultiTabAutoSaveController({
    delayMs: options.delayMs ?? AUTO_SAVE_DELAY_MS,
    initialEnabled: options.initialEnabled ?? true,
    scheduler,
    getPendingCandidate,
    getAllPendingCandidates: () => {
      const list = [];
      for (const tabId of tabs.keys()) {
        const c = getPendingCandidate(tabId);
        if (c) {
          list.push(c);
        }
      }
      return list;
    },
    performSave: async (candidate) => {
      saves.push(candidate);
      if (nextSaveHandler) {
        await nextSaveHandler(candidate);
      }
      const tab = tabs.get(candidate.tabId);
      if (
        tab &&
        tab.target &&
        tab.target.collectionId === candidate.target.collectionId &&
        tab.target.requestId === candidate.target.requestId
      ) {
        tab.baseline = candidate.snapshot;
      }
    },
  });

  return {
    scheduler,
    saves,
    tabs,
    controller,
    edit(tabId, nextValue) {
      const tab = tabs.get(tabId);
      tab.draft = nextValue;
      controller.notifyChange(tabId);
    },
    isDirty(tabId) {
      const tab = tabs.get(tabId);
      return tab.draft !== tab.baseline;
    },
  };
}

describe("MultiTabAutoSaveController", () => {
  it("auto-saves all dirty saved tabs independently while skipping unsaved scratchpad tabs", async () => {
    const h = createMultiTabHarness();

    h.edit("tab-a", "a1");
    await h.scheduler.advanceBy(2000);
    h.edit("tab-b", "b1");
    h.edit("tab-scratch", "s1");

    assert.equal(h.controller.hasPendingTimer("tab-a"), true);
    assert.equal(h.controller.hasPendingTimer("tab-b"), true);
    assert.equal(h.controller.hasPendingTimer("tab-scratch"), false);

    // At t=5000ms, tab-a saves; tab-b still has 2000ms left.
    await h.scheduler.advanceBy(3000);
    assert.equal(h.saves.length, 1);
    assert.equal(h.saves[0].tabId, "tab-a");
    assert.equal(h.isDirty("tab-a"), false);
    assert.equal(h.isDirty("tab-b"), true);

    // At t=7000ms, tab-b saves; scratchpad tab remains unsaved.
    await h.scheduler.advanceBy(2000);
    assert.equal(h.saves.length, 2);
    assert.equal(h.saves[1].tabId, "tab-b");
    assert.equal(h.isDirty("tab-b"), false);
    assert.equal(h.isDirty("tab-scratch"), true);
  });

  it("flushes all dirty saved tabs via flushAll and isolates per-tab save errors", async () => {
    const h = createMultiTabHarness({
      performSave: async (candidate) => {
        if (candidate.tabId === "tab-a") {
          throw new Error("tab-a failed");
        }
      },
    });

    h.edit("tab-a", "a1");
    h.edit("tab-b", "b1");
    h.edit("tab-scratch", "s1");

    const ok = await h.controller.flushAll();
    assert.equal(ok, false);
    assert.equal(h.saves.length, 2);
    assert.equal(h.isDirty("tab-a"), true);
    assert.equal(h.isDirty("tab-b"), false);
    assert.equal(h.isDirty("tab-scratch"), true);
  });

  it("re-schedules all dirty saved tabs when auto-save is re-enabled", async () => {
    const h = createMultiTabHarness({ initialEnabled: false });

    h.edit("tab-a", "a1");
    h.edit("tab-b", "b1");
    assert.equal(h.controller.hasPendingTimer(), false);

    h.controller.setEnabled(true);
    assert.equal(h.controller.hasPendingTimer("tab-a"), true);
    assert.equal(h.controller.hasPendingTimer("tab-b"), true);

    await h.scheduler.advanceBy(AUTO_SAVE_DELAY_MS);
    assert.equal(h.saves.length, 2);
    assert.equal(h.isDirty("tab-a"), false);
    assert.equal(h.isDirty("tab-b"), false);
  });

  it("cancels only the manually saved tab timer without canceling other dirty tabs", async () => {
    const h = createMultiTabHarness();

    h.edit("tab-a", "a1");
    h.edit("tab-b", "b1");
    await h.scheduler.advanceBy(1000);

    const saved = await h.controller.saveManual("tab-a");
    assert.equal(saved, true);
    assert.equal(h.isDirty("tab-a"), false);
    assert.equal(h.controller.hasPendingTimer("tab-a"), false);
    assert.equal(h.controller.hasPendingTimer("tab-b"), true);

    await h.scheduler.advanceBy(4000);
    assert.equal(h.saves.length, 2);
    assert.equal(h.saves[1].tabId, "tab-b");
    assert.equal(h.isDirty("tab-b"), false);
  });
});
