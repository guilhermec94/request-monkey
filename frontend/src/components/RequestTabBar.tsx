import { useEffect, useRef } from "react";
import { getMethodTextClass } from "./RequestPanel";

export interface RequestTabBarItem {
  id: string;
  method: string;
  title: string;
  isSaved: boolean;
  isDirty: boolean;
  isSaving: boolean;
  hasSaveError: boolean;
  saveError: string | null;
  isLoading: boolean;
}

interface RequestTabBarProps {
  tabs: ReadonlyArray<RequestTabBarItem>;
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onNewTab: () => void;
}

export function RequestTabBar({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onNewTab,
}: RequestTabBarProps) {
  const activeTabElementRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    activeTabElementRef.current?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  }, [activeTabId]);

  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-slate-800 bg-slate-900/80">
      <div
        role="tablist"
        aria-label="Open request tabs"
        className="flex min-w-0 flex-1 items-stretch overflow-x-auto"
      >
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const statusTooltip = tab.isSaving
            ? "Saving..."
            : tab.hasSaveError
              ? tab.saveError ?? "Save failed"
              : tab.isDirty
                ? "Unsaved changes"
                : null;
          const fullTooltip = statusTooltip
            ? `${tab.method} ${tab.title} (${statusTooltip})`
            : `${tab.method} ${tab.title}`;

          return (
            <div
              key={tab.id}
              ref={isActive ? activeTabElementRef : null}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.preventDefault();
                  onCloseTab(tab.id);
                }
              }}
              className={`group flex shrink-0 items-center border-r border-slate-800 border-t-2 transition-colors ${
                isActive
                  ? "border-t-blue-500 bg-slate-950 text-slate-100"
                  : "border-t-transparent bg-slate-900/40 text-slate-400 hover:bg-slate-800/60 hover:text-slate-200"
              }`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectTab(tab.id)}
                title={fullTooltip}
                className="flex h-full max-w-[240px] cursor-pointer items-center gap-1.5 py-1 pl-2.5 pr-1 text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-blue-500"
              >
                <span
                  className={`shrink-0 font-mono text-[10px] font-semibold ${getMethodTextClass(
                    tab.method
                  )}`}
                >
                  {tab.method}
                </span>
                <span
                  className={`truncate text-xs ${
                    tab.isSaved ? "font-medium" : "italic"
                  }`}
                >
                  {tab.title}
                </span>
                {tab.isLoading && (
                  <span
                    aria-label="Request in flight"
                    title="Sending request..."
                    className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-sky-400"
                  />
                )}
                {tab.isSaving ? (
                  <span
                    aria-label="Saving"
                    title="Saving..."
                    className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-blue-400"
                  />
                ) : tab.hasSaveError ? (
                  <span
                    aria-label="Save failed"
                    title={tab.saveError ?? "Save failed"}
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400"
                  />
                ) : tab.isDirty ? (
                  <span
                    aria-label="Unsaved changes"
                    title="Unsaved changes"
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
                  />
                ) : null}
              </button>

              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onCloseTab(tab.id);
                }}
                aria-label={`Close ${tab.title}`}
                title={`Close ${tab.title}`}
                className={`mr-1 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-xs transition-colors hover:bg-slate-700/80 hover:text-slate-100 focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-500 ${
                  isActive
                    ? "text-slate-400 opacity-100"
                    : "text-slate-500 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                }`}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onNewTab}
        aria-label="New request tab"
        title="New request tab"
        className="flex w-9 shrink-0 cursor-pointer items-center justify-center border-l border-slate-800 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100 focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-blue-500"
      >
        <svg
          className="h-3.5 w-3.5"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
        >
          <path d="M8 3.25v9.5M3.25 8h9.5" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  );
}
