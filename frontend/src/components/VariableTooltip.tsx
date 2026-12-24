import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  formatVariablePreview,
  type VariableResolutionInfo,
  type VariableResolutionStatus,
} from "../utils/interpolation";

export interface VariableTooltipAnchor {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface VariableTooltipProps {
  resolution: VariableResolutionInfo;
  anchor: VariableTooltipAnchor;
}

const VIEWPORT_PADDING = 10;
const TOOLTIP_GAP = 6;
const MAX_PREVIEW_CHARS = 240;

function getStatusBadgeClasses(status: VariableResolutionStatus): string {
  switch (status) {
    case "resolved":
      return "border-[var(--var-resolved-ring)] bg-[var(--var-resolved-badge-bg)] text-[var(--var-resolved-fg)]";
    case "dynamic":
      return "border-[var(--var-dynamic-ring)] bg-[var(--var-dynamic-badge-bg)] text-[var(--var-dynamic-fg)]";
    case "unresolved":
      return "border-[var(--var-unresolved-ring)] bg-[var(--var-unresolved-badge-bg)] text-[var(--var-unresolved-fg)]";
  }
}

function getStatusNameClasses(status: VariableResolutionStatus): string {
  switch (status) {
    case "resolved":
      return "text-[var(--var-resolved-fg)]";
    case "dynamic":
      return "text-[var(--var-dynamic-fg)]";
    case "unresolved":
      return "text-[var(--var-unresolved-fg)]";
  }
}

export function VariableTooltip({ resolution, anchor }: VariableTooltipProps) {
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{
    left: number;
    top: number;
    ready: boolean;
  }>({
    left: anchor.left,
    top: anchor.top,
    ready: false,
  });

  const preview = formatVariablePreview(resolution);
  const isTruncated =
    resolution.status === "resolved" &&
    !preview.isEmptyValue &&
    preview.bodyText.length > MAX_PREVIEW_CHARS;
  const displayBody = isTruncated
    ? `${preview.bodyText.slice(0, MAX_PREVIEW_CHARS)}…`
    : preview.bodyText;

  useLayoutEffect(() => {
    const el = tooltipRef.current;
    if (!el) {
      return;
    }

    const rect = el.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    const anchorCenterX = (anchor.left + anchor.right) / 2;
    const desiredLeft = anchorCenterX - rect.width / 2;
    const clampedLeft = Math.max(
      VIEWPORT_PADDING,
      Math.min(desiredLeft, viewportWidth - rect.width - VIEWPORT_PADDING)
    );

    const aboveTop = anchor.top - rect.height - TOOLTIP_GAP;
    const belowTop = anchor.bottom + TOOLTIP_GAP;
    const fitsAbove = aboveTop >= VIEWPORT_PADDING;
    const fitsBelow = belowTop + rect.height <= viewportHeight - VIEWPORT_PADDING;

    const chosenTop = fitsAbove
      ? aboveTop
      : fitsBelow
        ? belowTop
        : Math.max(
            VIEWPORT_PADDING,
            Math.min(aboveTop, viewportHeight - rect.height - VIEWPORT_PADDING)
          );

    setPosition({
      left: clampedLeft,
      top: chosenTop,
      ready: true,
    });
  }, [
    anchor.left,
    anchor.right,
    anchor.top,
    anchor.bottom,
    resolution.name,
    resolution.status,
    resolution.value,
    resolution.reason,
  ]);

  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      ref={tooltipRef}
      role="tooltip"
      style={{
        left: `${position.left}px`,
        top: `${position.top}px`,
        opacity: position.ready ? 1 : 0,
        backgroundColor: "var(--tooltip-bg)",
        borderColor: "var(--tooltip-border)",
        boxShadow: "var(--tooltip-shadow)",
      }}
      className="pointer-events-none fixed z-[60] max-w-xs rounded-md border px-2.5 py-2 text-xs backdrop-blur-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <code
          className={`truncate font-mono text-[11px] font-semibold ${getStatusNameClasses(
            resolution.status
          )}`}
        >
          {`{{${resolution.name}}}`}
        </code>
        <span
          className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none ${getStatusBadgeClasses(
            resolution.status
          )}`}
        >
          {preview.badgeLabel}
        </span>
      </div>
      <div
        className={`mt-1.5 break-all text-[11px] leading-relaxed ${
          resolution.status === "resolved"
            ? preview.isMuted
              ? "italic text-ink-muted"
              : "font-mono text-ink"
            : resolution.status === "dynamic"
              ? "text-ink-secondary"
              : "text-[var(--var-unresolved-body)]"
        }`}
      >
        {displayBody}
        {isTruncated && (
          <span className="ml-1 font-sans text-[10px] text-ink-muted">
            ({preview.bodyText.length} chars)
          </span>
        )}
      </div>
    </div>,
    document.body
  );
}
