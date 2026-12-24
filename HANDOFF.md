# Handoff

- **Last completed slice:** Slice 22 — Authentication per collection (v2)
- **Commit:** `feat: add collection-level authentication and request auth inheritance` (previous: `docs: add Slice 24 for in-place installer updates`)
- **Current state:**
  - **v1 MVP (Slices 01–13)** and **v2 Slices 14–22** in `docs/BACKLOG.md` are complete and verified.
  - **Slice 22:**
    - `internal/storage/types.go`, `internal/storage/collections.go`, `internal/storage/requests.go`: Extended `Collection` (`schemaVersion: 1`) with `Auth RequestAuth`, added auth type constants (`none`, `basic`, `bearer`, `inherit`) and `ErrInvalidAuthType`, defaulted legacy/missing collection `auth` to `none` on load, and added `Store.GetCollectionAuth` and `Store.UpdateCollectionAuth` (rejecting `"inherit"` and unsupported types at collection level).
    - `internal/storage/import.go`, `internal/storage/postman.go`: Validated and round-tripped `Collection.Auth` in native collection/bundle export & import (defaulting omitted `auth` in legacy exports to `none`), and updated the Postman Collection v2.1 importer to persist collection-level auth in `Collection.Auth` and set requests inheriting collection auth to `inherit` while preserving folder-level auth inheritance and non-leakage on `noauth`/unsupported folders.
    - `services/workspace_types.go`, `services/workspace_mapper.go`, `services/workspace_service.go`, `services/http_types.go`, `services/http_service.go`, `frontend/bindings/`: Added `Auth` to `CollectionSummary`, exposed `WorkspaceService.UpdateCollectionAuth`, added optional `CollectionID` to `HTTPRequest`, resolved `inherit` auth in `HTTPService.SendRequest` before `httpclient.InterpolateRequest` (preserving variable/dynamic interpolation, non-mutation of saved files, and manual `Authorization` header precedence), and regenerated TS bindings.
    - `frontend/src/utils/interpolation.ts`, `frontend/src/components/AuthEditor.tsx`, `frontend/src/components/RequestPanel.tsx`, `frontend/src/components/EnvironmentManagerModal.tsx`, `frontend/src/components/VariableTooltip.tsx`, `frontend/src/App.tsx`: Added `normalizeCollectionAuth` / `resolveEffectiveAuth` and inherited-auth unresolved variable scanning, evolved the top-bar `Manage` modal into a shared tabbed manager (**Environments** and **Collection Auth**) with `VariableInput` highlighting, added `Inherit from collection` to `AuthEditor` (disabled on unsaved scratchpads, defaulted for newly created collection requests, with read-only summary and quick link to the Collection Auth tab), and passed `collectionId` on send.
    - `internal/storage/store_test.go`, `internal/storage/import_test.go`, `internal/storage/postman_test.go`, `services/workspace_service_test.go`, `services/http_service_test.go`, `frontend/src/utils/interpolation.test.mjs`: Added Go and frontend unit tests covering collection auth CRUD/validation/legacy loading, native export/import round-trip, Postman v2.1 collection auth + folder override inheritance, HTTP send/interpolation/precedence for inherited auth, and frontend effective-auth & unresolved-variable helpers.
  - Full verification (`gofmt -l`, `go vet ./...`, `go test -count=1 ./...`, `tsc --noEmit`, `npm --prefix frontend test`, `npm --prefix frontend run build`) passes cleanly.
- **Decisions made:**
  - Collection-level auth allows only `none`, `basic`, and `bearer` (`UpdateCollectionAuth` and native import validation reject `inherit` or unknown types; legacy on-disk collections missing `auth` normalize to `none`).
  - `HTTPService.SendRequest` resolves `inherit` auth from persisted collection auth before `httpclient.InterpolateRequest`, keeping `internal/httpclient` pure and automatically applying active-environment/dynamic interpolation, unresolved-variable reporting, and Slice 05 manual `Authorization` header precedence.
  - Postman Collection v2.1 requests without explicit `auth` inherit from the collection (`type: "inherit"`) unless an ancestor folder explicitly defines auth (`basic`, `bearer`, `noauth`, or unsupported), in which case folder-level auth resolution remains intact without leaking collection auth.
- **Exact next step:**
  1. Implement **Slice 23 — Auto-complete of env vars** from `docs/BACKLOG.md` (inline `{{` autocomplete popover in `VariableInput` and CodeMirror 6 autocomplete in the raw body editor for enabled/disabled active-environment variables and built-in dynamic variables).
- **Relevant files:**
  - `internal/storage/collections.go`
  - `internal/storage/postman.go`
  - `services/http_service.go`
  - `services/workspace_service.go`
  - `frontend/src/components/AuthEditor.tsx`
  - `frontend/src/components/EnvironmentManagerModal.tsx`
  - `frontend/src/utils/interpolation.ts`
  - `docs/BACKLOG.md`
