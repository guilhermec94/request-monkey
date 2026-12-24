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

- [x] **Slice 03: HTTP methods, query params & response headers**
  - Support `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`.
  - Add reusable key-value table component (key, value, enabled checkbox, delete row) for query params and request headers.
  - Append enabled query params cleanly in Go (preserving any params already in the URL) and send enabled headers.
  - Add response tabs: `Body` and `Headers`.
  - Tests: verify method forwarding, enabled/disabled query params, and custom headers with `httptest`.

- [x] **Slice 04: Request body & formatted JSON response**
  - Add `Body` tab to request editor: `None`, `Raw` (JSON, Text, XML — sets `Content-Type` if not manually overridden), and `x-www-form-urlencoded`.
  - Integrate CodeMirror 6 for the raw body editor and response viewer, with JSON syntax highlighting and pretty-printing (plus Raw/Pretty toggle).
  - Tests: verify body payloads and `Content-Type` behavior for each mode.
  
- [x] **Slice 04b: Multipart form-data (file uploads)**
  - Support `multipart/form-data` in the Body tab with enabled/disabled text and file rows.
  - Pick files via the native open dialog and store only local file paths on the request, not file contents.
  - Fail cleanly with a clear error if an attached file is missing or unreadable when sending.
  - Tests covering mixed text/file uploads and missing-file errors.

- [x] **Slice 05: Authentication (Basic & Bearer Token)**
  - Add an Auth tab supporting None, Basic Auth (username/password), and Bearer Token.
  - Apply the `Authorization` header on send, with clear precedence if the user also sets one manually.
  - Tests covering Basic, Bearer, None, and header precedence.

- [x] **Slice 06: Workspace & Collections CRUD**
  - Prompt the user to pick a workspace folder on first launch, remember it across restarts, and allow switching later.
  - Store collections as readable JSON files inside that folder without corrupting files if a write is interrupted.
  - Sidebar showing the active workspace and collections with create, rename, and delete (with confirmation).
  - Tests covering CRUD, persistence across reloads, and a missing workspace folder.

- [x] **Slice 07: Saved requests CRUD**
  - Create, open, save, duplicate (Save As), rename, and delete requests inside a collection.
  - Expandable collections in the sidebar; clicking loads a request into the editor.
  - Manual save (`Ctrl+S` / button) with a clear indicator when the open request has unsaved changes.
  - Tests ensuring saved requests preserve all fields (method, URL, params, headers, body, auth) across reloads.

- [x] **Slice 07b: Auto-save (optional, 5s)**
  - Add an optional `Auto-save` toggle remembered across restarts (default: on).
  - When enabled, save already-saved requests automatically 5 seconds after the last edit, only when dirty.
  - Show save state inline (`Unsaved`, `Saving...`, `Saved`, `Save failed`); on failure, keep it marked unsaved without blocking popups.
  - Cancel pending saves on manual save, and flush pending changes to the original request before switching requests or closing the app.
  - Tests covering toggle persistence, debounce timing, skipping clean requests, manual-save cancellation, and flushing on switch.

- [x] **Slice 08: Environments CRUD & active selector**
  - Create, rename, edit, and delete environments, each with enabled/disabled key-value variables.
  - Global dropdown in the top bar to pick the active environment (or `None`), persisted across restarts (falling back to `None` if deleted).
  - Simple UI to manage environments and their variables.
  - Tests covering CRUD and persistence across reloads.

- [x] **Slice 09: Variable interpolation**
  - Resolve `{{var_name}}` placeholders using only enabled variables from the active environment right before sending (never mutating the saved request).
  - Apply across all fields: URL, query params, headers, body (raw, urlencoded, and multipart text fields), and auth.
  - Clearly indicate or warn when a placeholder cannot be resolved.
  - Tests covering replacements across fields, disabled/missing variables, no active environment, and non-mutation of the saved request.

- [x] **Slice 10: Built-in dynamic variables**
  - Support `{{$uuid}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, and `{{$randomInt}}`, generated fresh on every send.
  - Tests verifying output format and fresh values across executions.

- [x] **Slice 11: Export (collection, environment, or bundle)**
  - Export a single collection, a single environment, or a bundle (collection + selected environments) using a versioned, RequestMonkey-native JSON format.
  - Pick the destination via the native save dialog, and show a brief warning that exported environment values are stored in plain text.
  - Tests covering the exported payload for all three types.

- [x] **Slice 12: Import (collection, environment, or bundle)**
  - Pick a file via the native open dialog, validate format and version, and show clear errors for invalid or unsupported files.
  - Import safely without silently overwriting existing collections or environments (avoid ID and name collisions).
  - Show a short summary of what was imported.
  - Tests covering valid imports for all three types, invalid inputs, and collision handling.

- [x] **Slice 13: v1 polish & smoke check**
  - Confirm the production build produces a clean, working binary.
  - Run a full manual walkthrough and fix rough edges (empty states, deleting the active request/environment, `Ctrl+Enter` to send, `Ctrl+S` to save, window title).

## v2
- [x] **Slice 14: UI polish & window title**
  - Make the left sidebar resizable by dragging, with sensible minimum and maximum widths (without breaking the request/response layout).
  - Remember the sidebar width across restarts.
  - Remove the duplicated app title from the top-left corner inside the app; display `Request Monkey` (with a space) only in the native window title bar.
  - App log on windows task bar is not updated. Must use the new one.

- [x] **Slice 15: Postman collection importer**
  - Import Postman Collection v2.1 JSON files via the native open dialog (via the existing import flow detect if is native JSON or Postman), converting them to the RequestMonkey schema and saving them.
  - Show the imported collection in the sidebar, avoiding silent overwrites or ID/name collisions when importing the same collection again.
  - Flatten nested Postman folders into the collection using a readable prefix (e.g., `Folder / Request Name`).
  - Convert supported fields (method, URL, query params, headers, supported bodies, Basic/Bearer auth including collection/folder auth inheritance, and collection-level variables imported as an environment) and skip unsupported features (scripts, other auth types, GraphQL, binary file bodies, examples) without failing the import.
  - Show import results, errors, and a clear, readable summary of skipped features inside the dismissible `ImportResultModal`.
  - Tests covering valid v2.1 import, nested folders, auth inheritance, collection variables, skipped unsupported features, collision handling on re-import, and invalid JSON or unsupported Postman versions.

- [x] **Slice 16: Inline variable highlighting**
  - Visually highlight `{{variable}}` placeholders inline (instead of plain text) across the URL bar, query params, headers, auth fields, form/multipart text fields, and the raw request body editor (CodeMirror).
  - Differentiate resolved variables (from enabled active-environment variables and built-in dynamic variables like `{{$uuid}}`) from unresolved variables with clear color styling.
  - Show a quick hover/focus preview or tooltip indicating the resolved value (or why it is unresolved) without breaking text selection, cursor alignment, or editing performance.
  - Tests covering placeholder tokenization, resolution status classification (resolved, dynamic, unresolved), and edge cases (nested/malformed braces, disabled variables, empty active environment).

- [x] **Slice 17: Request tabs**
  - Allow opening multiple requests from various collections simultaneously in a scrollable tab bar.
  - Clicking a request in the sidebar opens it in a new tab (or focuses its existing tab if already open).
  - Creating a new request (`+` / `New`, creating inside a collection, duplicating, or Save As on a saved request) opens in a new tab.
  - Display each tab title as `Collection / Request` for saved requests (dynamically updated on rename) and `Unsaved Request` for unsaved scratchpad tabs.
  - Track unsaved state, editor sub-tab, and response state per tab, with per-tab close confirmation (`×` / middle-click) when dirty and a fresh empty tab when the last tab is closed.
  - Auto-save persists all dirty saved tabs independently (and flushes all dirty saved tabs on app close, workspace switch, or export).
  - Tests covering tab lifecycle, title formatting, duplicate-focus, dirty tracking, and multi-tab auto-save.

- [x] **Slice 18: Theme refresh & Light/Dark toggle**
  - Replace the high-contrast `#020617` (`slate-950`) dark palette with a softer neutral charcoal palette (`#181a1f` canvas, `#20232a` surfaces, crisp borders and WCAG-readable text hierarchy).
  - Add a full Light theme and a Light/Dark toggle in the top bar, persisted in `config.json` (`GetTheme` / `SetTheme`) with a startup cache to avoid theme flash.
  - Adapt CodeMirror editors, inline `{{variable}}` pills, variable tooltips, scrollbars, HTTP method colors, status badges, and all modals/tables cleanly to both themes.
  - Tests covering Go config persistence/normalization and frontend theme helpers.

- [x] **Slice 19: Postman environment importer**
  - Auto-detect Postman Environment JSON files (e.g., `_postman_variable_scope: "environment"` / `{ name, values: [{ key, value, type, enabled }] }`) in the existing native Import flow alongside RequestMonkey JSON and Postman Collection v2.1.
  - Convert Postman `values` entries into RequestMonkey environment variables (`key`, `value`, `enabled`), handling omitted `enabled` flags (default `true`), non-string values, and reporting clear warnings where relevant (e.g., Postman `secret`-typed variables imported as plain text).
  - Reuse collision-safe import (new IDs and `(imported)` suffix on name collision) and display imported Postman environments clearly in `ImportResultModal` (with a `Postman Environment` badge and updated supported-formats help text).
  - Tests covering valid Postman environment imports (enabled/disabled/secret/non-string values), re-import collision handling, format auto-detection alongside native/collection files, and invalid/malformed payloads.

- [x] **Slice 20: Collection folders & Postman folder tree import**
  - Extend the collection schema (backward-compatible with existing flat collections on disk and in native v1 exports) to support nested folders inside collections, following Postman's recursive folder/request hierarchy.
  - Add folder CRUD in Go (`internal/storage`, `services/`) and the sidebar UI: create folder (at collection root or inside another folder), rename folder, delete folder (with confirmation summarizing affected nested items and open tabs), expand/collapse folders, and create/save/Save As/duplicate requests into any folder (or collection root).
  - Update native RequestMonkey export/import, tab titles / context breadcrumbs, and the **Postman Collection v2.1 importer** so nested Postman folders are preserved as real nested folders instead of being flattened into `Folder / Request Name` prefixes (while keeping folder-level auth inheritance working).
  - Tests covering nested folder CRUD, cascade deletion, backward-compatible loading of existing flat collections, native export/import round-trip with folders, Postman v2.1 nested folder import + auth inheritance, and frontend folder/tab state helpers.

- [x] **Slice 21: Move requests between folders within a collection**
  - Add `MoveRequest(collectionID, requestID, targetFolderID)` in Go (`internal/storage`, `services/`) to move an existing saved request between collection root (`""`) and any nested folder **within the same collection** atomically (preserving request ID, payload, open tabs, and dirty/auto-save state; rejecting cross-collection moves or missing target folders).
  - Add sidebar drag-and-drop so users can drag any request onto a folder or collection root within the same collection (with clear drop-target highlighting and visual rejection/no-op for drops onto other collections or the request's current container).
  - Add a "Move to folder" action on each request row opening a compact destination picker modal listing `Collection root` and all folders within that same collection (pre-selecting or marking the current location), updating breadcrumbs, tab titles, and auto-expanding the destination folder on move.
  - Tests covering Go storage/service `MoveRequest` (root-to-folder, folder-to-nested-folder, folder-to-root, no-op same-parent, invalid/missing targets) and frontend drag/drop & move helper logic.
- [x] **Slice 22: Authentication per collection**
  - Extend the `Collection` schema (`schemaVersion: 1`, backward-compatible with legacy collections missing `auth`, defaulting to `none`) with collection-level `auth` (`None`, `Basic`, `Bearer`) and add backend CRUD (`UpdateCollectionAuth`) in `internal/storage` and `services/`.
  - Evolve the top-bar `Manage` button/modal into a shared manager modal (with tabs/sections for **Environments** and **Collection Auth**) so users can configure auth per collection with `{{variable}}` support and inline variable highlighting.
  - Add a 4th request auth mode **`Inherit from collection`** (`inherit`) alongside `None` (explicit no-auth override), `Basic`, and `Bearer`: newly created requests inside a collection default to `inherit` (existing saved requests keep their stored auth; unsaved scratchpad requests cannot inherit), and selecting `Inherit` in a request's Auth tab displays a read-only summary of the collection's auth with a quick action to open that collection in the Manage modal.
  - Resolve inherited collection auth on send (interpolating `{{variable}}` and built-in dynamic placeholders without mutating saved data, keeping manual `Authorization` header precedence from Slice 05, and surfacing unresolved variables from inherited auth in the request editor).
  - Round-trip `Collection.Auth` in native RequestMonkey collection/bundle export & import, and update the **Postman Collection v2.1 importer** to store Postman collection-level auth in `Collection.Auth` and set requests inheriting collection auth to `inherit` (leaving folder-level auth inheritance behavior intact).
  - Tests covering Go storage/service persistence, backward-compatible loading, native export/import round-trip, Postman v2.1 collection auth import, HTTP send/interpolation/precedence for inherited auth, and frontend effective-auth & unresolved-variable helpers.

- [x] **Slice 23: Auto-complete of env vars**
  - Show inline autocomplete suggestions for environment and dynamic variables everywhere `{{variable}}` placeholders are supported: URL bar, query params, request headers, auth fields (including collection auth), and body text fields (Raw CodeMirror editor, `x-www-form-urlencoded`, and `multipart/form-data` text fields).
  - Trigger on typing `{{` with live filtering as the user types, supporting `ArrowUp`/`ArrowDown` navigation, `Enter`/`Tab` acceptance, click selection, `Escape` dismissal, and smart insertion that avoids duplicating `}}` if already immediately after the cursor.
  - Suggest enabled variables from the active environment, disabled variables from the active environment (visually dimmed with a `Disabled` badge), and the 4 built-in dynamic variables (`{{$uuid}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`, always available even when no environment is active), displaying key + truncated value preview (or description) styled for both Light and Dark themes.
  - Use CodeMirror 6 autocomplete for the raw body editor and a shared lightweight suggestion popover integrated into `VariableInput` for single-line inputs.
  - Tests covering `{{` trigger/token detection at cursor, filtering, suggestion ordering/status metadata (enabled, disabled, dynamic), and cursor-aware replacement with and without existing trailing `}}`.

- [x] **Slice 24: In-place updates in Windows & Linux installers**
  - **Windows NSIS installer (`build/windows/nsis/project.nsi`):**
    - Detect an existing installation via the Uninstall registry key (`DisplayVersion`, `InstallLocation`, or fallback parsed from `UninstallString`) and pre-fill `$INSTDIR` on the directory page with the existing install path so custom install locations are updated in-place instead of duplicated.
    - Show clear upgrade feedback during interactive installs (upgrading from installed version `X` to `Y`, reinstalling/repairing same version, or warning/confirming on downgrade), while staying non-interactive on silent installs (`/S`).
    - Detect if `request-monkey.exe` is running before overwriting files and prompt the user to close it (with retry/abort handling, or clean termination in silent mode) so upgrades never fail mid-install on a locked executable.
    - Perform upgrades in-place—updating `request-monkey.exe`, `uninstall.exe`, shortcuts, shell icon cache, `DisplayVersion`, and persisting `InstallLocation` in the Uninstall registry key—without deleting user config (`%APPDATA%`), WebView2 data, or local workspace folders, and add an optional "Launch RequestMonkey" checkbox on the Finish page (`MUI_FINISHPAGE_RUN`).
  - **Linux `.deb` / `.rpm` packages (`build/linux/nfpm/`):**
    - Ensure `.deb` and `.rpm` packages upgrade cleanly in-place over older installed versions while preserving user config and workspace folders, refreshing both the desktop database and hicolor icon cache (`gtk-update-icon-cache`) in `postinstall.sh`, and adding an upgrade-aware `postremove.sh` (skipping removal-only cleanup on `.deb` `upgrade` / `.rpm` `$1 >= 1`).
  - **Verification:** Compile the NSIS installer with `makensis` (both `user` and `machine` scopes), verify fresh install, upgrade over an older version (default and custom pre-filled path), upgrade while running, silent upgrade (`/S`), and uninstall; validate `nfpm.yaml` and Linux maintainer scripts (`sh -n`, package upgrade checks).
---

## Future (Unscoped)
- **v3:** OpenAPI specification viewer (servers, paths, operations, requests, responses, security).
- **v4:** Local mock servers generated from OpenAPI specifications with dummy response data.