<p align="center">
  <img src="docs/rogue-monkey-logo.png" alt="Rogue Monkey" width="280" />
</p>

<p align="center">
  A fast, lightweight, local-first desktop HTTP client built as a focused alternative to Postman.<br />
  Powered by <strong>Wails v3 (Go)</strong> and <strong>React + TypeScript (Vite)</strong>.
</p>

<p align="center">
  <a href="https://github.com/guilhermec94/rogue-monkey/releases">
    <img src="https://img.shields.io/github/v/release/guilhermec94/rogue-monkey?label=Release&color=4f46e5" alt="Latest Release" />
  </a>
  <a href="https://github.com/guilhermec94/rogue-monkey/actions/workflows/ci.yml">
    <img src="https://github.com/guilhermec94/rogue-monkey/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://github.com/guilhermec94/rogue-monkey/actions/workflows/release.yml">
    <img src="https://github.com/guilhermec94/rogue-monkey/actions/workflows/release.yml/badge.svg" alt="Release Pipeline" />
  </a>
</p>

<p align="center">
  <a href="#download--install">Download</a> •
  <a href="#features">Features</a> •
  <a href="#shortcuts--dynamic-variables">Shortcuts & Variables</a> •
  <a href="#getting-started">Development</a> •
  <a href="docs/SPEC.md">Specification</a> •
  <a href="docs/BACKLOG.md">Roadmap</a>
</p>

---

## Core Principles

- **No account required:** 100% offline and local-first, with zero telemetry or cloud dependency.
- **Plain, inspectable data:** Collections, requests, and environments are stored as readable, Git-friendly JSON files in a workspace folder you choose.
- **Native HTTP execution:** All HTTP requests execute in Go (`net/http`), avoiding browser CORS and restricted header limits.
- **Minimalist by design:** Focused on organizing and running HTTP requests quickly without bloat.

---

## Download & Install

Download prebuilt installers for **Rogue Monkey** from the **[GitHub Releases](https://github.com/guilhermec94/rogue-monkey/releases)** page:

| OS | Artifacts | How to install |
| --- | --- | --- |
| **Windows (x64)** | `RogueMonkey-<version>-windows-amd64-installer.exe`<br />`RogueMonkey-<version>-windows-amd64-portable.exe` | Run the per-user installer `.exe` (installs to `%LOCALAPPDATA%\Programs\RogueMonkey` without admin privileges, upgrades existing installations in-place while preserving custom paths and settings, and seamlessly replaces legacy RequestMonkey installs), or run the portable `.exe` directly. |
| **Linux (x64)** | `RogueMonkey-<version>-linux-amd64.deb`<br />`RogueMonkey-<version>-linux-amd64.rpm`<br />`RogueMonkey-<version>-linux-amd64.AppImage` | Install or upgrade in-place via `.deb` (Ubuntu/Debian) or `.rpm` (Fedora/RHEL) — automatically replacing legacy `request-monkey` packages while preserving user config — or `chmod +x` and run the `.AppImage`. |
| **macOS (Universal)** | `RogueMonkey-<version>-macos-universal.dmg` *(when included)* | Open the `.dmg` and drag **Rogue Monkey** to **Applications** (or build locally with `wails3 task darwin:package:dmg`). |

Each release also ships a `SHA256SUMS.txt` file to verify download integrity.

> **Windows SmartScreen note:** Windows release binaries are currently unsigned, so Windows Defender SmartScreen may display *"Windows protected your PC"*. To proceed after verifying the checksum in `SHA256SUMS.txt`, click **More info → Run anyway**.

---

## Features

- **HTTP Execution:** `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, and `OPTIONS` with timeouts and in-flight cancellation.
- **Multi-Tab Request Editor:** Open multiple saved and scratchpad requests simultaneously in a scrollable tab bar (`Collection / Request` or `Unsaved Request`), focus already-open tabs instead of duplicating them, track unsaved/saving/error/loading states and CodeMirror undo history per tab, and close tabs via `×` or middle-click with unsaved-change confirmation.
- **Params, Headers & Bodies:** Per-row enable/disable toggles; `None`, `Raw` (JSON, Text, XML with CodeMirror 6), `x-www-form-urlencoded`, and `multipart/form-data` (text fields + local file paths via native OS picker).
- **Authentication & Collection Inheritance:** `None`, `Basic Auth`, and `Bearer Token` at both the request and collection level (configured in the shared **Manage** modal), plus **`Inherit from collection`** (default for new requests inside a collection) with clear manual `Authorization` header precedence and `{{variable}}` interpolation.
- **Response Viewer:** Status code/text, elapsed time, payload size, pretty/raw JSON body viewer, and response headers table.
- **Workspaces, Collections, Folders & Auto-Save:** Local folder switching, resizable sidebar with persisted width, nested folders inside collections, drag-and-drop and "Move to folder" actions to reorganize requests within a collection, per-tab inline save states (`Unsaved`, `Saving...`, `Saved`, `Save failed`), and an optional 5-second debounced auto-save toggle that persists all dirty saved tabs independently and flushes pending edits on tab close, workspace switch, export, or app exit.
- **Environments, Interpolation, Highlighting & Autocomplete:** Full CRUD for environments and enabled/disabled variables, active environment selector, single-pass `{{var_name}}` interpolation across every request and collection-auth field, inline variable highlighting (resolved, built-in dynamic, and unresolved) with hover/focus value previews, and live `{{` autocomplete (enabled, built-in dynamic, and dimmed disabled variables with previews and smart `}}` handling) across single-line inputs and the CodeMirror raw body editor.
- **Import & Export:** Versioned Rogue Monkey JSON (`schemaVersion: 1`) export and collision-safe import for collections (with nested folders and collection auth), environments, and bundles, plus auto-detected **Postman Collection v2.1** (preserving nested folder trees, collection/folder auth inheritance, and collection variables as an environment, with a skipped-features summary) and **Postman Environment** import.
- **Themes & Readability:** Soft neutral charcoal **Dark** theme and crisp **Light** theme with a persisted top-bar toggle that adapts all panels, tables, modals, scrollbars, CodeMirror editors, autocomplete popovers, and inline variable pills/tooltips.
- **In-Place Installer Upgrades:** Windows NSIS installer detects existing installs (default or custom paths), checks for running processes before overwriting, preserves config/WebView2/workspaces, and offers a Finish-page launch checkbox; Linux `.deb`/`.rpm` packages use upgrade-aware maintainer scripts and desktop/icon cache refreshes.

See [docs/SPEC.md](docs/SPEC.md) for the full specification and [docs/BACKLOG.md](docs/BACKLOG.md) for the roadmap (including upcoming v3 OpenAPI viewer and v4 local mock servers).

---

## Shortcuts & Dynamic Variables

| Shortcut | Action |
| --- | --- |
| `Ctrl+Enter` / `Cmd+Enter` | Send request (works from anywhere, including the raw body editor) |
| `Ctrl+S` / `Cmd+S` | Save current request (or save active environment/collection auth inside the Manage modal) |
| `Ctrl+Space` | Open `{{variable}}` autocomplete suggestions at the cursor |

| Built-in Variable | Evaluated fresh on every send |
| --- | --- |
| `{{$uuid}}` | Random RFC 4122 v4 UUID |
| `{{$timestamp}}` | Current Unix timestamp in seconds |
| `{{$isoTimestamp}}` | Current UTC ISO-8601 timestamp |
| `{{$randomInt}}` | Random integer between `0` and `1000` |

---

## Tech Stack & Architecture

- **Desktop shell:** [Wails v3](https://v3.wails.io/) (Go)
- **HTTP engine & storage (`internal/`):** Pure Go packages (`internal/httpclient`, `internal/storage`) with no Wails dependencies.
- **Service adapters (`services/`):** Thin Go service layer exposed to the frontend (`HTTPService`, `WorkspaceService`), with interface-based TypeScript bindings generated into `frontend/bindings/`.
- **Frontend (`frontend/`):** React 18, TypeScript, Vite, Tailwind CSS v4, and CodeMirror 6.

### Project Structure

```text
rogue-monkey/
├── main.go                    # Wails v3 app bootstrap, window options, close-flush hook
├── window_icon_*.go           # Platform-specific native window/taskbar icon handling
├── internal/
│   ├── httpclient/            # Pure Go HTTP execution, auth, bodies, interpolation, dynamic vars
│   └── storage/               # Pure Go workspace store, atomic JSON persistence, import/export, Postman v2.1
├── services/                  # Thin Wails v3 service adapters (HTTPService, WorkspaceService)
├── frontend/
│   ├── bindings/              # Auto-generated Wails v3 TypeScript bindings (do not edit manually)
│   └── src/
│       ├── App.tsx            # Top bar, multi-tab request orchestration, workspace & modal state
│       ├── index.css          # Tailwind v4 dual-theme design tokens (charcoal dark & light)
│       ├── components/        # Tab bar, sidebar, request/response panels, CodeMirror, variable inputs, modals
│       └── utils/             # Pure state/formatting helpers + Node unit tests (*.test.mjs)
├── build/                     # Wails v3 packaging configs, app icons, Windows/Linux/macOS Taskfiles
├── scripts/                   # Release version-bump & installer script tests
├── docs/                      # Product specification (SPEC.md), backlog/roadmap (BACKLOG.md), logo
└── .github/workflows/         # CI and release GitHub Actions workflows
```

### Local Data Storage

- **App settings:** `<os.UserConfigDir()>/RogueMonkey/config.json` (`workspacePath`, `autoSave`, `activeEnvironmentId`, `sidebarWidth`, `theme`; automatically migrates legacy `RequestMonkey/config.json` on first launch).
- **Workspace data:** Atomic, indented JSON files (`schemaVersion: 1`):
  - Collections & saved requests: `<workspace>/collections/<id>.json`
  - Environments & variables: `<workspace>/environments/<id>.json`

---

## Getting Started

### Prerequisites

- **Go** `1.26+` (see [go.mod](go.mod))
- **Node.js** `22+` and **npm**
- **Wails v3 CLI:**
  ```bash
  go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0
  ```
- **Linux only:** GTK 4 and WebKitGTK 6.0 development headers:
  ```bash
  sudo apt-get install -y pkg-config libgtk-4-dev libwebkitgtk-6.0-dev
  ```

### Run & Build

```bash
# 1. Install frontend dependencies
npm --prefix frontend install

# 2. Run in development mode (hot reload)
wails3 dev

# 3. Build a production desktop binary (outputs to bin/)
wails3 build
```

### Verification Commands

```bash
# Regenerate TypeScript bindings after changing exported structs/methods in services/
wails3 generate bindings -clean=true -ts -i

# Go checks & tests
gofmt -l *.go internal services
go vet ./...
go test -race ./...

# Frontend tests, typecheck & production bundle
npm --prefix frontend test
cd frontend && npx tsc --noEmit
npm --prefix frontend run build

# Release & installer script tests + dry-run version bump
node --test scripts/bump-version.test.mjs scripts/installer-scripts.test.mjs
node scripts/bump-version.mjs --dry-run patch
```

---

## CI & Releases

### Continuous Integration ([.github/workflows/ci.yml](.github/workflows/ci.yml))

Runs automatically on pushes and pull requests to `main`:

- **Go:** `gofmt`, `go vet`, `golangci-lint`, `go test -race ./...`, and TypeScript binding freshness check.
- **Frontend & Scripts:** `npm ci`, `npx tsc --noEmit`, `npm test`, `node --test scripts/bump-version.test.mjs scripts/installer-scripts.test.mjs`, and `npm run build`.
- **Desktop Build & Packaging:** `wails3 build` across `ubuntu-latest` and `windows-latest`, plus Windows NSIS installer compilation (`user` & `machine` scopes) and Linux `.deb`/`.rpm` packaging verification (with an optional `macos-15` build via `workflow_dispatch` → `include_macos`).

### Release Pipeline ([.github/workflows/release.yml](.github/workflows/release.yml))

1. **Manual workflow dispatch (recommended):** Run **Actions → Release → Run workflow**, choose `patch`, `minor`, `major`, or `custom` (e.g. `1.0.0`), and optionally enable `include_macos`. The pipeline verifies tests, bumps all version manifests via [scripts/bump-version.mjs](scripts/bump-version.mjs), commits `chore(release): vX.Y.Z`, pushes the annotated tag, builds installers, and publishes the GitHub Release with `SHA256SUMS.txt` and auto-generated notes.
2. **Tag push:** Pushing any `v*.*.*` tag triggers verification, Windows & Linux installer packaging, and GitHub Release publication automatically.

---

## License

Released under the [MIT License](LICENSE).
