import {
  BUILTIN_DYNAMIC_VARIABLE_DESCRIPTIONS,
  BUILTIN_DYNAMIC_VARIABLES,
  type VariableResolutionContext,
} from "./interpolation.ts";

export type VariableSuggestionKind = "enabled" | "disabled" | "dynamic";

export interface VariableSuggestion {
  name: string;
  kind: VariableSuggestionKind;
  preview: string;
  rawValue?: string;
  isEmptyValue: boolean;
  badgeLabel?: string;
  environmentName?: string;
}

export interface VariableAutocompleteTrigger {
  /** Start offset of the opening `{{` in the text. */
  start: number;
  /** End offset (caret position) of the active trigger. */
  end: number;
  /** Partial variable query typed after `{{`. */
  query: string;
  /** Whether `}}` immediately follows the caret. */
  hasClosingBraces: boolean;
}

export interface VariableAutocompleteReplacement {
  value: string;
  cursor: number;
}

export const DEFAULT_SUGGESTION_PREVIEW_MAX_LENGTH = 64;

const TRIGGER_BEFORE_CURSOR_PATTERN = /\{\{([^{}\s]*)$/;

const KIND_PRIORITY: Readonly<Record<VariableSuggestionKind, number>> = {
  enabled: 0,
  dynamic: 1,
  disabled: 2,
};

/**
 * Normalizes whitespace/newlines and truncates a variable value for single-line
 * autocomplete previews.
 */
export function truncateSuggestionPreview(
  value: string,
  maxLength = DEFAULT_SUGGESTION_PREVIEW_MAX_LENGTH
): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  if (maxLength <= 1) {
    return "…";
  }
  return `${normalized.slice(0, maxLength - 1)}…`;
}

/**
 * Detects an active `{{query` autocomplete trigger immediately before `cursor`
 * on the current line. Returns null when the cursor is not inside an open `{{`
 * placeholder token.
 */
export function detectVariableTrigger(
  text: string,
  cursor: number
): VariableAutocompleteTrigger | null {
  if (cursor < 2 || cursor > text.length) {
    return null;
  }

  const beforeCursor = text.slice(0, cursor);
  const match = TRIGGER_BEFORE_CURSOR_PATTERN.exec(beforeCursor);
  if (!match || match.index === undefined) {
    return null;
  }

  return {
    start: match.index,
    end: cursor,
    query: match[1],
    hasClosingBraces: text.slice(cursor, cursor + 2) === "}}",
  };
}

/**
 * Builds the full ordered list of autocomplete suggestions from the active
 * environment's enabled/disabled variables plus built-in dynamic variables.
 *
 * Order:
 *   1. Enabled active-environment variables
 *   2. Built-in dynamic variables (always available, taking precedence over env keys)
 *   3. Disabled active-environment variables
 */
export function buildVariableSuggestions(
  context: VariableResolutionContext | null | undefined,
  maxPreviewLength = DEFAULT_SUGGESTION_PREVIEW_MAX_LENGTH
): VariableSuggestion[] {
  const suggestions: VariableSuggestion[] = [];
  const environmentName = context?.activeEnvironmentName ?? undefined;

  if (context) {
    for (const [key, rawValue] of context.enabledVariables.entries()) {
      if (BUILTIN_DYNAMIC_VARIABLES.has(key)) {
        continue;
      }
      const isEmptyValue = rawValue === "";
      suggestions.push({
        name: key,
        kind: "enabled",
        rawValue,
        isEmptyValue,
        preview: isEmptyValue
          ? "(empty)"
          : truncateSuggestionPreview(rawValue, maxPreviewLength),
        environmentName,
      });
    }
  }

  for (const [name, description] of Object.entries(
    BUILTIN_DYNAMIC_VARIABLE_DESCRIPTIONS
  )) {
    suggestions.push({
      name,
      kind: "dynamic",
      isEmptyValue: false,
      preview: truncateSuggestionPreview(description, maxPreviewLength),
      badgeLabel: "Dynamic",
    });
  }

  if (context) {
    for (const key of context.disabledVariables.values()) {
      if (
        BUILTIN_DYNAMIC_VARIABLES.has(key) ||
        context.enabledVariables.has(key)
      ) {
        continue;
      }
      const rawValue = context.disabledVariableValues?.get(key) ?? "";
      const isEmptyValue = rawValue === "";
      suggestions.push({
        name: key,
        kind: "disabled",
        rawValue,
        isEmptyValue,
        preview: isEmptyValue
          ? "(empty)"
          : truncateSuggestionPreview(rawValue, maxPreviewLength),
        badgeLabel: "Disabled",
        environmentName,
      });
    }
  }

  return suggestions;
}

function getMatchTier(nameLower: string, queryLower: string): number {
  if (nameLower === queryLower) {
    return 0;
  }
  if (nameLower.startsWith(queryLower)) {
    return 1;
  }
  return 2;
}

/**
 * Filters and ranks variable suggestions case-insensitively against `query`.
 * When `query` is empty, preserves the input order (enabled -> dynamic -> disabled).
 */
export function filterVariableSuggestions(
  suggestions: ReadonlyArray<VariableSuggestion>,
  query: string
): VariableSuggestion[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery === "") {
    return [...suggestions];
  }

  const matched = suggestions.filter((item) =>
    item.name.toLowerCase().includes(normalizedQuery)
  );

  matched.sort((a, b) => {
    const aLower = a.name.toLowerCase();
    const bLower = b.name.toLowerCase();
    const tierDiff =
      getMatchTier(aLower, normalizedQuery) -
      getMatchTier(bLower, normalizedQuery);
    if (tierDiff !== 0) {
      return tierDiff;
    }

    const kindDiff = KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind];
    if (kindDiff !== 0) {
      return kindDiff;
    }

    return a.name.localeCompare(b.name);
  });

  return matched;
}

/**
 * Replaces the active `{{query` trigger with `{{suggestionName}}`, avoiding
 * duplicate closing braces when `}}` already immediately follows the caret.
 */
export function applyVariableSuggestion(
  text: string,
  trigger: VariableAutocompleteTrigger,
  suggestionName: string
): VariableAutocompleteReplacement {
  const replaceEnd = trigger.hasClosingBraces ? trigger.end + 2 : trigger.end;
  const inserted = `{{${suggestionName}}}`;
  const value =
    text.slice(0, trigger.start) + inserted + text.slice(replaceEnd);
  return {
    value,
    cursor: trigger.start + inserted.length,
  };
}
