# RequestMonkey

[![CI](https://github.com/guilhermec94/request-monkey/actions/workflows/ci.yml/badge.svg)](https://github.com/guilhermec94/request-monkey/actions/workflows/ci.yml)

A fast, lightweight, local-first desktop HTTP client built as a focused alternative to Postman. Powered by **Wails v3 (Go)** and **React + TypeScript (Vite)**.

## Core Principles

- **No account required:** 100% offline and local-first, with zero telemetry or cloud dependency.
- **Plain, inspectable data:** Collections and saved requests are stored as readable, Git-friendly JSON files in a workspace folder you choose.
- **Native HTTP execution:** All HTTP requests execute in Go (`net/http`), avoiding browser CORS and restricted header limits.
- **Minimalist by design:** Focused on organizing and running HTTP requests quickly without bloat.

## Current Features (MVP Progress)

- Execute `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, and `OPTIONS` requests with timeout and in-flight cancellation.
- Configurable query parameters and custom headers with per-row enable/disable toggles.
- Request body editor supporting `None`, `Raw` (JSON, Text, XML with CodeMirror 6), `x-www-form-urlencoded`, and `multipart/form-data` (text fields + local file paths via native OS picker).
- Authentication support for `None`, `Basic Auth`, and `Bearer Token` (with manual `Authorization` header precedence).
- Response viewer with status code/text, elapsed time, payload size, formatted/raw JSON body viewer, and response headers tab.
- Local workspace folder selection & switching, plus full CRUD for collections and saved requests (expandable sidebar, open, save with `Ctrl+S`, Save As, duplicate, rename, delete, and unsaved-changes indicators).

See [docs/SPEC.md](docs/SPEC.md) for the full product specification and [docs/BACKLOG.md](docs/BACKLOG.md) for the roadmap and slice-by-slice progress.

## Tech Stack & Architecture

- **Desktop shell:** [Wails v3](https://v3.wails.io/) (Go)
- **HTTP engine & storage (`internal/`):** Pure Go packages (`internal/httpclient`, `internal/storage`) with no Wails dependencies.
- **Service adapters (`services/`):** Thin Go service layer exposed to the frontend (`HTTPService`, `WorkspaceService`), with interface-based TypeScript bindings generated into `frontend/bindings/`.
- **Frontend (`frontend/`):** React 18, TypeScript, Vite, Tailwind CSS v4, and CodeMirror 6.

### Local Data Storage

- **App settings:** Minimal settings file stored at `<os.UserConfigDir()>/RequestMonkey/config.json` (remembers the active workspace path).
- **Workspace data:** Each collection is persisted atomically as an indented JSON file at `<workspace>/collections/<id>.json` (`schemaVersion: 1`).

## Prerequisites

- **Go** `1.26+` (see [go.mod](go.mod))
- **Node.js** `22+` and **npm**
- **Wails v3 CLI:**
  ```bash
  go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0
  ```
- **Linux only:** GTK 3 and WebKit2GTK development headers:
  ```bash
  sudo apt-get install -y pkg-config libgtk-3-dev libwebkit2gtk-4.1-dev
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

# Frontend typecheck & production bundle
cd frontend && npx tsc --noEmit
npm --prefix frontend run build
```

## CI

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs automatically on pushes and pull requests to `main`:

- **Go:** `gofmt`, `go vet`, `golangci-lint`, `go test -race ./...`, and TypeScript binding freshness check.
- **Frontend:** `npm ci`, `npx tsc --noEmit`, and `npm run build`.
- **Desktop Build:** Full `wails3 build` matrix across `ubuntu-latest`, `windows-latest`, and `macos-latest`.
