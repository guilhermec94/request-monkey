import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type {
  VariableSuggestion,
  VariableSuggestionKind,
} from "../utils/variableAutocomplete";

export interface VariableAutocompleteAnchor {
  left: number;
  top: number;
  bottom: number;
}

interface VariableAutocompletePopoverProps {
  id: string;
  suggestions: ReadonlyArray<VariableSuggestion>;
  activeIndex: number;
  anchor: VariableAutocompleteAnchor;
  onSelect: (suggestion: VariableSuggestion) => void;
  onHoverIndex: (index: number) => void;
  popoverRef?: (node: HTMLDivElement | null) => void;
}

const VIEWPORT_PADDING = 10;
const POPOVER_GAP = 4;

function getSuggestionNameClasses(kind: VariableSuggestionKind): string {
  switch (kind) {
    case "enabled":
      return "text-[var(--var-resolved-fg)]";
    case "dynamic":
      return "text-[var(--var-dynamic-fg)]";
    case "disabled":
      return "text-ink-muted";
  }
}

function getSuggestionBadgeClasses(kind: VariableSuggestionKind): string {
  switch (kind) {
    case "dynamic":
      return "border-[var(--var-dynamic-ring)] bg-[var(--var-dynamic-badge-bg)] text-[var(--var-dynamic-fg)]";
    case "disabled":
      return "border-line-strong bg-surface-subtle text-ink-muted";
    case "enabled":
      return "border-[var(--var-resolved-ring)] bg-[var(--var-resolved-badge-bg)] text-[var(--var-resolved-fg)]";
  }
}

export function VariableAutocompletePopover({
  id,
  suggestions,
  activeIndex,
  anchor,
  onSelect,
  onHoverIndex,
  popoverRef,
}: VariableAutocompletePopoverProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{
    left: number;
    top: number;
    ready: boolean;
  }>({
    left: anchor.left,
    top: anchor.bottom + POPOVER_GAP,
    ready: false,
  });

  const setRefs = (node: HTMLDivElement | null) => {
    containerRef.current = node;
    popoverRef?.(node);
  };

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }

    const rect = el.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    const clampedLeft = Math.max(
      VIEWPORT_PADDING,
      Math.min(anchor.left, viewportWidth - rect.width - VIEWPORT_PADDING)
    );

    const belowTop = anchor.bottom + POPOVER_GAP;
    const aboveTop = anchor.top - rect.height - POPOVER_GAP;
    const fitsBelow =
      belowTop + rect.height <= viewportHeight - VIEWPORT_PADDING;
    const fitsAbove = aboveTop >= VIEWPORT_PADDING;

    const chosenTop = fitsBelow
      ? belowTop
      : fitsAbove
        ? aboveTop
        : Math.max(
            VIEWPORT_PADDING,
            Math.min(belowTop, viewportHeight - rect.height - VIEWPORT_PADDING)
          );

    setPosition({
      left: clampedLeft,
      top: chosenTop,
      ready: true,
    });
  }, [anchor.left, anchor.top, anchor.bottom, suggestions.length]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }
    const activeOption = el.querySelector<HTMLElement>(
      `[data-suggestion-index="${activeIndex}"]`
    );
    activeOption?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, suggestions.length]);

  if (typeof document === "undefined" || suggestions.length === 0) {
    return null;
  }

  return createPortal(
    <div
      ref={setRefs}
      id={id}
      role="listbox"
      aria-label="Variable suggestions"
      style={{
        left: `${position.left}px`,
        top: `${position.top}px`,
        opacity: position.ready ? 1 : 0,
        backgroundColor: "var(--tooltip-bg)",
        borderColor: "var(--tooltip-border)",
        boxShadow: "var(--tooltip-shadow)",
      }}
      className="fixed z-[70] max-h-60 min-w-[250px] max-w-[360px] overflow-y-auto rounded-md border p-1 backdrop-blur-sm"
    >
      {suggestions.map((suggestion, index) => {
        const isActive = index === activeIndex;
        const isDisabled = suggestion.kind === "disabled";

        return (
          <div
            key={`${suggestion.kind}:${suggestion.name}`}
            id={`${id}-option-${index}`}
            role="option"
            aria-selected={isActive}
            data-suggestion-index={index}
            onMouseDown={(event) => {
              event.preventDefault();
              onSelect(suggestion);
            }}
            onMouseEnter={() => onHoverIndex(index)}
            className={`cursor-pointer rounded px-2 py-1.5 transition-colors ${
              isActive
                ? "bg-elevated ring-1 ring-inset ring-blue-500/35"
                : "hover:bg-hover/60"
            } ${isDisabled ? "opacity-65" : ""}`}
          >
            <div className="flex items-center justify-between gap-2">
              <code
                className={`truncate font-mono text-[11px] font-semibold ${getSuggestionNameClasses(
                  suggestion.kind
                )}`}
              >
                {`{{${suggestion.name}}}`}
              </code>
              {suggestion.badgeLabel && (
                <span
                  className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none ${getSuggestionBadgeClasses(
                    suggestion.kind
                  )}`}
                >
                  {suggestion.badgeLabel}
                </span>
              )}
            </div>
            <div
              className={`mt-0.5 truncate text-[11px] leading-snug ${
                suggestion.kind === "dynamic"
                  ? "text-ink-secondary"
                  : suggestion.isEmptyValue
                    ? "italic text-ink-faint"
                    : "font-mono text-ink-muted"
              }`}
            >
              {suggestion.preview}
            </div>
          </div>
        );
      })}
    </div>,
    document.body
  );
}
