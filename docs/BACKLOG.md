# RequestMonkey — Backlog

Work through **one slice per session**. Keep each slice vertical, testable, and small enough for a single reviewed commit. Do not plan v2/v3 slices in detail until v1 is done.

## v1 — MVP

- [x] **Slice 01: Verification baseline & app shell**
  - Configure Tailwind CSS and confirm the full verification pipeline passes (`go test ./...`, `go vet ./...`, `tsc --noEmit`, frontend build).
  - Build a minimal empty app layout (sidebar placeholder, request bar/editor area, response area).
  - Add one smoke test in Go and remove unused Wails template boilerplate.

- [x] **Slice 02: Execute a basic GET request**
  - Create `internal/httpclient` (pure Go) to send a `GET` request with a sensible default timeout and return status code, status text, body, elapsed time (ms), and size (bytes).
  - Expose it through `services/http_service.go` and regenerate TS bindings.
  - UI: URL input, Send button (with loading state and Cancel button), and raw response panel (status, time, size, body, or error message).
  - Tests: `httptest` coverage for 200 OK, non-2xx status, network/invalid URL error, and cancellation/timeout.

- [ ] **Slice 03: HTTP methods, query params & response headers**
  - Support `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`.
  - Add reusable key-value table component (key, value, enabled checkbox, delete row) for query params and request headers.
  - Append enabled query params cleanly in Go (preserving any params already in the URL) and send enabled headers.
  - Add response tabs: `Body` and `Headers`.
  - Tests: verify method forwarding, enabled/disabled query params, and custom headers with `httptest`.

- [ ] **Slice 04: Request body & formatted JSON response**
  - Add `Body` tab to request editor: `None`, `Raw` (JSON, Text, XML — sets `Content-Type` if not manually overridden), and `x-www-form-urlencoded`.
  - Integrate CodeMirror 6 for the raw body editor and response viewer, with JSON syntax highlighting and pretty-printing (plus Raw/Pretty toggle).
  - Tests: verify body payloads and `Content-Type` behavior for each mode.
  
- [ ] **Slice 04b: Multipart form-data (file uploads)**
  - Add `multipart/form-data` option to the `Body` tab with a table supporting `text` and `file` rows (plus enable/disable toggle).
  - Use Wails v3 native open file dialog to pick attached files and store only their file paths on the request.
  - Build the MIME multipart payload in `internal/httpclient` (letting Go's `multipart.Writer` set the boundary `Content-Type` header) and return a clear error if a file does not exist or cannot be read.
  - Tests: `httptest` coverage verifying mixed text + file fields (using `t.TempDir()`) and missing-file error handling.

- [ ] **Slice 05: Authentication (Basic & Bearer Token)**
  - Add `Auth` tab to request editor: `None`, `Basic Auth` (username/password), and `Bearer Token`.
  - Apply the appropriate `Authorization` header in `internal/httpclient` (explicitly document precedence if the user also adds a manual `Authorization` header).
  - Tests: verify Base64 encoding for Basic Auth, Bearer formatting, and `None`.

- [ ] **Slice 06: Workspace selection, local storage & Collections CRUD**
  - Persist the selected workspace path in a minimal app config file under `os.UserConfigDir()`.
  - Prompt the user to choose a workspace folder on first launch (via Wails v3 native directory dialog) and provide an option to switch workspaces later.
  - Define domain models and JSON persistence under `internal/storage` inside the chosen workspace folder (atomic file writes to avoid corruption).
  - Expose `services/collection_service.go` for listing, creating, renaming, and deleting collections.
  - UI: sidebar showing the active workspace name and collections with create, rename, and delete (with confirmation) actions.
  - Tests: unit tests using `t.TempDir()` covering CRUD, workspace reload persistence, and missing-workspace handling.

- [ ] **Slice 07: Saved requests CRUD inside collections**
  - Add methods to create, load, update (Save), duplicate (Save As), rename, and delete requests inside a collection.
  - UI: expandable collections listing their requests; clicking loads a request into the editor; Save button (plus `Ctrl+S`) and unsaved-changes indicator.
  - Tests: CRUD round-trip preserving method, URL, params, headers, body, and auth.

- [ ] **Slice 07b: Auto-save (optional, 5s)**
  - Add an `autoSave` boolean flag (default: `true`) to the minimal app config file under `os.UserConfigDir()` and expose read/update via a service method.
  - Add a subtle `Auto-save` toggle in the UI and update the request status indicator (`Unsaved`, `Saving...`, `Saved`, `Save failed`).
  - When enabled, automatically save the active request **5 seconds after the last edit** (debounced) only when dirty and only for requests already stored in a collection.
  - Cancel the pending timer on manual save (`Ctrl+S`), and flush pending changes targeting the previous request ID before switching to another request or closing the window (preventing stale writes across requests).
  - On save failure, keep the request marked dirty, show a non-blocking `Save failed` error indicator, and do not trigger modal alerts.
  - Tests: verify config persistence of `autoSave` in Go, and frontend unit tests (or clean extracted hook/helper tests) covering debounce timing, skipping when not dirty, cancellation on manual save, and flushing on request switch.

- [ ] **Slice 08: Environments CRUD & active selector**
  - Extend `internal/storage` and expose `services/environment_service.go` for creating, listing, updating, renaming, and deleting environments (each holding enabled/disabled key-value variables).
  - UI: active environment dropdown in the top bar (including `None`) and a simple modal/panel to manage environments and their variables.
  - Persist the last selected active environment (or default to `None` cleanly if deleted).
  - Tests: environment CRUD and reload persistence using `t.TempDir()`.

- [ ] **Slice 09: Variable interpolation**
  - Create `internal/vars` (pure Go) to resolve `{{var_name}}` placeholders against the active environment (enabled variables only).
  - Apply resolution right before execution (without mutating the saved request) across the configured fields from `SPEC.md`.
  - Return a clear warning/indicator when a placeholder cannot be resolved.
  - Tests: single/multiple replacements, disabled variables ignored, missing variables detected, empty environment, and non-mutation of original request.

- [ ] **Slice 10: Built-in dynamic variables**
  - Support `{{$uuid}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, and `{{$randomInt}}` evaluated fresh on every request execution.
  - Tests: format validation and uniqueness/determinism with injected clock/RNG or pattern checks.

- [ ] **Slice 11: Export (collection, environment, or bundle)**
  - Define `schemaVersion: 1` export payload supporting `collection`, `environment`, and `bundle` (collection + selected environments).
  - Use Wails v3 native save file dialog to write the JSON file.
  - UI: export dialog/menu allowing the user to pick what to export, with a brief plain-text warning whenever environments are included.
  - Tests: serialization output and schema fields for all three export types.

- [ ] **Slice 12: Import (collection, environment, or bundle)**
  - Parse and validate `schemaVersion: 1` JSON files (reject unknown versions, malformed JSON, or missing required fields with clear errors).
  - Use Wails v3 native open file dialog to select a file and import its contents without overwriting existing items (new IDs + safe name suffix on collision).
  - UI: import button, clear success summary (e.g., what was imported), and clear error feedback on failure.
  - Tests: valid imports for all three types, malformed/unsupported inputs, and collision handling.

- [ ] **Slice 13: v1 polish & smoke check**
  - Verify `wails3 build` produces a clean working binary.
  - Check edge cases: empty states, deleting the active request/environment, keyboard shortcuts (`Ctrl+Enter` to send, `Ctrl+S` to save), and window title.
  - Fix minor UX rough edges discovered during a full manual walkthrough.

---

## Future (Unscoped)
- **v2:** OpenAPI specification viewer (servers, paths, operations, requests, responses, security).
- **v3:** Local mock servers generated from OpenAPI specifications with dummy response data.