import { useState } from "react";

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
}: AuthEditorProps) {
  const [showPassword, setShowPassword] = useState(false);
  const autoHeaderLabel = getAutoAuthHeaderLabel(auth.type);

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/30 px-3 py-1.5">
        <div
          role="radiogroup"
          aria-label="Authentication type"
          className="flex items-center gap-1 rounded border border-slate-800 bg-slate-950 p-0.5"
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
                  ? "bg-slate-800 text-slate-100"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        {autoHeaderLabel && (
          <div className="font-mono text-[11px]">
            {hasManualAuthorization ? (
              <span className="text-amber-400/90">
                Authorization overridden in Headers
              </span>
            ) : (
              <span className="text-slate-500">
                Auto header: {autoHeaderLabel}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {auth.type === "none" ? (
          <div className="flex h-full items-center justify-center p-6 text-sm text-slate-500">
            This request does not use authentication.
          </div>
        ) : auth.type === "basic" ? (
          <div className="max-w-lg space-y-3 p-4">
            <div className="space-y-1">
              <label
                htmlFor="auth-basic-username"
                className="block text-xs font-medium text-slate-300"
              >
                Username
              </label>
              <input
                id="auth-basic-username"
                type="text"
                value={auth.username}
                onChange={(e) =>
                  onChange({ ...auth, username: e.target.value })
                }
                placeholder="Username"
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-200 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="auth-basic-password"
                className="block text-xs font-medium text-slate-300"
              >
                Password
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="auth-basic-password"
                  type={showPassword ? "text" : "password"}
                  value={auth.password}
                  onChange={(e) =>
                    onChange({ ...auth, password: e.target.value })
                  }
                  placeholder="Password"
                  autoComplete="off"
                  spellCheck={false}
                  className="flex-1 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-200 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:bg-slate-800 hover:text-slate-100"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            <p className="text-xs text-slate-500">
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
                className="block text-xs font-medium text-slate-300"
              >
                Token
              </label>
              <input
                id="auth-bearer-token"
                type="text"
                value={auth.token}
                onChange={(e) => onChange({ ...auth, token: e.target.value })}
                placeholder="Enter bearer token"
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-200 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <p className="text-xs text-slate-500">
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
