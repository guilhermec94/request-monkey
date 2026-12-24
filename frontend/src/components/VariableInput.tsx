import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  findVariableTokenAtOffset,
  tokenizeVariables,
  type VariableResolutionContext,
  type VariableResolutionInfo,
  type VariableResolutionStatus,
} from "../utils/interpolation";
import {
  VariableTooltip,
  type VariableTooltipAnchor,
} from "./VariableTooltip";

export type VariableInputVariant = "url" | "field" | "cell";

interface VariableInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  variableContext?: VariableResolutionContext | null;
  variant?: VariableInputVariant;
  placeholder?: string;
  ariaLabel?: string;
  autoComplete?: string;
  masked?: boolean;
  disabledStyle?: boolean;
  strikethrough?: boolean;
  containerClassName?: string;
}

interface ActivePreview {
  resolution: VariableResolutionInfo;
  anchor: VariableTooltipAnchor;
}

function getTokenClasses(
  status: VariableResolutionStatus,
  disabledStyle: boolean
): string {
  const opacity = disabledStyle ? "opacity-60" : "";
  switch (status) {
    case "resolved":
      return `rounded-[3px] bg-[var(--var-resolved-bg)] text-[var(--var-resolved-fg)] shadow-[inset_0_0_0_1px_var(--var-resolved-ring)] ${opacity}`;
    case "dynamic":
      return `rounded-[3px] bg-[var(--var-dynamic-bg)] text-[var(--var-dynamic-fg)] shadow-[inset_0_0_0_1px_var(--var-dynamic-ring)] ${opacity}`;
    case "unresolved":
      return `rounded-[3px] bg-[var(--var-unresolved-bg)] text-[var(--var-unresolved-fg)] shadow-[inset_0_0_0_1px_var(--var-unresolved-ring)] ${opacity}`;
  }
}

function getVariantWrapperClasses(variant: VariableInputVariant): string {
  switch (variant) {
    case "url":
      return "rounded border border-line-strong bg-input focus-within:border-blue-500";
    case "field":
      return "rounded border border-line-strong bg-input focus-within:border-blue-500";
    case "cell":
      return "rounded bg-transparent focus-within:bg-input focus-within:ring-1 focus-within:ring-blue-500/70";
  }
}

function getVariantTextMetricClasses(variant: VariableInputVariant): string {
  switch (variant) {
    case "url":
      return "px-3 py-1.5 font-mono text-sm leading-5";
    case "field":
      return "px-3 py-1.5 font-mono text-xs leading-4";
    case "cell":
      return "px-1.5 py-1 font-mono text-xs leading-4";
  }
}

function getVariantPlaceholderClasses(variant: VariableInputVariant): string {
  switch (variant) {
    case "url":
    case "field":
      return "placeholder:text-ink-muted";
    case "cell":
      return "placeholder:text-ink-faint";
  }
}

export function VariableInput({
  id,
  value,
  onChange,
  variableContext,
  variant = "field",
  placeholder,
  ariaLabel,
  autoComplete,
  masked = false,
  disabledStyle = false,
  strikethrough = false,
  containerClassName = "",
}: VariableInputProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const backdropInnerRef = useRef<HTMLSpanElement | null>(null);

  const [hoveredPreview, setHoveredPreview] = useState<ActivePreview | null>(
    null
  );
  const [focusedPreview, setFocusedPreview] = useState<ActivePreview | null>(
    null
  );

  const tokens = useMemo(() => {
    if (masked) {
      return [];
    }
    return tokenizeVariables(value, variableContext);
  }, [masked, value, variableContext]);

  const hasVariables = useMemo(
    () => !masked && tokens.some((token) => token.type === "variable"),
    [masked, tokens]
  );

  const syncScroll = useCallback(() => {
    const input = inputRef.current;
    const inner = backdropInnerRef.current;
    if (!input || !inner) {
      return;
    }
    inner.style.transform = `translate3d(${-input.scrollLeft}px, 0, 0)`;
  }, []);

  useLayoutEffect(() => {
    syncScroll();
  }, [value, hasVariables, syncScroll]);

  const getTokenAnchor = useCallback(
    (tokenIndex: number): VariableTooltipAnchor | null => {
      const wrapper = wrapperRef.current;
      const inner = backdropInnerRef.current;
      if (!wrapper || !inner) {
        return null;
      }
      const span = inner.querySelector<HTMLElement>(
        `[data-var-index="${tokenIndex}"]`
      );
      if (!span) {
        return null;
      }
      const wrapperRect = wrapper.getBoundingClientRect();
      const spanRect = span.getBoundingClientRect();
      if (
        spanRect.right < wrapperRect.left ||
        spanRect.left > wrapperRect.right
      ) {
        return null;
      }
      return {
        left: Math.max(spanRect.left, wrapperRect.left),
        right: Math.min(spanRect.right, wrapperRect.right),
        top: spanRect.top,
        bottom: spanRect.bottom,
      };
    },
    []
  );

  const updateFocusedPreview = useCallback(() => {
    if (!hasVariables) {
      setFocusedPreview(null);
      return;
    }
    const input = inputRef.current;
    if (!input || document.activeElement !== input) {
      setFocusedPreview(null);
      return;
    }
    const start = input.selectionStart;
    const end = input.selectionEnd;
    if (start === null || end === null || start !== end) {
      setFocusedPreview(null);
      return;
    }

    const token = findVariableTokenAtOffset(tokens, start, false);
    if (!token) {
      setFocusedPreview(null);
      return;
    }

    const tokenIndex = tokens.indexOf(token);
    if (tokenIndex < 0) {
      setFocusedPreview(null);
      return;
    }

    syncScroll();
    const anchor = getTokenAnchor(tokenIndex);
    if (!anchor) {
      setFocusedPreview(null);
      return;
    }
    setFocusedPreview({ resolution: token.resolution, anchor });
  }, [hasVariables, tokens, syncScroll, getTokenAnchor]);

  useEffect(() => {
    if (!hasVariables) {
      setHoveredPreview(null);
      setFocusedPreview(null);
      return;
    }
    updateFocusedPreview();
  }, [hasVariables, tokens, updateFocusedPreview]);

  useEffect(() => {
    if (!hoveredPreview && !focusedPreview) {
      return;
    }
    function handleViewportChange() {
      setHoveredPreview(null);
      setFocusedPreview(null);
    }
    window.addEventListener("scroll", handleViewportChange, true);
    window.addEventListener("resize", handleViewportChange);
    return () => {
      window.removeEventListener("scroll", handleViewportChange, true);
      window.removeEventListener("resize", handleViewportChange);
    };
  }, [hoveredPreview, focusedPreview]);

  function handleMouseMove(event: ReactMouseEvent<HTMLInputElement>) {
    if (!hasVariables || event.buttons !== 0) {
      if (hoveredPreview !== null) {
        setHoveredPreview(null);
      }
      return;
    }

    const wrapper = wrapperRef.current;
    const inner = backdropInnerRef.current;
    if (!wrapper || !inner) {
      return;
    }

    syncScroll();
    const wrapperRect = wrapper.getBoundingClientRect();
    const spans = inner.querySelectorAll<HTMLElement>("[data-var-index]");
    const x = event.clientX;
    const y = event.clientY;

    for (let i = 0; i < spans.length; i += 1) {
      const span = spans[i];
      const rect = span.getBoundingClientRect();
      const visibleLeft = Math.max(rect.left, wrapperRect.left);
      const visibleRight = Math.min(rect.right, wrapperRect.right);
      if (
        visibleLeft <= visibleRight &&
        x >= visibleLeft &&
        x <= visibleRight &&
        y >= wrapperRect.top &&
        y <= wrapperRect.bottom
      ) {
        const indexAttr = span.dataset.varIndex;
        const tokenIndex = indexAttr ? Number(indexAttr) : -1;
        const token = tokens[tokenIndex];
        if (token && token.type === "variable") {
          const nextAnchor: VariableTooltipAnchor = {
            left: visibleLeft,
            right: visibleRight,
            top: rect.top,
            bottom: rect.bottom,
          };
          setHoveredPreview((prev) => {
            if (
              prev &&
              prev.resolution === token.resolution &&
              prev.anchor.left === nextAnchor.left &&
              prev.anchor.right === nextAnchor.right &&
              prev.anchor.top === nextAnchor.top &&
              prev.anchor.bottom === nextAnchor.bottom
            ) {
              return prev;
            }
            return {
              resolution: token.resolution,
              anchor: nextAnchor,
            };
          });
          return;
        }
      }
    }

    if (hoveredPreview !== null) {
      setHoveredPreview(null);
    }
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setHoveredPreview(null);
      setFocusedPreview(null);
    }
  }

  const metricClasses = getVariantTextMetricClasses(variant);
  const wrapperClasses = getVariantWrapperClasses(variant);
  const placeholderClasses = getVariantPlaceholderClasses(variant);
  const baseTextClasses = disabledStyle
    ? strikethrough
      ? "text-ink-faint line-through"
      : "text-ink-faint"
    : "text-ink";

  if (masked) {
    return (
      <div
        className={`relative min-w-0 ${wrapperClasses} ${containerClassName}`}
      >
        <input
          id={id}
          ref={inputRef}
          type="password"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={ariaLabel}
          autoComplete={autoComplete}
          spellCheck={false}
          className={`block w-full border-0 bg-transparent ${metricClasses} ${baseTextClasses} ${placeholderClasses} focus:outline-none`}
        />
      </div>
    );
  }

  const activePreview = hoveredPreview ?? focusedPreview;

  return (
    <div
      ref={wrapperRef}
      className={`relative min-w-0 ${wrapperClasses} ${containerClassName}`}
    >
      {hasVariables && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 flex items-center overflow-hidden select-none [font-variant-ligatures:none] ${metricClasses} ${baseTextClasses}`}
        >
          <span
            ref={backdropInnerRef}
            className="inline-block whitespace-pre will-change-transform"
          >
            {tokens.map((token, index) =>
              token.type === "text" ? (
                <span key={index}>{token.raw}</span>
              ) : (
                <span
                  key={index}
                  data-var-index={index}
                  className={getTokenClasses(
                    token.resolution.status,
                    disabledStyle
                  )}
                >
                  {token.raw}
                </span>
              )
            )}
          </span>
        </div>
      )}

      <input
        id={id}
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          requestAnimationFrame(() => {
            syncScroll();
            updateFocusedPreview();
          });
        }}
        onScroll={syncScroll}
        onFocus={() => {
          syncScroll();
          updateFocusedPreview();
        }}
        onBlur={() => {
          setFocusedPreview(null);
        }}
        onClick={() => {
          syncScroll();
          updateFocusedPreview();
        }}
        onSelect={() => {
          syncScroll();
          updateFocusedPreview();
        }}
        onKeyUp={() => {
          syncScroll();
          updateFocusedPreview();
        }}
        onKeyDown={handleKeyDown}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoveredPreview(null)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete={autoComplete}
        spellCheck={false}
        className={`relative z-10 block w-full border-0 bg-transparent [font-variant-ligatures:none] ${metricClasses} ${placeholderClasses} focus:outline-none ${
          hasVariables
            ? "text-transparent caret-ink selection:bg-blue-500/35 selection:text-transparent"
            : baseTextClasses
        }`}
      />

      {activePreview && (
        <VariableTooltip
          resolution={activePreview.resolution}
          anchor={activePreview.anchor}
        />
      )}
    </div>
  );
}
