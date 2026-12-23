<p align="center">
  <img src="docs/logo.png" alt="RequestMonkey logo" width="260" />
</p>

<h1 align="center">RequestMonkey</h1>

<p align="center">
  <a href="https://github.com/guilhermec94/request-monkey/actions/workflows/ci.yml">
    <img src="https://github.com/guilhermec94/request-monkey/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://github.com/guilhermec94/request-monkey/actions/workflows/release.yml">
    <img src="https://github.com/guilhermec94/request-monkey/actions/workflows/release.yml/badge.svg" alt="Release" />
  </a>
</p>

<p align="center">
  A fast, lightweight, local-first desktop HTTP client built as a focused alternative to Postman.<br />
  Powered by <strong>Wails v3 (Go)</strong> and <strong>React + TypeScript (Vite)</strong>.
</p>

## Core Principles

- **No account required:** 100% offline and local-first, with zero telemetry or cloud dependency.
- **Plain, inspectable data:** Collections, requests, and environments are stored as readable, Git-friendly JSON files in a workspace folder you choose.
- **Native HTTP execution:** All HTTP requests execute in Go (`net/http`), avoiding browser CORS and restricted header limits.
- **Minimalist by design:** Focused on organizing and running HTTP requests quickly without bloat.

## Download & Install

You can download and install **RequestMonkey** for **Windows**, **macOS**, and **Linux** from the [GitHub Releases](https://github.com/guilhermec94/request-monkey/releases) page:

- **Windows (x64):** Download and run `RequestMonkey-<version>-windows-amd64-installer.exe` to install, or download `RequestMonkey-<version>-windows-amd64-portable.exe` to run without installing.
- **macOS (Apple Silicon & Intel):** When included in a release, download `RequestMonkey-<version>-macos-universal.dmg`, open it, and drag **RequestMonkey** to your **Applications** folder (or build locally with `wails3 task darwin:package:dmg`).
- **Linux (x64):** Download and install the `.deb` package (Ubuntu/Debian) or `.rpm` package (Fedora/RHEL), or download `RequestMonkey-<version>-linux-amd64.AppImage`, make it executable (`chmod +x`), and run it.

Each release also includes a `SHA256SUMS.txt` file to verify download integrity.

## Features (v1 MVP)

- **HTTP Execution:** Send `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, and `OPTIONS` requests with timeout and in-flight cancellation.
- **Params, Headers & Bodies:** Key-value editors with per-row enable/disable toggles; `None`, `Raw` (JSON, Text, XML with CodeMirror 6), `x-www-form-urlencoded`, and `multipart/form-data` (text fields + local file paths via native OS picker).
- **Authentication:** `None`, `Basic Auth`, and `Bearer Token` (with manual `Authorization` header precedence).
- **Response Viewer:** Status code/text, elapsed time, payload size, formatted/raw JSON body viewer, and response headers tab.
- **Workspaces, Collections & Auto-Save:** Local workspace folder selection & switching, full CRUD for collections and saved requests, inline save-state indicators (`Unsaved`, `Saving...`, `Saved`, `Save failed`), and an optional 5-second debounced auto-save toggle that flushes pending edits on switch or close.
- **Environments & Variables:** Full CRUD for environments and enabled/disabled variables, global active environment selector, single-pass `{{var_name}}` interpolation across all request fields (with unresolved-variable warnings), and fresh-per-send built-in dynamic variables (`{{$uuid}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`).
- **Import & Export:** Versioned RequestMonkey-native JSON (`schemaVersion: 1`) export and collision-safe import for collections, environments, and bundles via native OS file dialogs.
- **Desktop Polish:** Global keyboard shortcuts (`Ctrl/Cmd+Enter` to send even from the raw body editor, `Ctrl/Cmd+S` to save) and dynamic window title reflecting the active request and unsaved state.

See [docs/SPEC.md](docs/SPEC.md) for the full product specification and [docs/BACKLOG.md](docs/BACKLOG.md) for the roadmap (including upcoming v2 OpenAPI viewer and v3 local mock servers).

## Tech Stack & Architecture

- **Desktop shell:** [Wails v3](https://v3.wails.io/) (Go)
- **HTTP engine & storage (`internal/`):** Pure Go packages (`internal/httpclient`, `internal/storage`) with no Wails dependencies.
- **Service adapters (`services/`):** Thin Go service layer exposed to the frontend (`HTTPService`, `WorkspaceService`), with interface-based TypeScript bindings generated into `frontend/bindings/`.
- **Frontend (`frontend/`):** React 18, TypeScript, Vite, Tailwind CSS v4, and CodeMirror 6.

### Local Data Storage

- **App settings:** Minimal settings file stored at `<os.UserConfigDir()>/RequestMonkey/config.json` (remembers `workspacePath`, `autoSave`, and `activeEnvironmentId`).
- **Workspace data:** Persisted atomically as indented JSON files (`schemaVersion: 1`):
  - Collections & saved requests: `<workspace>/collections/<id>.json`
  - Environments & variables: `<workspace>/environments/<id>.json`

## Prerequisites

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

## Getting Started

1. Install frontend dependencies:
   ```bash
   npm --prefix frontend install
   ```
2. Run in development mode (hot reload):
   ```bash
   wails3 dev
   ```
3. Build a production desktop binary (outputs to `bin/`):
   ```bash
   wails3 build
   ```

## Verification & Development Commands

```bash
# Regenerate TypeScript bindings after changing exported structs/methods in services/
wails3 generate bindings -clean=true -ts -i

# Go checks & tests
gofmt -l main.go main_test.go internal services
go vet ./...
go test -race ./...

# Frontend tests, typecheck & production bundle
npm --prefix frontend test
cd frontend && npx tsc --noEmit
npm --prefix frontend run build

# Release script tests & dry-run version bump
node --test scripts/bump-version.test.mjs
node scripts/bump-version.mjs --dry-run patch
```

## CI & Releases

### Continuous Integration ([.github/workflows/ci.yml](.github/workflows/ci.yml))

Runs automatically on pushes and pull requests to `main`:

- **Go:** `gofmt`, `go vet`, `golangci-lint`, `go test -race ./...`, and TypeScript binding freshness check.
- **Frontend & Scripts:** `npm ci`, `npx tsc --noEmit`, `npm test`, `node --test scripts/bump-version.test.mjs`, and `npm run build`.
- **Desktop Build:** Full `wails3 build` matrix across `ubuntu-latest` and `windows-latest` (with an optional `macos-15` build via `workflow_dispatch` → `include_macos`).

### Release Pipeline ([.github/workflows/release.yml](.github/workflows/release.yml))

Supports two release flows:

1. **Manual workflow dispatch (recommended):** Run **Actions → Release → Run workflow** and select `patch`, `minor`, `major`, or `custom` (with an explicit version such as `1.0.0`), plus optional `include_macos` to also build the macOS Universal `.dmg`. The pipeline verifies tests, bumps all version manifests via [scripts/bump-version.mjs](scripts/bump-version.mjs), commits `chore(release): vX.Y.Z`, pushes the annotated `vX.Y.Z` tag, builds installers for Windows and Linux (plus macOS when enabled), and publishes the GitHub Release with `SHA256SUMS.txt` and auto-generated release notes.
2. **Tag push:** Pushing any `v*.*.*` tag triggers the verification, Windows & Linux installer build matrix, and GitHub Release publication automatically.
