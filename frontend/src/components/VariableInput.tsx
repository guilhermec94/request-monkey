import {
  useCallback,
  useEffect,
  useId,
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
  applyVariableSuggestion,
  buildVariableSuggestions,
  detectVariableTrigger,
  filterVariableSuggestions,
  type VariableAutocompleteTrigger,
  type VariableSuggestion,
} from "../utils/variableAutocomplete";
import {
  VariableAutocompletePopover,
  type VariableAutocompleteAnchor,
} from "./VariableAutocompletePopover";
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

let measureCanvasContext: CanvasRenderingContext2D | null | undefined;

function measureInputPrefixWidth(
  input: HTMLInputElement,
  prefix: string
): number {
  if (prefix === "" || typeof document === "undefined") {
    return 0;
  }
  if (measureCanvasContext === undefined) {
    const canvas = document.createElement("canvas");
    measureCanvasContext = canvas.getContext("2d");
  }
  if (!measureCanvasContext) {
    return 0;
  }
  const styles = window.getComputedStyle(input);
  const font =
    styles.font && styles.font.trim() !== ""
      ? styles.font
      : `${styles.fontWeight} ${styles.fontSize} ${styles.fontFamily}`;
  measureCanvasContext.font = font;
  return measureCanvasContext.measureText(prefix).width;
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
  const popoverNodeRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  const [hoveredPreview, setHoveredPreview] = useState<ActivePreview | null>(
    null
  );
  const [focusedPreview, setFocusedPreview] = useState<ActivePreview | null>(
    null
  );
  const [autocompleteTrigger, setAutocompleteTrigger] =
    useState<VariableAutocompleteTrigger | null>(null);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(0);
  const [autocompleteAnchor, setAutocompleteAnchor] =
    useState<VariableAutocompleteAnchor | null>(null);

  const autocompleteEnabled = variableContext !== undefined;

  const allSuggestions = useMemo(() => {
    if (!autocompleteEnabled) {
      return [];
    }
    return buildVariableSuggestions(variableContext);
  }, [autocompleteEnabled, variableContext]);

  const filteredSuggestions = useMemo(() => {
    if (!autocompleteEnabled || !autocompleteTrigger) {
      return [];
    }
    return filterVariableSuggestions(allSuggestions, autocompleteTrigger.query);
  }, [autocompleteEnabled, autocompleteTrigger, allSuggestions]);

  const isAutocompleteOpen =
    autocompleteEnabled &&
    autocompleteTrigger !== null &&
    autocompleteAnchor !== null &&
    filteredSuggestions.length > 0;

  useEffect(() => {
    if (filteredSuggestions.length === 0) {
      setActiveSuggestionIndex(0);
      return;
    }
    setActiveSuggestionIndex((prev) =>
      prev >= filteredSuggestions.length ? 0 : prev
    );
  }, [filteredSuggestions.length]);

  const computeAutocompleteAnchor = useCallback(
    (
      input: HTMLInputElement,
      text: string,
      triggerStart: number
    ): VariableAutocompleteAnchor | null => {
      const wrapper = wrapperRef.current;
      if (!wrapper) {
        return null;
      }
      const wrapperRect = wrapper.getBoundingClientRect();
      const styles = window.getComputedStyle(input);
      const paddingLeft = Number.parseFloat(styles.paddingLeft) || 0;
      const prefix = masked
        ? "•".repeat(triggerStart)
        : text.slice(0, triggerStart);
      const measuredOffset =
        paddingLeft + measureInputPrefixWidth(input, prefix) - input.scrollLeft;
      const clampedLeft = Math.max(
        wrapperRect.left,
        Math.min(wrapperRect.left + measuredOffset, wrapperRect.right - 24)
      );
      return {
        left: clampedLeft,
        top: wrapperRect.top,
        bottom: wrapperRect.bottom,
      };
    },
    [masked]
  );

  const closeAutocomplete = useCallback(() => {
    setAutocompleteTrigger(null);
    setAutocompleteAnchor(null);
    setActiveSuggestionIndex(0);
  }, []);

  const updateAutocompleteAtCaret = useCallback(
    (
      input: HTMLInputElement,
      text: string,
      cursor: number | null,
      allowOpen: boolean
    ) => {
      if (!autocompleteEnabled) {
        return;
      }
      if (cursor === null) {
        closeAutocomplete();
        return;
      }
      const selectionEnd = input.selectionEnd;
      if (selectionEnd !== null && selectionEnd !== cursor) {
        closeAutocomplete();
        return;
      }

      const nextTrigger = detectVariableTrigger(text, cursor);
      if (!nextTrigger) {
        closeAutocomplete();
        return;
      }

      if (!allowOpen && autocompleteTrigger === null) {
        return;
      }

      const nextAnchor = computeAutocompleteAnchor(
        input,
        text,
        nextTrigger.start
      );
      if (!nextAnchor) {
        closeAutocomplete();
        return;
      }

      const triggerChanged =
        !autocompleteTrigger ||
        autocompleteTrigger.start !== nextTrigger.start ||
        autocompleteTrigger.query !== nextTrigger.query;
      if (triggerChanged) {
        setActiveSuggestionIndex(0);
      }
      setAutocompleteTrigger(nextTrigger);
      setAutocompleteAnchor(nextAnchor);
      setHoveredPreview(null);
      setFocusedPreview(null);
    },
    [
      autocompleteEnabled,
      autocompleteTrigger,
      closeAutocomplete,
      computeAutocompleteAnchor,
    ]
  );

  const acceptSuggestion = useCallback(
    (suggestion: VariableSuggestion) => {
      if (!autocompleteTrigger) {
        return;
      }
      const { value: nextValue, cursor: nextCursor } = applyVariableSuggestion(
        value,
        autocompleteTrigger,
        suggestion.name
      );
      closeAutocomplete();
      onChange(nextValue);

      requestAnimationFrame(() => {
        const input = inputRef.current;
        if (!input) {
          return;
        }
        input.focus();
        input.setSelectionRange(nextCursor, nextCursor);
        const inner = backdropInnerRef.current;
        if (inner) {
          inner.style.transform = `translate3d(${-input.scrollLeft}px, 0, 0)`;
        }
      });
    },
    [autocompleteTrigger, closeAutocomplete, onChange, value]
  );

  useEffect(() => {
    if (!autocompleteTrigger) {
      return;
    }
    function handleViewportChange(event: Event) {
      if (
        event.type === "scroll" &&
        popoverNodeRef.current &&
        event.target instanceof Node &&
        popoverNodeRef.current.contains(event.target)
      ) {
        return;
      }
      closeAutocomplete();
    }
    window.addEventListener("scroll", handleViewportChange, true);
    window.addEventListener("resize", handleViewportChange);
    return () => {
      window.removeEventListener("scroll", handleViewportChange, true);
      window.removeEventListener("resize", handleViewportChange);
    };
  }, [autocompleteTrigger, closeAutocomplete]);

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
    if (isAutocompleteOpen) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveSuggestionIndex((prev) =>
          (prev + 1) % filteredSuggestions.length
        );
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveSuggestionIndex((prev) =>
          (prev - 1 + filteredSuggestions.length) % filteredSuggestions.length
        );
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        const chosen = filteredSuggestions[activeSuggestionIndex];
        if (chosen) {
          event.preventDefault();
          event.stopPropagation();
          acceptSuggestion(chosen);
          return;
        }
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeAutocomplete();
        setHoveredPreview(null);
        setFocusedPreview(null);
        return;
      }
    } else if (autocompleteTrigger !== null && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAutocomplete();
      setHoveredPreview(null);
      setFocusedPreview(null);
      return;
    }

    if (
      autocompleteEnabled &&
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.shiftKey &&
      (event.code === "Space" || event.key === " ")
    ) {
      const input = inputRef.current;
      if (input && input.selectionStart !== null) {
        const trigger = detectVariableTrigger(
          input.value,
          input.selectionStart
        );
        if (trigger) {
          event.preventDefault();
          updateAutocompleteAtCaret(
            input,
            input.value,
            input.selectionStart,
            true
          );
          return;
        }
      }
    }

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

  const activeDescendantId = isAutocompleteOpen
    ? `${listboxId}-option-${activeSuggestionIndex}`
    : undefined;

  if (masked) {
    return (
      <div
        ref={wrapperRef}
        className={`relative min-w-0 ${wrapperClasses} ${containerClassName}`}
      >
        <input
          id={id}
          ref={inputRef}
          type="password"
          value={value}
          onChange={(e) => {
            const nextValue = e.target.value;
            const nextCursor = e.target.selectionStart ?? nextValue.length;
            onChange(nextValue);
            updateAutocompleteAtCaret(e.target, nextValue, nextCursor, true);
          }}
          onBlur={closeAutocomplete}
          onClick={(e) => {
            if (autocompleteTrigger !== null) {
              updateAutocompleteAtCaret(
                e.currentTarget,
                e.currentTarget.value,
                e.currentTarget.selectionStart,
                false
              );
            }
          }}
          onKeyUp={(e) => {
            if (
              autocompleteTrigger !== null &&
              e.key !== "ArrowDown" &&
              e.key !== "ArrowUp" &&
              e.key !== "Enter" &&
              e.key !== "Tab" &&
              e.key !== "Escape"
            ) {
              updateAutocompleteAtCaret(
                e.currentTarget,
                e.currentTarget.value,
                e.currentTarget.selectionStart,
                false
              );
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label={ariaLabel}
          aria-expanded={isAutocompleteOpen ? true : undefined}
          aria-controls={isAutocompleteOpen ? listboxId : undefined}
          aria-activedescendant={activeDescendantId}
          aria-autocomplete={autocompleteEnabled ? "list" : undefined}
          autoComplete={autoComplete}
          spellCheck={false}
          className={`block w-full border-0 bg-transparent ${metricClasses} ${baseTextClasses} ${placeholderClasses} focus:outline-none`}
        />

        {isAutocompleteOpen && autocompleteAnchor && (
          <VariableAutocompletePopover
            id={listboxId}
            suggestions={filteredSuggestions}
            activeIndex={activeSuggestionIndex}
            anchor={autocompleteAnchor}
            onSelect={acceptSuggestion}
            onHoverIndex={setActiveSuggestionIndex}
            popoverRef={(node) => {
              popoverNodeRef.current = node;
            }}
          />
        )}
      </div>
    );
  }

  const activePreview = isAutocompleteOpen
    ? null
    : hoveredPreview ?? focusedPreview;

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
          const inputEl = e.target;
          const nextValue = inputEl.value;
          const nextCursor = inputEl.selectionStart ?? nextValue.length;
          onChange(nextValue);
          updateAutocompleteAtCaret(inputEl, nextValue, nextCursor, true);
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
          closeAutocomplete();
        }}
        onClick={(e) => {
          syncScroll();
          if (autocompleteTrigger !== null) {
            updateAutocompleteAtCaret(
              e.currentTarget,
              e.currentTarget.value,
              e.currentTarget.selectionStart,
              false
            );
          }
          updateFocusedPreview();
        }}
        onSelect={(e) => {
          syncScroll();
          if (autocompleteTrigger !== null) {
            updateAutocompleteAtCaret(
              e.currentTarget,
              e.currentTarget.value,
              e.currentTarget.selectionStart,
              false
            );
          }
          updateFocusedPreview();
        }}
        onKeyUp={(e) => {
          syncScroll();
          if (
            autocompleteTrigger !== null &&
            e.key !== "ArrowDown" &&
            e.key !== "ArrowUp" &&
            e.key !== "Enter" &&
            e.key !== "Tab" &&
            e.key !== "Escape"
          ) {
            updateAutocompleteAtCaret(
              e.currentTarget,
              e.currentTarget.value,
              e.currentTarget.selectionStart,
              false
            );
          }
          updateFocusedPreview();
        }}
        onKeyDown={handleKeyDown}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoveredPreview(null)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-expanded={isAutocompleteOpen ? true : undefined}
        aria-controls={isAutocompleteOpen ? listboxId : undefined}
        aria-activedescendant={activeDescendantId}
        aria-autocomplete={autocompleteEnabled ? "list" : undefined}
        autoComplete={autoComplete}
        spellCheck={false}
        className={`relative z-10 block w-full border-0 bg-transparent [font-variant-ligatures:none] ${metricClasses} ${placeholderClasses} focus:outline-none ${
          hasVariables
            ? "text-transparent caret-ink selection:bg-blue-500/35 selection:text-transparent"
            : baseTextClasses
        }`}
      />

      {isAutocompleteOpen && autocompleteAnchor && (
        <VariableAutocompletePopover
          id={listboxId}
          suggestions={filteredSuggestions}
          activeIndex={activeSuggestionIndex}
          anchor={autocompleteAnchor}
          onSelect={acceptSuggestion}
          onHoverIndex={setActiveSuggestionIndex}
          popoverRef={(node) => {
            popoverNodeRef.current = node;
          }}
        />
      )}

      {activePreview && (
        <VariableTooltip
          resolution={activePreview.resolution}
          anchor={activePreview.anchor}
        />
      )}
    </div>
  );
}
