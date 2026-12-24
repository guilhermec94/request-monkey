package storage

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestFolders_NestedCRUDAndPersistence(t *testing.T) {
	store, wsDir := newTestStoreWithWorkspace(t)

	col, err := store.CreateCollection("Platform API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	usersFolder, err := store.CreateFolder(col.ID, "", "  Users  ")
	if err != nil {
		t.Fatalf("CreateFolder root failed: %v", err)
	}
	if usersFolder.ID == "" || usersFolder.Name != "Users" {
		t.Fatalf("unexpected root folder: %+v", usersFolder)
	}

	adminFolder, err := store.CreateFolder(col.ID, usersFolder.ID, "Admin")
	if err != nil {
		t.Fatalf("CreateFolder level 2 failed: %v", err)
	}

	rolesFolder, err := store.CreateFolder(col.ID, adminFolder.ID, "Roles")
	if err != nil {
		t.Fatalf("CreateFolder level 3 failed: %v", err)
	}

	renamedRoot, err := store.RenameFolder(col.ID, usersFolder.ID, "Accounts")
	if err != nil {
		t.Fatalf("RenameFolder root failed: %v", err)
	}
	if renamedRoot.Name != "Accounts" {
		t.Errorf("expected renamed root folder 'Accounts', got %q", renamedRoot.Name)
	}

	renamedNested, err := store.RenameFolder(col.ID, rolesFolder.ID, "Permissions")
	if err != nil {
		t.Fatalf("RenameFolder nested failed: %v", err)
	}
	if renamedNested.Name != "Permissions" {
		t.Errorf("expected renamed nested folder 'Permissions', got %q", renamedNested.Name)
	}

	// Reload via fresh store instance backed by the same config file.
	reloadedStore, err := NewStore(store.configPath)
	if err != nil {
		t.Fatalf("NewStore reload failed: %v", err)
	}
	cols, err := reloadedStore.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections reload failed: %v", err)
	}
	if len(cols) != 1 {
		t.Fatalf("expected 1 collection in %s, got %d", wsDir, len(cols))
	}
	if cols[0].TotalFolderCount() != 3 {
		t.Fatalf("expected 3 total folders, got %d", cols[0].TotalFolderCount())
	}
	if len(cols[0].Folders) != 1 || cols[0].Folders[0].Name != "Accounts" {
		t.Fatalf("unexpected level 1 folders: %+v", cols[0].Folders)
	}
	lvl2 := cols[0].Folders[0].Folders
	if len(lvl2) != 1 || lvl2[0].Name != "Admin" {
		t.Fatalf("unexpected level 2 folders: %+v", lvl2)
	}
	lvl3 := lvl2[0].Folders
	if len(lvl3) != 1 || lvl3[0].Name != "Permissions" {
		t.Fatalf("unexpected level 3 folders: %+v", lvl3)
	}
}

func TestFolders_RequestsCRUDAndDuplicateInFolder(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	col, err := store.CreateCollection("Shop API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	rootReq, err := store.CreateRequest(col.ID, RequestInput{
		Name:   "Health",
		Method: "GET",
		URL:    "https://shop.test/health",
	})
	if err != nil {
		t.Fatalf("CreateRequest root failed: %v", err)
	}

	ordersFolder, err := store.CreateFolder(col.ID, "", "Orders")
	if err != nil {
		t.Fatalf("CreateFolder Orders failed: %v", err)
	}
	refundsFolder, err := store.CreateFolder(col.ID, ordersFolder.ID, "Refunds")
	if err != nil {
		t.Fatalf("CreateFolder Refunds failed: %v", err)
	}

	req1, err := store.CreateRequestInFolder(col.ID, refundsFolder.ID, RequestInput{
		Name:   "Create Refund",
		Method: "POST",
		URL:    "https://shop.test/refunds",
		Body: RequestBody{
			Mode:    "raw",
			RawType: "json",
			Raw:     `{"amount":500}`,
		},
		Auth: RequestAuth{
			Type:  "bearer",
			Token: "tok-refund",
		},
	})
	if err != nil {
		t.Fatalf("CreateRequestInFolder failed: %v", err)
	}

	// GetRequest finds nested request by ID.
	got, err := store.GetRequest(col.ID, req1.ID)
	if err != nil {
		t.Fatalf("GetRequest nested failed: %v", err)
	}
	if got.Name != "Create Refund" || got.Auth.Token != "tok-refund" {
		t.Errorf("unexpected nested GetRequest result: %+v", got)
	}

	// UpdateRequest updates nested request in-place.
	updated, err := store.UpdateRequest(col.ID, req1.ID, RequestInput{
		Name:   "Issue Refund",
		Method: "PUT",
		URL:    "https://shop.test/refunds/1",
		Auth:   RequestAuth{Type: "bearer", Token: "tok-updated"},
	})
	if err != nil {
		t.Fatalf("UpdateRequest nested failed: %v", err)
	}
	if updated.Method != "PUT" || updated.Name != "Issue Refund" || updated.Auth.Token != "tok-updated" {
		t.Errorf("unexpected UpdateRequest result: %+v", updated)
	}

	// RenameRequest renames nested request in-place.
	renamed, err := store.RenameRequest(col.ID, req1.ID, "Refund Order")
	if err != nil {
		t.Fatalf("RenameRequest nested failed: %v", err)
	}
	if renamed.Name != "Refund Order" || renamed.Method != "PUT" {
		t.Errorf("unexpected RenameRequest result: %+v", renamed)
	}

	// DuplicateRequest places copy immediately after original inside the same nested folder.
	dup, err := store.DuplicateRequest(col.ID, req1.ID, "")
	if err != nil {
		t.Fatalf("DuplicateRequest nested failed: %v", err)
	}
	if dup.ID == req1.ID || dup.Name != "Refund Order (copy)" {
		t.Errorf("unexpected DuplicateRequest result: %+v", dup)
	}

	cols, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if cols[0].TotalRequestCount() != 3 {
		t.Fatalf("expected 3 total requests (1 root + 2 nested), got %d", cols[0].TotalRequestCount())
	}
	if len(cols[0].Requests) != 1 || cols[0].Requests[0].ID != rootReq.ID {
		t.Fatalf("expected root request untouched, got %+v", cols[0].Requests)
	}
	nestedReqs := cols[0].Folders[0].Folders[0].Requests
	if len(nestedReqs) != 2 || nestedReqs[0].ID != req1.ID || nestedReqs[1].ID != dup.ID {
		t.Fatalf("expected duplicate directly after source inside Refunds folder, got %+v", nestedReqs)
	}

	// DeleteRequest deletes only the targeted nested request.
	if err := store.DeleteRequest(col.ID, req1.ID); err != nil {
		t.Fatalf("DeleteRequest nested failed: %v", err)
	}
	if _, err := store.GetRequest(col.ID, req1.ID); !errors.Is(err, ErrRequestNotFound) {
		t.Errorf("expected ErrRequestNotFound after delete, got %v", err)
	}
	if _, err := store.GetRequest(col.ID, dup.ID); err != nil {
		t.Errorf("expected sibling duplicate to remain after delete, got %v", err)
	}
}

func TestFolders_CascadeDelete(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	col, err := store.CreateCollection("Cascade API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	rootReq, _ := store.CreateRequest(col.ID, RequestInput{Name: "Root Ping", Method: "GET", URL: "https://a.test"})
	folderA, _ := store.CreateFolder(col.ID, "", "Folder A")
	folderB, _ := store.CreateFolder(col.ID, "", "Folder B")
	subA, _ := store.CreateFolder(col.ID, folderA.ID, "Sub A")

	reqA1, _ := store.CreateRequestInFolder(col.ID, folderA.ID, RequestInput{Name: "Req A1", Method: "GET", URL: "https://a.test/1"})
	reqSubA, _ := store.CreateRequestInFolder(col.ID, subA.ID, RequestInput{Name: "Req Sub A", Method: "POST", URL: "https://a.test/sub"})
	reqB1, _ := store.CreateRequestInFolder(col.ID, folderB.ID, RequestInput{Name: "Req B1", Method: "GET", URL: "https://b.test/1"})

	// Delete Folder A -> cascades Sub A, Req A1, and Req Sub A, while preserving Root Ping and Folder B / Req B1.
	if err := store.DeleteFolder(col.ID, folderA.ID); err != nil {
		t.Fatalf("DeleteFolder failed: %v", err)
	}

	if _, err := store.GetRequest(col.ID, reqA1.ID); !errors.Is(err, ErrRequestNotFound) {
		t.Errorf("expected reqA1 to be removed, got %v", err)
	}
	if _, err := store.GetRequest(col.ID, reqSubA.ID); !errors.Is(err, ErrRequestNotFound) {
		t.Errorf("expected reqSubA to be removed, got %v", err)
	}
	if _, err := store.GetRequest(col.ID, rootReq.ID); err != nil {
		t.Errorf("expected rootReq to remain, got %v", err)
	}
	if _, err := store.GetRequest(col.ID, reqB1.ID); err != nil {
		t.Errorf("expected reqB1 in sibling folder to remain, got %v", err)
	}

	cols, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if cols[0].TotalFolderCount() != 1 || cols[0].TotalRequestCount() != 2 {
		t.Fatalf("expected 1 folder and 2 requests remaining, got %d folders, %d requests", cols[0].TotalFolderCount(), cols[0].TotalRequestCount())
	}
	if cols[0].Folders[0].ID != folderB.ID {
		t.Errorf("expected Folder B to remain, got %+v", cols[0].Folders)
	}
}

func TestFolders_ValidationErrors(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)
	col, err := store.CreateCollection("Errors API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	if _, err := store.CreateFolder(col.ID, "", "   "); !errors.Is(err, ErrInvalidFolderName) {
		t.Errorf("expected ErrInvalidFolderName, got %v", err)
	}
	if _, err := store.CreateFolder(col.ID, "../bad", "Folder"); !errors.Is(err, ErrInvalidFolderID) {
		t.Errorf("expected ErrInvalidFolderID for bad parent id, got %v", err)
	}
	if _, err := store.CreateFolder(col.ID, "missing-folder-id", "Folder"); !errors.Is(err, ErrFolderNotFound) {
		t.Errorf("expected ErrFolderNotFound for missing parent folder, got %v", err)
	}
	if _, err := store.RenameFolder(col.ID, "missing-folder-id", "New Name"); !errors.Is(err, ErrFolderNotFound) {
		t.Errorf("expected ErrFolderNotFound on rename, got %v", err)
	}
	if err := store.DeleteFolder(col.ID, "missing-folder-id"); !errors.Is(err, ErrFolderNotFound) {
		t.Errorf("expected ErrFolderNotFound on delete, got %v", err)
	}
	if _, err := store.CreateRequestInFolder(col.ID, "missing-folder-id", RequestInput{Name: "Req"}); !errors.Is(err, ErrFolderNotFound) {
		t.Errorf("expected ErrFolderNotFound on CreateRequestInFolder, got %v", err)
	}
}

func TestFolders_BackwardCompatibleFlatCollectionLoad(t *testing.T) {
	store, wsDir := newTestStoreWithWorkspace(t)

	// Write a legacy flat v1 collection JSON file without any "folders" field.
	colDir := filepath.Join(wsDir, CollectionsDirName)
	if err := os.MkdirAll(colDir, 0o755); err != nil {
		t.Fatalf("MkdirAll failed: %v", err)
	}
	legacyJSON := `{
  "schemaVersion": 1,
  "id": "legacy-col-1",
  "name": "Legacy Flat Collection",
  "requests": [
    {
      "id": "legacy-req-1",
      "name": "Ping",
      "method": "GET",
      "url": "https://legacy.test/ping",
      "params": [],
      "headers": [],
      "body": { "mode": "none", "rawType": "json", "raw": "", "formFields": [], "multipartFields": [] },
      "auth": { "type": "none", "username": "", "password": "", "token": "" },
      "createdAt": "2026-01-01T00:00:00Z",
      "updatedAt": "2026-01-01T00:00:00Z"
    }
  ],
  "createdAt": "2026-01-01T00:00:00Z",
  "updatedAt": "2026-01-01T00:00:00Z"
}`
	if err := os.WriteFile(filepath.Join(colDir, "legacy-col-1.json"), []byte(legacyJSON), 0o644); err != nil {
		t.Fatalf("WriteFile failed: %v", err)
	}

	cols, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed on legacy flat file: %v", err)
	}
	if len(cols) != 1 {
		t.Fatalf("expected 1 collection, got %d", len(cols))
	}
	if cols[0].Folders == nil || len(cols[0].Folders) != 0 {
		t.Errorf("expected non-nil empty Folders slice on legacy collection, got %#v", cols[0].Folders)
	}
	if cols[0].TotalRequestCount() != 1 || cols[0].Requests[0].Name != "Ping" {
		t.Errorf("unexpected legacy collection requests: %+v", cols[0].Requests)
	}

	// Adding a folder to a legacy flat collection works cleanly.
	folder, err := store.CreateFolder("legacy-col-1", "", "Auth")
	if err != nil {
		t.Fatalf("CreateFolder on legacy collection failed: %v", err)
	}
	if _, err := store.CreateRequestInFolder("legacy-col-1", folder.ID, RequestInput{
		Name:   "Login",
		Method: "POST",
		URL:    "https://legacy.test/login",
	}); err != nil {
		t.Fatalf("CreateRequestInFolder on legacy collection failed: %v", err)
	}

	colsAfter, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections after folder add failed: %v", err)
	}
	if colsAfter[0].TotalFolderCount() != 1 || colsAfter[0].TotalRequestCount() != 2 {
		t.Fatalf("expected 1 folder and 2 total requests, got %d folders, %d requests", colsAfter[0].TotalFolderCount(), colsAfter[0].TotalRequestCount())
	}
}

func TestFolders_MoveRequest(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	col, err := store.CreateCollection("Move API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	req, err := store.CreateRequest(col.ID, RequestInput{
		Name:   "Create Order",
		Method: "POST",
		URL:    "https://api.test/orders",
		Params: []KeyValue{{Key: "dryRun", Value: "true", Enabled: true}},
		Headers: []KeyValue{
			{Key: "X-Trace", Value: "abc", Enabled: true},
		},
		Body: RequestBody{
			Mode:    "raw",
			RawType: "json",
			Raw:     `{"item":"book"}`,
		},
		Auth: RequestAuth{
			Type:  "bearer",
			Token: "tok-move",
		},
	})
	if err != nil {
		t.Fatalf("CreateRequest failed: %v", err)
	}
	siblingRoot, err := store.CreateRequest(col.ID, RequestInput{
		Name:   "Health",
		Method: "GET",
		URL:    "https://api.test/health",
	})
	if err != nil {
		t.Fatalf("CreateRequest sibling failed: %v", err)
	}

	ordersFolder, err := store.CreateFolder(col.ID, "", "Orders")
	if err != nil {
		t.Fatalf("CreateFolder Orders failed: %v", err)
	}
	v2Folder, err := store.CreateFolder(col.ID, ordersFolder.ID, "V2")
	if err != nil {
		t.Fatalf("CreateFolder V2 failed: %v", err)
	}

	// 1. No-op: root -> root preserves timestamp and order.
	noopRoot, err := store.MoveRequest(col.ID, req.ID, "")
	if err != nil {
		t.Fatalf("MoveRequest noop root->root failed: %v", err)
	}
	if noopRoot.ID != req.ID || noopRoot.UpdatedAt != req.UpdatedAt {
		t.Errorf("expected noop root->root to preserve request untouched, got %+v", noopRoot)
	}

	// 2. Root -> top-level folder.
	movedToOrders, err := store.MoveRequest(col.ID, req.ID, ordersFolder.ID)
	if err != nil {
		t.Fatalf("MoveRequest root->folder failed: %v", err)
	}
	if movedToOrders.ID != req.ID ||
		movedToOrders.CreatedAt != req.CreatedAt ||
		movedToOrders.Name != "Create Order" ||
		movedToOrders.Method != "POST" ||
		movedToOrders.Body.Raw != `{"item":"book"}` ||
		movedToOrders.Auth.Token != "tok-move" ||
		len(movedToOrders.Params) != 1 ||
		len(movedToOrders.Headers) != 1 {
		t.Fatalf("moved request lost fields: %+v", movedToOrders)
	}

	cols, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if len(cols[0].Requests) != 1 || cols[0].Requests[0].ID != siblingRoot.ID {
		t.Fatalf("expected only siblingRoot at root, got %+v", cols[0].Requests)
	}
	if len(cols[0].Folders[0].Requests) != 1 || cols[0].Folders[0].Requests[0].ID != req.ID {
		t.Fatalf("expected moved request in Orders folder, got %+v", cols[0].Folders[0].Requests)
	}

	// 3. No-op: folder -> same folder.
	noopFolder, err := store.MoveRequest(col.ID, req.ID, ordersFolder.ID)
	if err != nil {
		t.Fatalf("MoveRequest noop folder->same folder failed: %v", err)
	}
	if noopFolder.UpdatedAt != movedToOrders.UpdatedAt {
		t.Errorf("expected noop folder->folder to preserve UpdatedAt, got %q vs %q", noopFolder.UpdatedAt, movedToOrders.UpdatedAt)
	}

	// 4. Folder -> nested subfolder.
	if _, err := store.MoveRequest(col.ID, req.ID, v2Folder.ID); err != nil {
		t.Fatalf("MoveRequest folder->nested failed: %v", err)
	}
	cols, err = store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections after nested move failed: %v", err)
	}
	if len(cols[0].Folders[0].Requests) != 0 {
		t.Fatalf("expected Orders folder requests to be empty after move, got %+v", cols[0].Folders[0].Requests)
	}
	if len(cols[0].Folders[0].Folders[0].Requests) != 1 || cols[0].Folders[0].Folders[0].Requests[0].ID != req.ID {
		t.Fatalf("expected request in nested V2 folder, got %+v", cols[0].Folders[0].Folders[0].Requests)
	}

	// 5. Nested subfolder -> collection root.
	if _, err := store.MoveRequest(col.ID, req.ID, ""); err != nil {
		t.Fatalf("MoveRequest nested->root failed: %v", err)
	}

	// 6. Reload via fresh Store instance to confirm atomic persistence.
	reloadedStore, err := NewStore(store.configPath)
	if err != nil {
		t.Fatalf("NewStore reload failed: %v", err)
	}
	reloadedCols, err := reloadedStore.ListCollections()
	if err != nil {
		t.Fatalf("reloaded ListCollections failed: %v", err)
	}
	if reloadedCols[0].TotalRequestCount() != 2 {
		t.Fatalf("expected 2 total requests after reload, got %d", reloadedCols[0].TotalRequestCount())
	}
	if len(reloadedCols[0].Requests) != 2 || reloadedCols[0].Requests[1].ID != req.ID {
		t.Fatalf("expected moved request back at collection root, got %+v", reloadedCols[0].Requests)
	}
	if len(reloadedCols[0].Folders[0].Folders[0].Requests) != 0 {
		t.Fatalf("expected nested V2 folder empty after moving back to root, got %+v", reloadedCols[0].Folders[0].Folders[0].Requests)
	}
	reloadedReq, err := reloadedStore.GetRequest(col.ID, req.ID)
	if err != nil {
		t.Fatalf("reloaded GetRequest failed: %v", err)
	}
	if reloadedReq.Auth.Token != "tok-move" || reloadedReq.Body.Raw != `{"item":"book"}` {
		t.Errorf("reloaded request payload mismatch: %+v", reloadedReq)
	}
}

func TestFolders_MoveRequestValidationAndCrossCollection(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	colA, err := store.CreateCollection("Collection A")
	if err != nil {
		t.Fatalf("CreateCollection A failed: %v", err)
	}
	colB, err := store.CreateCollection("Collection B")
	if err != nil {
		t.Fatalf("CreateCollection B failed: %v", err)
	}

	reqA, err := store.CreateRequest(colA.ID, RequestInput{
		Name:   "Req A",
		Method: "GET",
		URL:    "https://a.test",
	})
	if err != nil {
		t.Fatalf("CreateRequest A failed: %v", err)
	}
	folderB, err := store.CreateFolder(colB.ID, "", "Folder B")
	if err != nil {
		t.Fatalf("CreateFolder B failed: %v", err)
	}

	if _, err := store.MoveRequest("../bad", reqA.ID, ""); !errors.Is(err, ErrInvalidCollectionID) {
		t.Errorf("expected ErrInvalidCollectionID, got %v", err)
	}
	if _, err := store.MoveRequest(colA.ID, "../bad", ""); !errors.Is(err, ErrInvalidRequestID) {
		t.Errorf("expected ErrInvalidRequestID, got %v", err)
	}
	if _, err := store.MoveRequest(colA.ID, reqA.ID, "../bad"); !errors.Is(err, ErrInvalidFolderID) {
		t.Errorf("expected ErrInvalidFolderID, got %v", err)
	}
	if _, err := store.MoveRequest("missing-col", reqA.ID, ""); !errors.Is(err, ErrCollectionNotFound) {
		t.Errorf("expected ErrCollectionNotFound, got %v", err)
	}
	if _, err := store.MoveRequest(colA.ID, "missing-req", ""); !errors.Is(err, ErrRequestNotFound) {
		t.Errorf("expected ErrRequestNotFound, got %v", err)
	}
	if _, err := store.MoveRequest(colA.ID, reqA.ID, "missing-folder"); !errors.Is(err, ErrFolderNotFound) {
		t.Errorf("expected ErrFolderNotFound for missing folder, got %v", err)
	}

	// Cross-collection folder ID must be rejected as ErrFolderNotFound and leave both collections untouched.
	if _, err := store.MoveRequest(colA.ID, reqA.ID, folderB.ID); !errors.Is(err, ErrFolderNotFound) {
		t.Errorf("expected ErrFolderNotFound for cross-collection folder target, got %v", err)
	}
	if _, err := store.GetRequest(colA.ID, reqA.ID); err != nil {
		t.Errorf("expected reqA to remain in colA after rejected cross-collection move, got %v", err)
	}
	if _, err := store.GetRequest(colB.ID, reqA.ID); !errors.Is(err, ErrRequestNotFound) {
		t.Errorf("expected reqA not to exist in colB, got %v", err)
	}
}
