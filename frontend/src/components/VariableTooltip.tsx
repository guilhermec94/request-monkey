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
      return "border-emerald-500/35 bg-emerald-500/15 text-emerald-300";
    case "dynamic":
      return "border-sky-500/35 bg-sky-500/15 text-sky-300";
    case "unresolved":
      return "border-amber-500/40 bg-amber-500/15 text-amber-300";
  }
}

function getStatusNameClasses(status: VariableResolutionStatus): string {
  switch (status) {
    case "resolved":
      return "text-emerald-300";
    case "dynamic":
      return "text-sky-300";
    case "unresolved":
      return "text-amber-300";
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
      }}
      className="pointer-events-none fixed z-50 max-w-xs rounded-md border border-slate-700 bg-slate-900/95 px-2.5 py-2 text-xs shadow-xl backdrop-blur-sm"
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
              ? "italic text-slate-400"
              : "font-mono text-slate-100"
            : resolution.status === "dynamic"
              ? "text-slate-300"
              : "text-amber-200/90"
        }`}
      >
        {displayBody}
        {isTruncated && (
          <span className="ml-1 font-sans text-[10px] text-slate-400">
            ({preview.bodyText.length} chars)
          </span>
        )}
      </div>
    </div>,
    document.body
  );
}
