import {
  acceptCompletion,
  autocompletion,
  pickedCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import type { VariableResolutionContext } from "../utils/interpolation";
import {
  buildVariableSuggestions,
  detectVariableTrigger,
  filterVariableSuggestions,
  type VariableSuggestion,
} from "../utils/variableAutocomplete";

interface VariableCompletion extends Completion {
  suggestion: VariableSuggestion;
}

function isVariableCompletion(
  completion: Completion
): completion is VariableCompletion {
  return "suggestion" in completion;
}

function toCodeMirrorCompletion(
  suggestion: VariableSuggestion
): VariableCompletion {
  return {
    label: `{{${suggestion.name}}}`,
    type: suggestion.kind,
    suggestion,
    apply(view, completion, from, to) {
      const hasClosingBraces = view.state.doc.sliceString(to, to + 2) === "}}";
      const replaceTo = hasClosingBraces ? to + 2 : to;
      const inserted = `{{${suggestion.name}}}`;
      const nextCursor = from + inserted.length;
      view.dispatch({
        changes: { from, to: replaceTo, insert: inserted },
        selection: { anchor: nextCursor, head: nextCursor },
        annotations: pickedCompletion.of(completion),
      });
    },
  };
}

const variableAutocompleteTheme = EditorView.theme({
  ".cm-tooltip.cm-tooltip-autocomplete.cm-var-ac-tooltip": {
    borderRadius: "6px",
    border: "1px solid var(--tooltip-border)",
    backgroundColor: "var(--tooltip-bg)",
    boxShadow: "var(--tooltip-shadow)",
    padding: "4px",
    minWidth: "250px",
    maxWidth: "360px",
    overflow: "hidden",
    fontFamily:
      'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  ".cm-tooltip.cm-tooltip-autocomplete.cm-var-ac-tooltip > ul": {
    maxHeight: "240px",
    overflowY: "auto",
    fontFamily: "inherit",
  },
  ".cm-tooltip.cm-tooltip-autocomplete.cm-var-ac-tooltip > ul > li.cm-var-ac-option":
    {
      display: "grid",
      gridTemplateColumns: "minmax(0, 1fr) auto",
      columnGap: "8px",
      rowGap: "2px",
      alignItems: "center",
      borderRadius: "4px",
      padding: "6px 8px",
      color: "var(--text-primary)",
      lineHeight: "1.35",
      cursor: "pointer",
    },
  ".cm-tooltip.cm-tooltip-autocomplete.cm-var-ac-tooltip > ul > li.cm-var-ac-option:hover":
    {
      backgroundColor: "var(--bg-hover)",
    },
  ".cm-tooltip.cm-tooltip-autocomplete.cm-var-ac-tooltip > ul > li.cm-var-ac-option[aria-selected]":
    {
      backgroundColor: "var(--bg-elevated)",
      color: "var(--text-primary)",
      boxShadow: "inset 0 0 0 1px rgba(59, 130, 246, 0.35)",
    },
  ".cm-tooltip.cm-tooltip-autocomplete.cm-var-ac-tooltip > ul > li.cm-var-ac-disabled":
    {
      opacity: "0.65",
    },
  ".cm-tooltip.cm-tooltip-autocomplete.cm-var-ac-tooltip .cm-completionLabel": {
    gridColumn: "1",
    gridRow: "1",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    fontSize: "11px",
    fontWeight: "600",
  },
  ".cm-tooltip.cm-tooltip-autocomplete.cm-var-ac-tooltip li.cm-var-ac-enabled .cm-completionLabel":
    {
      color: "var(--var-resolved-fg)",
    },
  ".cm-tooltip.cm-tooltip-autocomplete.cm-var-ac-tooltip li.cm-var-ac-dynamic .cm-completionLabel":
    {
      color: "var(--var-dynamic-fg)",
    },
  ".cm-tooltip.cm-tooltip-autocomplete.cm-var-ac-tooltip li.cm-var-ac-disabled .cm-completionLabel":
    {
      color: "var(--text-muted)",
    },
  ".cm-var-ac-badge": {
    gridColumn: "2",
    gridRow: "1",
    justifySelf: "end",
    borderRadius: "4px",
    padding: "2px 6px",
    fontSize: "10px",
    fontWeight: "500",
    lineHeight: "1",
    whiteSpace: "nowrap",
  },
  ".cm-var-ac-badge-dynamic": {
    border: "1px solid var(--var-dynamic-ring)",
    backgroundColor: "var(--var-dynamic-badge-bg)",
    color: "var(--var-dynamic-fg)",
  },
  ".cm-var-ac-badge-disabled": {
    border: "1px solid var(--border-strong)",
    backgroundColor: "var(--bg-surface-subtle)",
    color: "var(--text-muted)",
  },
  ".cm-var-ac-preview": {
    gridColumn: "1 / -1",
    gridRow: "2",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: "11px",
    lineHeight: "1.35",
  },
  ".cm-var-ac-preview-mono": {
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    color: "var(--text-muted)",
  },
  ".cm-var-ac-preview-dynamic": {
    color: "var(--text-secondary)",
  },
  ".cm-var-ac-preview-empty": {
    fontStyle: "italic",
    color: "var(--text-faint)",
  },
});

export function createVariableAutocompleteExtension(
  variableContext: VariableResolutionContext | null
): Extension {
  const allSuggestions = buildVariableSuggestions(variableContext);

  function variableCompletionSource(
    context: CompletionContext
  ): CompletionResult | null {
    const line = context.state.doc.lineAt(context.pos);
    const cursorInLine = context.pos - line.from;
    const trigger = detectVariableTrigger(line.text, cursorInLine);
    if (!trigger) {
      return null;
    }

    const filtered = filterVariableSuggestions(allSuggestions, trigger.query);
    if (filtered.length === 0) {
      return null;
    }

    return {
      from: line.from + trigger.start,
      to: context.pos,
      filter: false,
      options: filtered.map(toCodeMirrorCompletion),
    };
  }

  return [
    variableAutocompleteTheme,
    autocompletion({
      override: [variableCompletionSource],
      activateOnTyping: true,
      activateOnTypingDelay: 0,
      interactionDelay: 0,
      icons: false,
      tooltipClass: () => "cm-var-ac-tooltip",
      optionClass: (completion) => {
        if (!isVariableCompletion(completion)) {
          return "";
        }
        return `cm-var-ac-option cm-var-ac-${completion.suggestion.kind}`;
      },
      addToOptions: [
        {
          position: 60,
          render(completion) {
            if (
              !isVariableCompletion(completion) ||
              !completion.suggestion.badgeLabel
            ) {
              return null;
            }
            const badge = document.createElement("span");
            badge.className = `cm-var-ac-badge cm-var-ac-badge-${completion.suggestion.kind}`;
            badge.textContent = completion.suggestion.badgeLabel;
            return badge;
          },
        },
        {
          position: 80,
          render(completion) {
            if (!isVariableCompletion(completion)) {
              return null;
            }
            const { suggestion } = completion;
            const preview = document.createElement("span");
            preview.className = "cm-var-ac-preview";
            if (suggestion.kind === "dynamic") {
              preview.classList.add("cm-var-ac-preview-dynamic");
            } else if (suggestion.isEmptyValue) {
              preview.classList.add("cm-var-ac-preview-empty");
            } else {
              preview.classList.add("cm-var-ac-preview-mono");
            }
            preview.textContent = suggestion.preview;
            return preview;
          },
        },
      ],
    }),
    Prec.highest(keymap.of([{ key: "Tab", run: acceptCompletion }])),
  ];
}
