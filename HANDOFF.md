# Handoff

- **Last completed slice:** Slice 20 — Collection folders & Postman folder tree import (v2)
- **Commit:** `feat: add collection folders and Postman folder tree import` (previous: `feat: add Postman environment JSON importer`)
- **Current state:**
  - **v1 MVP (Slices 01–13)** and **v2 Slices 14–20** in `docs/BACKLOG.md` are complete and verified.
  - **Slice 20:**
    - `internal/storage/types.go`, `internal/storage/folders.go`, `internal/storage/collections.go`, `internal/storage/requests.go`: Extended `Collection` (keeping `schemaVersion: 1`, backward-compatible with legacy flat collections on disk) with recursive `Folders []Folder` (`ID`, `Name`, `Folders`, `Requests`, `CreatedAt`, `UpdatedAt`), added folder CRUD (`CreateFolder`, `RenameFolder`, `DeleteFolder` with cascade removal), added `CreateRequestInFolder`, and updated all request operations (`GetRequest`, `UpdateRequest`, `RenameRequest`, `DuplicateRequest`, `DeleteRequest`) to operate across the full folder tree.
    - `internal/storage/import.go`, `internal/storage/postman.go`: Added recursive folder validation, fresh unique ID regeneration across folders/requests, `FolderCount` on `ImportedCollection`, and updated the Postman Collection v2.1 importer to preserve nested Postman folders (including empty folders) as real nested `Folder` trees with unprefixed request names while maintaining folder-level auth inheritance and path-qualified warnings.
    - `services/workspace_types.go`, `services/workspace_mapper.go`, `services/workspace_service.go`, `frontend/bindings/`: Added recursive `FolderSummary`, `CollectionSummary.Folders`/`FolderCount`, `CreateFolder`, `RenameFolder`, `DeleteFolder`, `CreateRequestInFolder`, recursive `RequestCount` on exports, and regenerated TS bindings using `wails3 generate bindings -clean=true -ts -i`.
    - `frontend/src/utils/collectionTree.ts`, `frontend/src/utils/requestTabs.ts`, `frontend/src/utils/import.ts`, `frontend/src/components/CollectionItem.tsx`, `frontend/src/components/WorkspaceSidebar.tsx`, `frontend/src/components/SaveRequestModal.tsx`, `frontend/src/components/RequestPanel.tsx`, `frontend/src/components/RequestTabBar.tsx`, `frontend/src/components/ImportResultModal.tsx`, `frontend/src/App.tsx`: Added recursive folder sidebar tree with inline create/rename/delete forms, folder delete confirmation summarizing nested items and open tabs, Save/Save As folder destination picker, full context breadcrumbs, compact nested tab titles with full-path tooltips, and folder count display on import summaries.
    - `internal/storage/folders_test.go`, `internal/storage/import_test.go`, `internal/storage/postman_test.go`, `services/workspace_service_test.go`, `frontend/src/utils/collectionTree.test.mjs`, `frontend/src/utils/requestTabs.test.mjs`, `frontend/src/utils/import.test.mjs`: Added Go and frontend tests covering nested folder CRUD, cascade deletion, backward-compatible flat collection loading, native folder export/import round-trips, Postman v2.1 folder tree import + auth inheritance, and frontend tree/tab/import helpers.
  - Updated `AGENTS.md` to document `wails3 generate bindings -clean=true -ts -i` matching `.github/workflows/ci.yml`.
  - Full verification (`gofmt -l`, `go vet ./...`, `go test -count=1 ./...`, `cd frontend && npx tsc --noEmit`, `npm --prefix frontend test`, `npm --prefix frontend run build`) passes cleanly.
- **Decisions made:**
  - Kept `schemaVersion: 1` with recursive `folders` + `requests` arrays on `Collection` and `Folder` so existing flat collections and v1 exports remain 100% backward-compatible without migration.
  - Serialized `Collection.Folders` as `"folders": []` (non-omitempty) so exported JSON round-trips deterministically while still normalizing omitted `"folders"` fields from legacy files on read.
  - Compacted deeply nested tab labels (`Collection / … / LastFolder / Request`) while displaying the full `Collection / Folder / ... / Request` path in tab tooltips and the `RequestPanel` context breadcrumb.
- **Exact next step:**
  1. All planned v1 and v2 slices in `docs/BACKLOG.md` are complete. Scope and prioritize the next milestone with the user (e.g., v3 OpenAPI specification viewer or additional v2 enhancements such as drag-and-drop moving of requests/folders).
- **Relevant files:**
  - `internal/storage/folders.go`
  - `internal/storage/postman.go`
  - `services/workspace_service.go`
  - `frontend/src/components/CollectionItem.tsx`
  - `frontend/src/utils/collectionTree.ts`
  - `docs/BACKLOG.md`
