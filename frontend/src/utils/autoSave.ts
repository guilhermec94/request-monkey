export const AUTO_SAVE_DELAY_MS = 5000;

export interface AutoSaveTarget {
  collectionId: string;
  requestId: string;
  name: string;
}

export interface AutoSaveCandidate<TPayload> {
  target: AutoSaveTarget;
  snapshot: string;
  payload: TPayload;
}

export interface TimerScheduler {
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface AutoSaveControllerOptions<TPayload> {
  delayMs?: number;
  initialEnabled?: boolean;
  scheduler?: TimerScheduler;
  /**
   * Returns the current dirty candidate for the active already-saved request,
   * or null if the editor is clean or holds an unsaved scratchpad request.
   */
  getPendingCandidate: () => AutoSaveCandidate<TPayload> | null;
  /**
   * Persists the captured candidate to disk. Should throw/reject on failure.
   */
  performSave: (candidate: AutoSaveCandidate<TPayload>) => Promise<void>;
}

const DEFAULT_SCHEDULER: TimerScheduler = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) =>
    globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
};

function isSameTarget(a: AutoSaveTarget, b: AutoSaveTarget): boolean {
  return a.collectionId === b.collectionId && a.requestId === b.requestId;
}

/**
 * Coordinates debounced auto-save, manual save cancellation, in-flight serialization,
 * and flushing pending dirty edits to the original request before switching or closing.
 */
export class AutoSaveController<TPayload> {
  private readonly delayMs: number;
  private readonly scheduler: TimerScheduler;
  private readonly getPendingCandidate: () => AutoSaveCandidate<TPayload> | null;
  private readonly performSave: (
    candidate: AutoSaveCandidate<TPayload>
  ) => Promise<void>;

  private enabled: boolean;
  private timerHandle: unknown | null = null;
  private inFlight: {
    candidate: AutoSaveCandidate<TPayload>;
    promise: Promise<boolean>;
  } | null = null;

  constructor(options: AutoSaveControllerOptions<TPayload>) {
    this.delayMs = options.delayMs ?? AUTO_SAVE_DELAY_MS;
    this.enabled = options.initialEnabled ?? true;
    this.scheduler = options.scheduler ?? DEFAULT_SCHEDULER;
    this.getPendingCandidate = options.getPendingCandidate;
    this.performSave = options.performSave;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  hasPendingTimer(): boolean {
    return this.timerHandle !== null;
  }

  isSaving(): boolean {
    return this.inFlight !== null;
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) {
      return;
    }
    this.enabled = enabled;
    if (!enabled) {
      this.cancelPending();
      return;
    }
    this.notifyChange();
  }

  /**
   * Cancels any scheduled debounce timer without affecting an already in-flight save.
   */
  cancelPending(): void {
    if (this.timerHandle !== null) {
      this.scheduler.clearTimeout(this.timerHandle);
      this.timerHandle = null;
    }
  }

  /**
   * Called whenever the active request, dirty state, or draft changes.
   * Schedules or resets the debounce timer only when auto-save is enabled and dirty.
   */
  notifyChange(): void {
    this.cancelPending();
    if (!this.enabled) {
      return;
    }
    if (this.getPendingCandidate() === null) {
      return;
    }
    this.scheduleTimer();
  }

  /**
   * Immediately saves the current dirty saved request and cancels any pending debounce timer.
   * Returns true if nothing needed saving or the save succeeded; false if the save failed.
   */
  saveManual(): Promise<boolean> {
    return this.executeSave("manual");
  }

  /**
   * Cancels any pending debounce timer and flushes pending dirty edits (when auto-save is enabled)
   * as well as awaiting any in-flight save to the original request.
   * Returns true if clean or saved cleanly; false if a save failed.
   */
  flush(): Promise<boolean> {
    return this.executeSave("flush");
  }

  dispose(): void {
    this.cancelPending();
  }

  private scheduleTimer(): void {
    this.cancelPending();
    this.timerHandle = this.scheduler.setTimeout(() => {
      this.timerHandle = null;
      void this.executeSave("auto");
    }, this.delayMs);
  }

  private async executeSave(
    mode: "auto" | "manual" | "flush"
  ): Promise<boolean> {
    this.cancelPending();

    if (this.inFlight) {
      const active = this.inFlight;
      const candidateNow = this.getPendingCandidate();
      const sameAsInFlight =
        candidateNow !== null &&
        isSameTarget(active.candidate.target, candidateNow.target) &&
        active.candidate.snapshot === candidateNow.snapshot;

      const prevOk = await active.promise;
      if (sameAsInFlight) {
        return prevOk;
      }
      if (!prevOk && mode === "flush" && candidateNow === null) {
        return false;
      }
    }

    if ((mode === "auto" || mode === "flush") && !this.enabled) {
      return true;
    }

    const candidate = this.getPendingCandidate();
    if (!candidate) {
      return true;
    }

    let succeeded = false;
    const run = (async () => {
      try {
        await this.performSave(candidate);
        succeeded = true;
        return true;
      } catch {
        succeeded = false;
        return false;
      }
    })();

    const entry = { candidate, promise: run };
    this.inFlight = entry;
    try {
      await run;
    } finally {
      if (this.inFlight === entry) {
        this.inFlight = null;
      }
    }

    if (succeeded) {
      const nextCandidate = this.getPendingCandidate();
      if (nextCandidate) {
        if (mode === "flush" && this.enabled) {
          return this.executeSave("flush");
        }
        if (this.enabled && this.timerHandle === null) {
          this.scheduleTimer();
        }
      }
    }

    return succeeded;
  }
}

export interface MultiTabAutoSaveCandidate<TPayload>
  extends AutoSaveCandidate<TPayload> {
  tabId: string;
}

export interface MultiTabAutoSaveControllerOptions<TPayload> {
  delayMs?: number;
  initialEnabled?: boolean;
  scheduler?: TimerScheduler;
  /**
   * Returns the current dirty candidate for a specific already-saved tab,
   * or null if the tab is clean, closed, or an unsaved scratchpad tab.
   */
  getPendingCandidate: (
    tabId: string
  ) => MultiTabAutoSaveCandidate<TPayload> | null;
  /**
   * Returns all currently dirty already-saved tab candidates across open tabs.
   */
  getAllPendingCandidates: () => MultiTabAutoSaveCandidate<TPayload>[];
  /**
   * Persists the captured candidate to disk. Should throw/reject on failure.
   */
  performSave: (
    candidate: MultiTabAutoSaveCandidate<TPayload>
  ) => Promise<void>;
}

/**
 * Coordinates independent debounced auto-saves, per-tab manual save / flush,
 * and flush-all across multiple open request tabs.
 */
export class MultiTabAutoSaveController<TPayload> {
  private readonly delayMs: number;
  private readonly scheduler: TimerScheduler;
  private readonly getPendingCandidate: (
    tabId: string
  ) => MultiTabAutoSaveCandidate<TPayload> | null;
  private readonly getAllPendingCandidates: () => MultiTabAutoSaveCandidate<TPayload>[];
  private readonly performSave: (
    candidate: MultiTabAutoSaveCandidate<TPayload>
  ) => Promise<void>;

  private enabled: boolean;
  private readonly timers = new Map<string, unknown>();
  private readonly inFlight = new Map<
    string,
    {
      candidate: MultiTabAutoSaveCandidate<TPayload>;
      promise: Promise<boolean>;
    }
  >();

  constructor(options: MultiTabAutoSaveControllerOptions<TPayload>) {
    this.delayMs = options.delayMs ?? AUTO_SAVE_DELAY_MS;
    this.enabled = options.initialEnabled ?? true;
    this.scheduler = options.scheduler ?? DEFAULT_SCHEDULER;
    this.getPendingCandidate = options.getPendingCandidate;
    this.getAllPendingCandidates = options.getAllPendingCandidates;
    this.performSave = options.performSave;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  hasPendingTimer(tabId?: string): boolean {
    if (tabId !== undefined) {
      return this.timers.has(tabId);
    }
    return this.timers.size > 0;
  }

  isSaving(tabId?: string): boolean {
    if (tabId !== undefined) {
      return this.inFlight.has(tabId);
    }
    return this.inFlight.size > 0;
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) {
      return;
    }
    this.enabled = enabled;
    if (!enabled) {
      this.cancelAll();
      return;
    }
    this.notifyAll();
  }

  cancelTab(tabId: string): void {
    const handle = this.timers.get(tabId);
    if (handle !== undefined) {
      this.scheduler.clearTimeout(handle);
      this.timers.delete(tabId);
    }
  }

  cancelAll(): void {
    for (const handle of this.timers.values()) {
      this.scheduler.clearTimeout(handle);
    }
    this.timers.clear();
  }

  /**
   * Resets or clears the debounce timer for a specific tab when its draft or
   * baseline changes.
   */
  notifyChange(tabId: string): void {
    this.cancelTab(tabId);
    if (!this.enabled) {
      return;
    }
    if (this.getPendingCandidate(tabId) === null) {
      return;
    }
    this.scheduleTimer(tabId);
  }

  /**
   * Ensures every currently dirty saved tab has a pending debounce timer when
   * auto-save is enabled (without resetting timers already scheduled).
   */
  notifyAll(): void {
    if (!this.enabled) {
      return;
    }
    const candidates = this.getAllPendingCandidates();
    for (const candidate of candidates) {
      if (!this.timers.has(candidate.tabId)) {
        this.scheduleTimer(candidate.tabId);
      }
    }
  }

  saveManual(tabId: string): Promise<boolean> {
    return this.executeSave(tabId, "manual");
  }

  flushTab(tabId: string): Promise<boolean> {
    return this.executeSave(tabId, "flush");
  }

  /**
   * Flushes all dirty already-saved tabs (and awaits any in-flight saves) in
   * sequence. Returns true only if every attempted save succeeded.
   */
  async flushAll(): Promise<boolean> {
    const tabIds = new Set<string>();
    for (const tabId of this.timers.keys()) {
      tabIds.add(tabId);
    }
    for (const tabId of this.inFlight.keys()) {
      tabIds.add(tabId);
    }
    for (const candidate of this.getAllPendingCandidates()) {
      tabIds.add(candidate.tabId);
    }

    this.cancelAll();

    let allSucceeded = true;
    for (const tabId of tabIds) {
      const ok = await this.executeSave(tabId, "flush");
      if (!ok) {
        allSucceeded = false;
      }
    }
    return allSucceeded;
  }

  dispose(): void {
    this.cancelAll();
  }

  private scheduleTimer(tabId: string): void {
    this.cancelTab(tabId);
    const handle = this.scheduler.setTimeout(() => {
      this.timers.delete(tabId);
      void this.executeSave(tabId, "auto");
    }, this.delayMs);
    this.timers.set(tabId, handle);
  }

  private async executeSave(
    tabId: string,
    mode: "auto" | "manual" | "flush"
  ): Promise<boolean> {
    this.cancelTab(tabId);

    const active = this.inFlight.get(tabId);
    if (active) {
      const candidateNow = this.getPendingCandidate(tabId);
      const sameAsInFlight =
        candidateNow !== null &&
        isSameTarget(active.candidate.target, candidateNow.target) &&
        active.candidate.snapshot === candidateNow.snapshot;

      const prevOk = await active.promise;
      if (sameAsInFlight) {
        return prevOk;
      }
      if (!prevOk && mode === "flush" && candidateNow === null) {
        return false;
      }
    }

    if ((mode === "auto" || mode === "flush") && !this.enabled) {
      return true;
    }

    const candidate = this.getPendingCandidate(tabId);
    if (!candidate) {
      return true;
    }

    let succeeded = false;
    const run = (async () => {
      try {
        await this.performSave(candidate);
        succeeded = true;
        return true;
      } catch {
        succeeded = false;
        return false;
      }
    })();

    const entry = { candidate, promise: run };
    this.inFlight.set(tabId, entry);
    try {
      await run;
    } finally {
      if (this.inFlight.get(tabId) === entry) {
        this.inFlight.delete(tabId);
      }
    }

    if (succeeded) {
      const nextCandidate = this.getPendingCandidate(tabId);
      if (nextCandidate) {
        if (mode === "flush" && this.enabled) {
          return this.executeSave(tabId, "flush");
        }
        if (this.enabled && !this.timers.has(tabId)) {
          this.scheduleTimer(tabId);
        }
      }
    }

    return succeeded;
  }
}
