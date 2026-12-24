import { useState } from "react";
import {
  resolveEffectiveAuth,
  tokenizeVariables,
  type AuthLike,
  type EffectiveAuthType,
  type VariableResolutionContext,
  type VariableResolutionStatus,
} from "../utils/interpolation";
import { VariableInput } from "./VariableInput";

export const AUTH_TYPES = [
  { value: "inherit", label: "Inherit from collection" },
  { value: "none", label: "None" },
  { value: "basic", label: "Basic Auth" },
  { value: "bearer", label: "Bearer Token" },
] as const;

export const COLLECTION_AUTH_TYPES = [
  { value: "none", label: "None" },
  { value: "basic", label: "Basic Auth" },
  { value: "bearer", label: "Bearer Token" },
] as const;

export type AuthType = (typeof AUTH_TYPES)[number]["value"];
export type CollectionAuthType = (typeof COLLECTION_AUTH_TYPES)[number]["value"];

export interface AuthConfig {
  type: AuthType;
  username: string;
  password: string;
  token: string;
}

export const DEFAULT_AUTH_CONFIG: AuthConfig = {
  type: "none",
  username: "",
  password: "",
  token: "",
};

interface AuthEditorProps {
  auth: AuthConfig;
  onChange: (next: AuthConfig) => void;
  hasManualAuthorization: boolean;
  variableContext?: VariableResolutionContext | null;
  canInherit?: boolean;
  collectionName?: string | null;
  collectionAuth?: AuthLike | null;
  onConfigureCollectionAuth?: () => void;
}

function getAutoAuthHeaderLabel(
  effectiveType: EffectiveAuthType,
  inherited: boolean
): string | null {
  const suffix = inherited ? " — from collection" : "";
  switch (effectiveType) {
    case "basic":
      return `Authorization (Basic)${suffix}`;
    case "bearer":
      return `Authorization (Bearer)${suffix}`;
    case "none":
      return null;
  }
}

function getCollectionAuthBadge(type: EffectiveAuthType): {
  label: string;
  className: string;
} {
  switch (type) {
    case "basic":
      return {
        label: "Basic Auth",
        className:
          "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300",
      };
    case "bearer":
      return {
        label: "Bearer Token",
        className:
          "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
      };
    case "none":
      return {
        label: "None",
        className: "border-line-strong bg-elevated text-ink-muted",
      };
  }
}

function getReadOnlyTokenClass(status: VariableResolutionStatus): string {
  switch (status) {
    case "resolved":
      return "rounded-[3px] bg-[var(--var-resolved-bg)] px-0.5 text-[var(--var-resolved-fg)] shadow-[inset_0_0_0_1px_var(--var-resolved-ring)]";
    case "dynamic":
      return "rounded-[3px] bg-[var(--var-dynamic-bg)] px-0.5 text-[var(--var-dynamic-fg)] shadow-[inset_0_0_0_1px_var(--var-dynamic-ring)]";
    case "unresolved":
      return "rounded-[3px] bg-[var(--var-unresolved-bg)] px-0.5 text-[var(--var-unresolved-fg)] shadow-[inset_0_0_0_1px_var(--var-unresolved-ring)]";
  }
}

function ReadOnlyVariableValue({
  value,
  variableContext,
  masked = false,
}: {
  value: string;
  variableContext?: VariableResolutionContext | null;
  masked?: boolean;
}) {
  if (value === "") {
    return <span className="italic text-ink-muted">(empty)</span>;
  }

  if (masked) {
    return (
      <span className="font-mono text-xs tracking-wider text-ink-secondary">
        {"•".repeat(Math.min(Math.max(value.length, 6), 16))}
      </span>
    );
  }

  const tokens = tokenizeVariables(value, variableContext);
  return (
    <span className="break-all font-mono text-xs text-ink">
      {tokens.map((token, idx) =>
        token.type === "variable" ? (
          <span
            key={`${idx}-${token.start}`}
            className={getReadOnlyTokenClass(token.resolution.status)}
          >
            {token.raw}
          </span>
        ) : (
          <span key={`${idx}-${token.start}`}>{token.raw}</span>
        )
      )}
    </span>
  );
}

export function AuthEditor({
  auth,
  onChange,
  hasManualAuthorization,
  variableContext,
  canInherit = false,
  collectionName = null,
  collectionAuth = null,
  onConfigureCollectionAuth,
}: AuthEditorProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [showInheritedPassword, setShowInheritedPassword] = useState(false);

  const isInheriting = auth.type === "inherit";
  const effectiveAuth = resolveEffectiveAuth(auth, collectionAuth);
  const autoHeaderLabel = getAutoAuthHeaderLabel(
    effectiveAuth.type,
    isInheriting
  );
  const inheritedBadge = getCollectionAuthBadge(effectiveAuth.type);

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-subtle/50 px-3 py-1.5">
        <div
          role="radiogroup"
          aria-label="Authentication type"
          className="flex items-center gap-1 rounded border border-line bg-canvas p-0.5"
        >
          {AUTH_TYPES.map((option) => {
            const isOptionDisabled = option.value === "inherit" && !canInherit;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={auth.type === option.value}
                disabled={isOptionDisabled}
                title={
                  isOptionDisabled
                    ? "Save this request to a collection to inherit collection authentication"
                    : undefined
                }
                onClick={() => onChange({ ...auth, type: option.value })}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                  auth.type === option.value
                    ? "bg-elevated text-ink"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        {autoHeaderLabel && (
          <div className="font-mono text-[11px]">
            {hasManualAuthorization ? (
              <span className="text-amber-700 dark:text-amber-400/90">
                Authorization overridden in Headers
              </span>
            ) : (
              <span className="text-ink-muted">
                Auto header: {autoHeaderLabel}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {auth.type === "inherit" ? (
          <div className="max-w-xl space-y-3 p-4">
            <div className="rounded-md border border-line-strong bg-surface-subtle/60 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-xs font-medium text-ink">
                    {collectionName
                      ? `Inheriting from "${collectionName}"`
                      : "Inheriting from collection"}
                  </span>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${inheritedBadge.className}`}
                  >
                    {inheritedBadge.label}
                  </span>
                </div>

                {onConfigureCollectionAuth && canInherit && (
                  <button
                    type="button"
                    onClick={onConfigureCollectionAuth}
                    className="shrink-0 cursor-pointer rounded border border-line-strong bg-elevated px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
                  >
                    Configure collection auth
                  </button>
                )}
              </div>

              {effectiveAuth.type === "none" ? (
                <p className="mt-3 text-xs text-ink-muted">
                  This collection currently has no authentication configured
                  (None).
                </p>
              ) : effectiveAuth.type === "basic" ? (
                <dl className="mt-3 space-y-2.5 border-t border-line pt-3">
                  <div className="space-y-1">
                    <dt className="text-[11px] font-medium text-ink-muted">
                      Username
                    </dt>
                    <dd className="rounded border border-line bg-canvas px-2.5 py-1.5">
                      <ReadOnlyVariableValue
                        value={effectiveAuth.username}
                        variableContext={variableContext}
                      />
                    </dd>
                  </div>
                  <div className="space-y-1">
                    <dt className="text-[11px] font-medium text-ink-muted">
                      Password
                    </dt>
                    <dd className="flex items-center gap-2">
                      <div className="min-w-0 flex-1 rounded border border-line bg-canvas px-2.5 py-1.5">
                        <ReadOnlyVariableValue
                          value={effectiveAuth.password}
                          variableContext={variableContext}
                          masked={!showInheritedPassword}
                        />
                      </div>
                      {effectiveAuth.password !== "" && (
                        <button
                          type="button"
                          onClick={() =>
                            setShowInheritedPassword((prev) => !prev)
                          }
                          aria-label={
                            showInheritedPassword
                              ? "Hide inherited password"
                              : "Show inherited password"
                          }
                          className="shrink-0 rounded border border-line-strong bg-elevated/70 px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
                        >
                          {showInheritedPassword ? "Hide" : "Show"}
                        </button>
                      )}
                    </dd>
                  </div>
                </dl>
              ) : (
                <dl className="mt-3 space-y-2.5 border-t border-line pt-3">
                  <div className="space-y-1">
                    <dt className="text-[11px] font-medium text-ink-muted">
                      Token
                    </dt>
                    <dd className="rounded border border-line bg-canvas px-2.5 py-1.5">
                      <ReadOnlyVariableValue
                        value={effectiveAuth.token}
                        variableContext={variableContext}
                      />
                    </dd>
                  </div>
                </dl>
              )}
            </div>

            <p className="text-xs text-ink-muted">
              {hasManualAuthorization && effectiveAuth.type !== "none"
                ? "An enabled Authorization header in the Headers tab currently takes precedence over inherited collection authentication."
                : effectiveAuth.type === "basic"
                  ? "Sends an Authorization: Basic header inherited from this collection."
                  : effectiveAuth.type === "bearer"
                    ? "Sends an Authorization: Bearer <token> header inherited from this collection when a token is provided."
                    : "Configure authentication on this collection to apply it automatically to requests set to Inherit, or select None on a request to explicitly opt out."}
            </p>
          </div>
        ) : auth.type === "none" ? (
          <div className="flex h-full items-center justify-center p-6 text-sm text-ink-muted">
            This request does not use authentication.
          </div>
        ) : auth.type === "basic" ? (
          <div className="max-w-lg space-y-3 p-4">
            <div className="space-y-1">
              <label
                htmlFor="auth-basic-username"
                className="block text-xs font-medium text-ink-secondary"
              >
                Username
              </label>
              <VariableInput
                id="auth-basic-username"
                value={auth.username}
                onChange={(username) => onChange({ ...auth, username })}
                variableContext={variableContext}
                variant="field"
                placeholder="Username"
                autoComplete="off"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="auth-basic-password"
                className="block text-xs font-medium text-ink-secondary"
              >
                Password
              </label>
              <div className="flex items-center gap-2">
                <VariableInput
                  id="auth-basic-password"
                  value={auth.password}
                  onChange={(password) => onChange({ ...auth, password })}
                  variableContext={variableContext}
                  variant="field"
                  containerClassName="flex-1"
                  masked={!showPassword}
                  placeholder="Password"
                  autoComplete="off"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="rounded border border-line-strong bg-elevated/70 px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            <p className="text-xs text-ink-muted">
              {hasManualAuthorization
                ? "An enabled Authorization header in the Headers tab currently takes precedence over Basic Auth."
                : "Sends an Authorization: Basic header encoded from the username and password."}
            </p>
          </div>
        ) : (
          <div className="max-w-xl space-y-3 p-4">
            <div className="space-y-1">
              <label
                htmlFor="auth-bearer-token"
                className="block text-xs font-medium text-ink-secondary"
              >
                Token
              </label>
              <VariableInput
                id="auth-bearer-token"
                value={auth.token}
                onChange={(token) => onChange({ ...auth, token })}
                variableContext={variableContext}
                variant="field"
                placeholder="Enter bearer token"
                autoComplete="off"
              />
            </div>

            <p className="text-xs text-ink-muted">
              {hasManualAuthorization
                ? "An enabled Authorization header in the Headers tab currently takes precedence over Bearer Token."
                : "Sends an Authorization: Bearer <token> header when a token is provided."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
