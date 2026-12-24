import { useState } from "react";
import type { VariableResolutionContext } from "../utils/interpolation";
import { VariableInput } from "./VariableInput";

export const AUTH_TYPES = [
  { value: "none", label: "None" },
  { value: "basic", label: "Basic Auth" },
  { value: "bearer", label: "Bearer Token" },
] as const;

export type AuthType = (typeof AUTH_TYPES)[number]["value"];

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
}

function getAutoAuthHeaderLabel(type: AuthType): string | null {
  switch (type) {
    case "basic":
      return "Authorization (Basic)";
    case "bearer":
      return "Authorization (Bearer)";
    case "none":
      return null;
  }
}

export function AuthEditor({
  auth,
  onChange,
  hasManualAuthorization,
  variableContext,
}: AuthEditorProps) {
  const [showPassword, setShowPassword] = useState(false);
  const autoHeaderLabel = getAutoAuthHeaderLabel(auth.type);

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-subtle/50 px-3 py-1.5">
        <div
          role="radiogroup"
          aria-label="Authentication type"
          className="flex items-center gap-1 rounded border border-line bg-canvas p-0.5"
        >
          {AUTH_TYPES.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={auth.type === option.value}
              onClick={() => onChange({ ...auth, type: option.value })}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                auth.type === option.value
                  ? "bg-elevated text-ink"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              {option.label}
            </button>
          ))}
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
        {auth.type === "none" ? (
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
