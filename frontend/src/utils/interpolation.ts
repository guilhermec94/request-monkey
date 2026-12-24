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

export interface AuthLike {
  type: string;
  username: string;
  password: string;
  token: string;
}

export type EffectiveAuthType = "none" | "basic" | "bearer";

export interface EffectiveAuth {
  type: EffectiveAuthType;
  username: string;
  password: string;
  token: string;
}

export const EMPTY_EFFECTIVE_AUTH: EffectiveAuth = {
  type: "none",
  username: "",
  password: "",
  token: "",
};

/**
 * Normalizes a collection-level auth object into a supported effective auth mode
 * ("none", "basic", or "bearer"). Legacy missing/empty or unsupported types default to "none".
 */
export function normalizeCollectionAuth(
  auth: AuthLike | null | undefined
): EffectiveAuth {
  if (!auth) {
    return { ...EMPTY_EFFECTIVE_AUTH };
  }
  const normalizedType = auth.type.trim().toLowerCase();
  if (normalizedType === "basic" || normalizedType === "bearer") {
    return {
      type: normalizedType,
      username: auth.username ?? "",
      password: auth.password ?? "",
      token: auth.token ?? "",
    };
  }
  return {
    type: "none",
    username: auth.username ?? "",
    password: auth.password ?? "",
    token: auth.token ?? "",
  };
}

/**
 * Resolves the effective auth for a request, substituting the owning collection's
 * auth when requestAuth.type is "inherit". Never mutates inputs.
 */
export function resolveEffectiveAuth(
  requestAuth: AuthLike | null | undefined,
  collectionAuth?: AuthLike | null
): EffectiveAuth {
  if (!requestAuth) {
    return { ...EMPTY_EFFECTIVE_AUTH };
  }
  const normalizedType = requestAuth.type.trim().toLowerCase();
  if (normalizedType === "inherit") {
    return normalizeCollectionAuth(collectionAuth);
  }
  if (normalizedType === "basic" || normalizedType === "bearer") {
    return {
      type: normalizedType,
      username: requestAuth.username ?? "",
      password: requestAuth.password ?? "",
      token: requestAuth.token ?? "",
    };
  }
  return {
    type: "none",
    username: requestAuth.username ?? "",
    password: requestAuth.password ?? "",
    token: requestAuth.token ?? "",
  };
}

export interface InterpolatableRequestDraft {
  url: string;
  params: ReadonlyArray<InterpolatableKeyValue>;
  headers: ReadonlyArray<InterpolatableKeyValue>;
  bodyMode: string;
  rawBody: string;
  formFields: ReadonlyArray<InterpolatableKeyValue>;
  multipartFields: ReadonlyArray<InterpolatableMultipartField>;
  auth: AuthLike;
}

export type VariableResolutionStatus = "resolved" | "dynamic" | "unresolved";
export type UnresolvedVariableReason = "no-environment" | "disabled" | "missing";

export interface VariableResolutionInfo {
  name: string;
  status: VariableResolutionStatus;
  value?: string;
  environmentName?: string;
  description?: string;
  reason?: UnresolvedVariableReason;
}

export interface VariableResolutionContext {
  activeEnvironmentName: string | null;
  enabledVariables: ReadonlyMap<string, string>;
  disabledVariables: ReadonlySet<string>;
  disabledVariableValues?: ReadonlyMap<string, string>;
}

export type VariableToken =
  | {
      type: "text";
      raw: string;
      start: number;
      end: number;
    }
  | {
      type: "variable";
      raw: string;
      name: string;
      start: number;
      end: number;
      resolution: VariableResolutionInfo;
    };

export interface VariablePreviewDetails {
  badgeLabel: string;
  bodyText: string;
  isEmptyValue: boolean;
  isMuted: boolean;
}

const PLACEHOLDER_PATTERN = /\{\{\s*([^{}\s]+)\s*\}\}/g;

/**
 * Built-in dynamic variables generated fresh on each send in Go.
 * Kept in sync with internal/httpclient/dynamic_vars.go.
 */
export const BUILTIN_DYNAMIC_VARIABLE_DESCRIPTIONS: Readonly<
  Record<string, string>
> = {
  $uuid: "Generates a random UUID v4 on send",
  $timestamp: "Current Unix timestamp in seconds on send",
  $isoTimestamp: "Current UTC ISO-8601 timestamp on send",
  $randomInt: "Generates a random integer (0–1000) on send",
};

export const BUILTIN_DYNAMIC_VARIABLES: ReadonlySet<string> = new Set(
  Object.keys(BUILTIN_DYNAMIC_VARIABLE_DESCRIPTIONS)
);

/**
 * Builds a lookup context for classifying and previewing {{variable}} placeholders
 * from the active environment's variables (last enabled entry wins, matching Go).
 */
export function buildVariableResolutionContext(
  activeEnvironmentName: string | null | undefined,
  variables: ReadonlyArray<VariableEntry> | null | undefined
): VariableResolutionContext {
  const normalizedEnvName =
    typeof activeEnvironmentName === "string" &&
    activeEnvironmentName.trim() !== ""
      ? activeEnvironmentName.trim()
      : null;

  const enabledVariables = new Map<string, string>();
  const disabledVariables = new Set<string>();
  const disabledVariableValues = new Map<string, string>();

  if (variables) {
    for (const item of variables) {
      const key = item.key.trim();
      if (key === "") {
        continue;
      }
      if (item.enabled) {
        enabledVariables.set(key, item.value);
      } else {
        disabledVariables.add(key);
        disabledVariableValues.set(key, item.value);
      }
    }
  }

  for (const key of enabledVariables.keys()) {
    disabledVariables.delete(key);
    disabledVariableValues.delete(key);
  }

  return {
    activeEnvironmentName: normalizedEnvName,
    enabledVariables,
    disabledVariables,
    disabledVariableValues,
  };
}

/**
 * Classifies a placeholder name as dynamic, resolved, or unresolved.
 * Built-in dynamic variables take precedence over environment variables, matching Go.
 */
export function resolveVariableInfo(
  name: string,
  context: VariableResolutionContext | null | undefined
): VariableResolutionInfo {
  const dynamicDescription = BUILTIN_DYNAMIC_VARIABLE_DESCRIPTIONS[name];
  if (dynamicDescription !== undefined) {
    return {
      name,
      status: "dynamic",
      description: dynamicDescription,
    };
  }

  if (context && context.enabledVariables.has(name)) {
    return {
      name,
      status: "resolved",
      value: context.enabledVariables.get(name) ?? "",
      environmentName: context.activeEnvironmentName ?? undefined,
    };
  }

  if (context && context.disabledVariables.has(name)) {
    return {
      name,
      status: "unresolved",
      reason: "disabled",
      environmentName: context.activeEnvironmentName ?? undefined,
    };
  }

  if (!context || context.activeEnvironmentName === null) {
    return {
      name,
      status: "unresolved",
      reason: "no-environment",
    };
  }

  return {
    name,
    status: "unresolved",
    reason: "missing",
    environmentName: context.activeEnvironmentName,
  };
}

/**
 * Splits a string into contiguous text and {{variable}} tokens with exact offsets
 * and resolution metadata. Malformed or nested outer braces remain plain text.
 */
export function tokenizeVariables(
  input: string,
  context: VariableResolutionContext | null | undefined
): VariableToken[] {
  if (input === "") {
    return [];
  }
  if (!input.includes("{{")) {
    return [{ type: "text", raw: input, start: 0, end: input.length }];
  }

  const tokens: VariableToken[] = [];
  const pattern = new RegExp(PLACEHOLDER_PATTERN.source, "g");
  let lastIndex = 0;
  let match: RegExpExecArray | null = pattern.exec(input);

  while (match !== null) {
    const start = match.index;
    const raw = match[0];
    const end = start + raw.length;
    const name = match[1];

    if (start > lastIndex) {
      tokens.push({
        type: "text",
        raw: input.slice(lastIndex, start),
        start: lastIndex,
        end: start,
      });
    }

    tokens.push({
      type: "variable",
      raw,
      name,
      start,
      end,
      resolution: resolveVariableInfo(name, context),
    });

    lastIndex = end;
    match = pattern.exec(input);
  }

  if (lastIndex < input.length) {
    tokens.push({
      type: "text",
      raw: input.slice(lastIndex),
      start: lastIndex,
      end: input.length,
    });
  }

  return tokens;
}

/**
 * Finds a variable token covering a character offset.
 * When inclusive is false (default for caret position), requires start < offset < end
 * so typing right before {{ or after }} does not trigger a focus preview.
 */
export function findVariableTokenAtOffset(
  tokens: ReadonlyArray<VariableToken>,
  offset: number,
  inclusive = false
): Extract<VariableToken, { type: "variable" }> | null {
  for (const token of tokens) {
    if (token.type !== "variable") {
      continue;
    }
    if (inclusive) {
      if (offset >= token.start && offset <= token.end) {
        return token;
      }
    } else if (offset > token.start && offset < token.end) {
      return token;
    }
  }
  return null;
}

/**
 * Formats display strings for hover/focus preview tooltips.
 */
export function formatVariablePreview(
  info: VariableResolutionInfo
): VariablePreviewDetails {
  if (info.status === "dynamic") {
    return {
      badgeLabel: "Dynamic",
      bodyText: info.description ?? "Built-in dynamic variable evaluated on send",
      isEmptyValue: false,
      isMuted: false,
    };
  }

  if (info.status === "resolved") {
    const badgeLabel = info.environmentName
      ? `Resolved · ${info.environmentName}`
      : "Resolved";
    const value = info.value ?? "";
    if (value === "") {
      return {
        badgeLabel,
        bodyText: "(empty string)",
        isEmptyValue: true,
        isMuted: true,
      };
    }
    return {
      badgeLabel,
      bodyText: value,
      isEmptyValue: false,
      isMuted: false,
    };
  }

  let bodyText = "Variable is not defined";
  if (info.reason === "no-environment") {
    bodyText = "No active environment selected";
  } else if (info.reason === "disabled") {
    bodyText = info.environmentName
      ? `Disabled in "${info.environmentName}"`
      : "Variable is disabled in the active environment";
  } else if (info.reason === "missing") {
    bodyText = info.environmentName
      ? `Not defined in "${info.environmentName}"`
      : "Variable is not defined in the active environment";
  }

  return {
    badgeLabel: "Unresolved",
    bodyText,
    isEmptyValue: false,
    isMuted: false,
  };
}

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
 * (including inherited collection auth when draft.auth.type === "inherit") that cannot
 * be resolved by built-in dynamic variables or the active environment's enabled variables.
 * Never mutates the draft.
 */
export function findUnresolvedVariables(
  draft: InterpolatableRequestDraft,
  activeVariables: ReadonlyArray<VariableEntry> | null | undefined,
  collectionAuth?: AuthLike | null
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

  const effectiveAuth = resolveEffectiveAuth(draft.auth, collectionAuth);
  if (effectiveAuth.type === "basic") {
    scan(effectiveAuth.username);
    scan(effectiveAuth.password);
  } else if (effectiveAuth.type === "bearer") {
    scan(effectiveAuth.token);
  }

  return unresolved;
}
