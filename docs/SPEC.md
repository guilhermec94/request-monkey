# RequestMonkey — Specification

## Overview
RequestMonkey is a fast, lightweight, local-first desktop HTTP client built as a focused alternative to Postman.

## Problem
Postman has become slow to start and increasingly locked behind mandatory accounts, cloud sync, and bloated collaboration features. Developers often just need a snappy, offline-ready tool to organize and run HTTP requests without signing in.

## Core Principles
- **No account required:** 100% offline and local-first. Zero telemetry, zero cloud dependency.
- **Fast and lightweight:** Quick startup, minimal overhead, snappy UI.
- **Plain, inspectable data:** Stored locally as readable JSON files on disk. No embedded database in v1.
- **Minimalist by design:** Only build what earns its place.

## Tech Stack & Architecture
- **Desktop shell:** Wails v3 (Go)
- **Backend / HTTP engine:** Pure Go under `internal/` (using `net/http`), exposed through thin adapters in `services/`.
- **Frontend:** React + TypeScript (Vite) + Tailwind CSS.
- **Code/JSON editor:** CodeMirror 6.
- **Storage:** Local JSON files inside a **user-chosen workspace folder** (easy to inspect and version with Git). The app stores only a minimal settings file (e.g., last opened workspace path and active environment) in the OS user config directory (`os.UserConfigDir()`). On first launch (or if the saved folder is missing), prompt the user to select or create a workspace folder.

---

## v1 Scope (MVP)

### 1. Request Management & Execution
- Full CRUD for HTTP requests (create, view, edit, duplicate/save as, delete) inside collections.
- Support standard HTTP methods: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`.
- Configurable request parts:
  - **Query parameters:** key-value table with enable/disable toggle.
  - **Headers:** key-value table with enable/disable toggle.
  - **Body:** `none`, `raw` (JSON, plain text, XML), `application/x-www-form-urlencoded`, and `multipart/form-data` (text fields and file attachments chosen via native OS file dialog). Requests store local **file paths**, not binary file contents; if an attached file is missing at send time, fail cleanly with a clear error.
  - **Authentication:** `None`, `Basic Auth` (username/password), and `Bearer Token`.
- Execute requests via Go (avoiding browser CORS and restricted header limits) and display:
  - Status code and status text.
  - Response time (ms) and response size.
  - Response headers.
  - Response body (raw and pretty-printed JSON).
  - Clear error messages for network failures, invalid URLs, or timeouts.
  - Ability to cancel an in-flight request.

### 2. Collections
- Full CRUD for collections (create, rename, delete).
- Organize saved requests inside collections via a sidebar.
- Flat list of requests per collection in v1 (nested folders deferred).
- Unsaved-changes (dirty) indicator for the currently open request.
- Save-state indicator for the currently open request (`Unsaved`, `Saving...`, `Saved`, or `Save failed`).
- Optional **auto-save** toggle (persisted in the app's minimal config file under `os.UserConfigDir()`). When enabled, automatically saves dirty changes to the currently open saved request after **5 seconds of inactivity** (debounced), and flushes pending changes before switching requests or closing the app. Manual save (`Ctrl+S` / Save button) always remains available for immediate saves.

### 3. Environments & Variables
- Full CRUD for environments (create, rename, delete) and their key-value variables (with enable/disable toggle).
- Select a single active environment globally (or `None`).
- Interpolate `{{variable_name}}` placeholders before sending a request across **all** configurable fields:
  - URL
  - Query parameters
  - Headers
  - Request body (raw, `x-www-form-urlencoded` values, and `multipart/form-data` text fields)
  - Auth fields (Basic username/password, Bearer token)
- Clearly highlight or handle unresolved variables (e.g., show an error/warning before sending or visually indicate missing keys).
- Built-in dynamic variables evaluated fresh at send time: `{{$uuid}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`.

### 4. Import & Export
- Use a single versioned, RequestMonkey-native JSON format (`schemaVersion: 1`) with an explicit `type`:
  - `collection` — exports/imports a single collection (with its requests).
  - `environment` — exports/imports a single environment (with its variables).
  - `bundle` — exports/imports a collection together with one or more selected environments.
- Export via native OS save dialog. Show a brief reminder when exporting environments (values are stored in plain text).
- Import via native OS open dialog with schema validation and clear error feedback.
- On import, handle name/ID conflicts safely (e.g., never silently overwrite an existing collection or environment; generate a new ID or append a suffix like `(imported)`).

---

## Non-Goals (Out of Scope for v1)
- User accounts, login, cloud sync, or team workspaces.
- Nested folders inside collections.
- Request history / audit log.
- Pre-request or post-response scripting (e.g., JS tests).
- OAuth 2.0 flows, Digest Auth, AWS SigV4, or client certificates.
- Secret masking / encrypted credential storage.
- Importing/exporting Postman v2.1 collections, Insomnia files, or cURL commands.
- Non-HTTP protocols: GraphQL, WebSockets, gRPC, SSE.
- OpenAPI viewing and mock servers (planned for v2/v3).
- Multiple open tabs (single active request editor in v1).

---

## Future Roadmap (High-Level Only)
- **v2 — OpenAPI Viewer:** Import/open an OpenAPI specification (JSON/YAML) and browse it in a structured view: servers, paths, operations, requests, responses, and security schemes.
- **v3 — OpenAPI Mock Server:** Spin up local mock HTTP servers directly from an OpenAPI specification, auto-generating realistic dummy response payloads based on schemas.