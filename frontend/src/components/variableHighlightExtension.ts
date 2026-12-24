import { completionStatus } from "@codemirror/autocomplete";
import {
  RangeSetBuilder,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  hoverTooltip,
  showTooltip,
  type DecorationSet,
  type Tooltip,
  type ViewUpdate,
} from "@codemirror/view";
import {
  findVariableTokenAtOffset,
  formatVariablePreview,
  tokenizeVariables,
  type VariableResolutionContext,
  type VariableResolutionInfo,
  type VariableResolutionStatus,
} from "../utils/interpolation";

const MAX_PREVIEW_CHARS = 240;

const resolvedMark = Decoration.mark({ class: "cm-var-token cm-var-resolved" });
const dynamicMark = Decoration.mark({ class: "cm-var-token cm-var-dynamic" });
const unresolvedMark = Decoration.mark({
  class: "cm-var-token cm-var-unresolved",
});

function getMarkForStatus(status: VariableResolutionStatus): Decoration {
  switch (status) {
    case "resolved":
      return resolvedMark;
    case "dynamic":
      return dynamicMark;
    case "unresolved":
      return unresolvedMark;
  }
}

function buildVisibleDecorations(
  view: EditorView,
  context: VariableResolutionContext | null
): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const doc = view.state.doc;
  let lastProcessedTo = -1;

  for (const range of view.visibleRanges) {
    const startLine = doc.lineAt(range.from);
    const endLine = doc.lineAt(range.to);
    const sliceFrom = Math.max(startLine.from, lastProcessedTo);
    const sliceTo = endLine.to;

    if (sliceFrom >= sliceTo) {
      continue;
    }

    const text = doc.sliceString(sliceFrom, sliceTo);
    if (text.includes("{{")) {
      const tokens = tokenizeVariables(text, context);
      for (const token of tokens) {
        if (token.type !== "variable") {
          continue;
        }
        builder.add(
          sliceFrom + token.start,
          sliceFrom + token.end,
          getMarkForStatus(token.resolution.status)
        );
      }
    }

    lastProcessedTo = sliceTo;
  }

  return builder.finish();
}

function createVariableTooltipDOM(
  resolution: VariableResolutionInfo
): HTMLElement {
  const preview = formatVariablePreview(resolution);
  const isTruncated =
    resolution.status === "resolved" &&
    !preview.isEmptyValue &&
    preview.bodyText.length > MAX_PREVIEW_CHARS;
  const displayBody = isTruncated
    ? `${preview.bodyText.slice(0, MAX_PREVIEW_CHARS)}…`
    : preview.bodyText;

  const container = document.createElement("div");
  container.className = `cm-var-tooltip cm-var-tooltip-${resolution.status}`;
  container.setAttribute("role", "tooltip");

  const header = document.createElement("div");
  header.className = "cm-var-tooltip-header";

  const nameEl = document.createElement("code");
  nameEl.className = "cm-var-tooltip-name";
  nameEl.textContent = `{{${resolution.name}}}`;

  const badgeEl = document.createElement("span");
  badgeEl.className = "cm-var-tooltip-badge";
  badgeEl.textContent = preview.badgeLabel;

  header.appendChild(nameEl);
  header.appendChild(badgeEl);
  container.appendChild(header);

  const bodyEl = document.createElement("div");
  bodyEl.className = "cm-var-tooltip-body";
  if (resolution.status === "resolved" && !preview.isMuted) {
    bodyEl.classList.add("cm-var-tooltip-mono");
  }
  if (preview.isMuted) {
    bodyEl.classList.add("cm-var-tooltip-muted");
  }
  bodyEl.textContent = displayBody;

  if (isTruncated) {
    const countEl = document.createElement("span");
    countEl.className = "cm-var-tooltip-count";
    countEl.textContent = ` (${preview.bodyText.length} chars)`;
    bodyEl.appendChild(countEl);
  }

  container.appendChild(bodyEl);
  return container;
}

function findVariableTooltipInState(
  state: EditorState,
  pos: number,
  context: VariableResolutionContext | null,
  mode: "hover" | "caret"
): Tooltip | null {
  const line = state.doc.lineAt(pos);
  if (!line.text.includes("{{")) {
    return null;
  }

  const offset = pos - line.from;
  const tokens = tokenizeVariables(line.text, context);
  let matched: Extract<(typeof tokens)[number], { type: "variable" }> | null =
    null;

  if (mode === "caret") {
    matched = findVariableTokenAtOffset(tokens, offset, false);
  } else {
    for (const token of tokens) {
      if (
        token.type === "variable" &&
        offset >= token.start &&
        offset < token.end
      ) {
        matched = token;
        break;
      }
    }
  }

  if (!matched) {
    return null;
  }

  const resolution = matched.resolution;
  return {
    pos: line.from + matched.start,
    end: line.from + matched.end,
    above: true,
    create() {
      return {
        dom: createVariableTooltipDOM(resolution),
      };
    },
  };
}

const setEditorFocused = StateEffect.define<boolean>();
const dismissCaretPreview = StateEffect.define<void>();

const variableHighlightTheme = EditorView.theme({
  ".cm-var-token": {
    borderRadius: "3px",
  },
  ".cm-var-resolved": {
    backgroundColor: "var(--var-resolved-bg)",
    boxShadow: "inset 0 0 0 1px var(--var-resolved-ring)",
  },
  ".cm-var-resolved, .cm-var-resolved span": {
    color: "var(--var-resolved-fg) !important",
  },
  ".cm-var-dynamic": {
    backgroundColor: "var(--var-dynamic-bg)",
    boxShadow: "inset 0 0 0 1px var(--var-dynamic-ring)",
  },
  ".cm-var-dynamic, .cm-var-dynamic span": {
    color: "var(--var-dynamic-fg) !important",
  },
  ".cm-var-unresolved": {
    backgroundColor: "var(--var-unresolved-bg)",
    boxShadow: "inset 0 0 0 1px var(--var-unresolved-ring)",
  },
  ".cm-var-unresolved, .cm-var-unresolved span": {
    color: "var(--var-unresolved-fg) !important",
  },
  ".cm-tooltip:has(.cm-var-tooltip)": {
    border: "none",
    backgroundColor: "transparent",
    pointerEvents: "none",
  },
  ".cm-var-tooltip": {
    maxWidth: "20rem",
    borderRadius: "6px",
    border: "1px solid var(--tooltip-border)",
    backgroundColor: "var(--tooltip-bg)",
    padding: "8px 10px",
    fontSize: "12px",
    color: "var(--text-primary)",
    boxShadow: "var(--tooltip-shadow)",
    fontFamily:
      'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    pointerEvents: "none",
  },
  ".cm-var-tooltip-header": {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
  },
  ".cm-var-tooltip-name": {
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    fontSize: "11px",
    fontWeight: "600",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  ".cm-var-tooltip-resolved .cm-var-tooltip-name": {
    color: "var(--var-resolved-fg)",
  },
  ".cm-var-tooltip-dynamic .cm-var-tooltip-name": {
    color: "var(--var-dynamic-fg)",
  },
  ".cm-var-tooltip-unresolved .cm-var-tooltip-name": {
    color: "var(--var-unresolved-fg)",
  },
  ".cm-var-tooltip-badge": {
    flexShrink: "0",
    borderRadius: "4px",
    padding: "2px 6px",
    fontSize: "10px",
    fontWeight: "500",
    lineHeight: "1",
  },
  ".cm-var-tooltip-resolved .cm-var-tooltip-badge": {
    border: "1px solid var(--var-resolved-ring)",
    backgroundColor: "var(--var-resolved-badge-bg)",
    color: "var(--var-resolved-fg)",
  },
  ".cm-var-tooltip-dynamic .cm-var-tooltip-badge": {
    border: "1px solid var(--var-dynamic-ring)",
    backgroundColor: "var(--var-dynamic-badge-bg)",
    color: "var(--var-dynamic-fg)",
  },
  ".cm-var-tooltip-unresolved .cm-var-tooltip-badge": {
    border: "1px solid var(--var-unresolved-ring)",
    backgroundColor: "var(--var-unresolved-badge-bg)",
    color: "var(--var-unresolved-fg)",
  },
  ".cm-var-tooltip-body": {
    marginTop: "6px",
    fontSize: "11px",
    lineHeight: "1.5",
    wordBreak: "break-all",
  },
  ".cm-var-tooltip-dynamic .cm-var-tooltip-body": {
    color: "var(--text-secondary)",
  },
  ".cm-var-tooltip-unresolved .cm-var-tooltip-body": {
    color: "var(--var-unresolved-body)",
  },
  ".cm-var-tooltip-mono": {
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    color: "var(--text-primary)",
  },
  ".cm-var-tooltip-muted": {
    fontStyle: "italic",
    color: "var(--text-muted)",
  },
  ".cm-var-tooltip-count": {
    color: "var(--text-muted)",
    fontSize: "10px",
    fontFamily:
      'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
});

export function createVariableHighlightExtension(
  context: VariableResolutionContext | null
): Extension {
  const decoratorPlugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildVisibleDecorations(view, context);
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildVisibleDecorations(update.view, context);
        }
      }
    },
    {
      decorations: (plugin) => plugin.decorations,
    }
  );

  const hoverExtension = hoverTooltip(
    (view, pos) => {
      if (completionStatus(view.state) !== null) {
        return null;
      }
      const tooltip = findVariableTooltipInState(
        view.state,
        pos,
        context,
        "hover"
      );
      if (!tooltip) {
        return null;
      }
      const activeCaretTooltip = view.state.field(caretTooltipField, false)?.tooltip;
      if (activeCaretTooltip && activeCaretTooltip.pos === tooltip.pos) {
        return null;
      }
      return tooltip;
    },
    { hoverTime: 180 }
  );

  interface CaretTooltipState {
    focused: boolean;
    dismissed: boolean;
    tooltip: Tooltip | null;
  }

  const caretTooltipField = StateField.define<CaretTooltipState>({
    create() {
      return { focused: false, dismissed: false, tooltip: null };
    },
    update(value, tr) {
      let focused = value.focused;
      let dismissed = value.dismissed;
      let stateChanged = false;

      for (const effect of tr.effects) {
        if (effect.is(setEditorFocused)) {
          focused = effect.value;
          dismissed = false;
          stateChanged = true;
        } else if (effect.is(dismissCaretPreview)) {
          dismissed = true;
          stateChanged = true;
        }
      }

      if (tr.selection || tr.docChanged) {
        if (dismissed) {
          dismissed = false;
          stateChanged = true;
        }
      }

      if (!focused || dismissed || completionStatus(tr.state) !== null) {
        return value.tooltip === null && !stateChanged
          ? value
          : { focused, dismissed, tooltip: null };
      }

      if (!stateChanged && !tr.docChanged && !tr.selection) {
        return value;
      }

      const sel = tr.state.selection.main;
      if (!sel.empty) {
        return { focused: true, dismissed: false, tooltip: null };
      }

      return {
        focused: true,
        dismissed: false,
        tooltip: findVariableTooltipInState(
          tr.state,
          sel.head,
          context,
          "caret"
        ),
      };
    },
    provide: (field) =>
      showTooltip.from(field, (state) => state.tooltip),
  });

  const caretEventHandlers = EditorView.domEventHandlers({
    focus(_event, view) {
      view.dispatch({ effects: setEditorFocused.of(true) });
    },
    blur(_event, view) {
      view.dispatch({ effects: setEditorFocused.of(false) });
    },
    keydown(event, view) {
      if (event.key === "Escape") {
        view.dispatch({ effects: dismissCaretPreview.of(undefined) });
      }
    },
  });

  return [
    variableHighlightTheme,
    decoratorPlugin,
    hoverExtension,
    caretTooltipField,
    caretEventHandlers,
  ];
}
