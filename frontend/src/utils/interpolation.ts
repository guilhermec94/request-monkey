export interface VariableEntry {
  key: string;
  value: string;
  enabled: boolean;
}

export interface InterpolatableKeyValue {
  key: string;
  value: string;
  enabled: boolean;
}

export interface InterpolatableMultipartField {
  key: string;
  type: string;
  value: string;
  enabled: boolean;
}

export interface InterpolatableRequestDraft {
  url: string;
  params: ReadonlyArray<InterpolatableKeyValue>;
  headers: ReadonlyArray<InterpolatableKeyValue>;
  bodyMode: string;
  rawBody: string;
  formFields: ReadonlyArray<InterpolatableKeyValue>;
  multipartFields: ReadonlyArray<InterpolatableMultipartField>;
  auth: {
    type: string;
    username: string;
    password: string;
    token: string;
  };
}

const PLACEHOLDER_PATTERN = /\{\{\s*([^{}\s]+)\s*\}\}/g;

/**
 * Built-in dynamic variables generated fresh on each send in Go.
 * Kept in sync with internal/httpclient/dynamic_vars.go.
 */
export const BUILTIN_DYNAMIC_VARIABLES: ReadonlySet<string> = new Set([
  "$uuid",
  "$timestamp",
  "$isoTimestamp",
  "$randomInt",
]);

/**
 * Extracts unique {{var_name}} placeholder names from a string in order of first appearance.
 */
export function extractPlaceholders(input: string): string[] {
  if (!input.includes("{{")) {
    return [];
  }

  const found: string[] = [];
  const seen = new Set<string>();
  const pattern = new RegExp(PLACEHOLDER_PATTERN.source, "g");
  let match: RegExpExecArray | null = pattern.exec(input);
  while (match !== null) {
    const name = match[1];
    if (!seen.has(name)) {
      seen.add(name);
      found.push(name);
    }
    match = pattern.exec(input);
  }
  return found;
}

/**
 * Builds the set of enabled variable keys from an environment's variable list.
 */
export function buildEnabledVariableSet(
  variables: ReadonlyArray<VariableEntry> | null | undefined
): Set<string> {
  const enabled = new Set<string>();
  if (!variables) {
    return enabled;
  }
  for (const item of variables) {
    if (!item.enabled) {
      continue;
    }
    const key = item.key.trim();
    if (key !== "") {
      enabled.add(key);
    }
  }
  return enabled;
}

/**
 * Finds all unique {{var_name}} placeholders referenced by active fields in the draft
 * that cannot be resolved by built-in dynamic variables or the active environment's
 * enabled variables. Never mutates the draft.
 */
export function findUnresolvedVariables(
  draft: InterpolatableRequestDraft,
  activeVariables: ReadonlyArray<VariableEntry> | null | undefined
): string[] {
  const enabledVars = buildEnabledVariableSet(activeVariables);
  const unresolved: string[] = [];
  const seen = new Set<string>();

  function scan(value: string) {
    if (!value.includes("{{")) {
      return;
    }
    for (const name of extractPlaceholders(value)) {
      if (
        !BUILTIN_DYNAMIC_VARIABLES.has(name) &&
        !enabledVars.has(name) &&
        !seen.has(name)
      ) {
        seen.add(name);
        unresolved.push(name);
      }
    }
  }

  function scanKeyValues(items: ReadonlyArray<InterpolatableKeyValue>) {
    for (const item of items) {
      if (!item.enabled) {
        continue;
      }
      scan(item.key);
      scan(item.value);
    }
  }

  scan(draft.url);
  scanKeyValues(draft.params);
  scanKeyValues(draft.headers);

  const bodyMode = draft.bodyMode.trim().toLowerCase();
  if (bodyMode === "raw") {
    scan(draft.rawBody);
  } else if (bodyMode === "x-www-form-urlencoded") {
    scanKeyValues(draft.formFields);
  } else if (bodyMode === "multipart/form-data") {
    for (const field of draft.multipartFields) {
      if (!field.enabled) {
        continue;
      }
      const fieldType = field.type.trim().toLowerCase();
      if (fieldType === "" || fieldType === "text") {
        scan(field.key);
        scan(field.value);
      }
    }
  }

  const authType = draft.auth.type.trim().toLowerCase();
  if (authType === "basic") {
    scan(draft.auth.username);
    scan(draft.auth.password);
  } else if (authType === "bearer") {
    scan(draft.auth.token);
  }

  return unresolved;
}
