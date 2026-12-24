# Handoff

- **Last completed slice:** Slice 21 — Move requests between folders within a collection (v2)
- **Commit:** `feat: move requests between folders within a collection` (previous: `docs: add Slice 21 for moving requests between folders`)
- **Current state:**
  - **v1 MVP (Slices 01–13)** and **v2 Slices 14–21** in `docs/BACKLOG.md` are complete and verified.
  - **Slice 21:**
    - `internal/storage/folders.go`, `internal/storage/requests.go`: Added `findRequestWithParentInCollection` helper and `Store.MoveRequest(collectionID, requestID, targetFolderID)` to atomically move an existing saved request between collection root (`""`) and any nested folder within the same collection while preserving its ID, payload, and `CreatedAt`, treating same-parent moves as a clean no-op, and rejecting missing/cross-collection folders or invalid IDs.
    - `services/workspace_service.go`, `frontend/bindings/`: Exposed `WorkspaceService.MoveRequest(collectionID, requestID, targetFolderID)` and regenerated TS bindings via `wails3 generate bindings -clean=true -ts -i`.
    - `frontend/src/utils/collectionTree.ts`: Added drag-and-drop payload serialization/parsing (`REQUEST_DRAG_MIME_TYPE`, `serializeDraggedRequest`, `parseDraggedRequest`), drop target evaluation (`evaluateRequestDrop` distinguishing `ok`, `same-container`, `cross-collection`, and `none`), and `buildMoveDestinationOptions` listing `Collection root` plus all folders with `isCurrent` marking.
    - `frontend/src/components/MoveRequestModal.tsx`, `frontend/src/components/CollectionItem.tsx`, `frontend/src/components/WorkspaceSidebar.tsx`, `frontend/src/App.tsx`: Added compact `MoveRequestModal` destination picker, per-request "Move to folder" row action, HTML5 sidebar drag-and-drop onto collection roots and folders (with blue drop-target highlight for valid same-collection drops and visual rejection/no-op feedback for cross-collection or current-container hovers), and automatic expansion of the destination folder while preserving open tabs, dirty/auto-save state, and dynamically updating tab titles and breadcrumbs.
    - `internal/storage/folders_test.go`, `services/workspace_service_test.go`, `frontend/src/utils/collectionTree.test.mjs`: Added Go storage/service tests (root-to-folder, folder-to-nested-folder, folder-to-root, no-op same-parent, post-move `UpdateRequest`, reload persistence, invalid/missing/cross-collection errors) and frontend unit tests for drop validation, drag payload parsing, and destination option building.
  - Full verification (`gofmt -l`, `go vet ./...`, `go test -count=1 ./...`, `tsc --noEmit`, `npm --prefix frontend test`, `npm --prefix frontend run build`) passes cleanly.
- **Decisions made:**
  - Restricted `MoveRequest` strictly to the same collection (searching only `col.Folders` of `collectionID`), returning `ErrFolderNotFound` for missing or foreign-collection folder IDs while leaving collections untouched.
  - Same-parent `MoveRequest` calls return the existing request without rewriting disk state or modifying timestamps.
  - Open tabs and `MultiTabAutoSaveController` identify saved requests by `(collectionId, requestId)` rather than folder path, so moving a request preserves open tabs, unsaved edits, and pending auto-save timers while updating tab titles, tooltips, and breadcrumbs automatically after refreshing collections.
- **Exact next step:**
  1. Implement **Slice 22 — Authentication per collection** from `docs/BACKLOG.md` (collection-level `auth`, shared top-bar Manage modal, request `Inherit from collection` auth mode, send/interpolation precedence, and native/Postman import/export support).
- **Relevant files:**
  - `internal/storage/requests.go`
  - `services/workspace_service.go`
  - `frontend/src/components/MoveRequestModal.tsx`
  - `frontend/src/components/CollectionItem.tsx`
  - `frontend/src/components/WorkspaceSidebar.tsx`
  - `frontend/src/utils/collectionTree.ts`
  - `docs/BACKLOG.md`
