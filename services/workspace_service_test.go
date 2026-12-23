package services

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/guilhermec94/request-monkey/internal/storage"
)

func newTestWorkspaceService(t *testing.T) (*WorkspaceService, string) {
	t.Helper()
	configPath := filepath.Join(t.TempDir(), "config.json")
	store, err := storage.NewStore(configPath)
	if err != nil {
		t.Fatalf("storage.NewStore failed: %v", err)
	}
	return NewWorkspaceService(store), configPath
}

func TestWorkspaceService_LifecycleAndCollectionsCRUD(t *testing.T) {
	svc, configPath := newTestWorkspaceService(t)

	// Starts unconfigured.
	initial, err := svc.GetWorkspaceState()
	if err != nil {
		t.Fatalf("GetWorkspaceState failed: %v", err)
	}
	if initial.Status != storage.WorkspaceStatusUnconfigured {
		t.Errorf("expected status %q, got %q", storage.WorkspaceStatusUnconfigured, initial.Status)
	}

	// Select workspace.
	wsDir := t.TempDir()
	ready, err := svc.SelectWorkspace(wsDir)
	if err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}
	if ready.Status != storage.WorkspaceStatusReady || ready.Path != wsDir {
		t.Errorf("unexpected ready state: %+v", ready)
	}

	// Create, rename, list, delete.
	created, err := svc.CreateCollection("Payments")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}
	if created.Name != "Payments" || created.ID == "" || created.RequestCount != 0 {
		t.Errorf("unexpected created collection summary: %+v", created)
	}

	renamed, err := svc.RenameCollection(created.ID, "Billing")
	if err != nil {
		t.Fatalf("RenameCollection failed: %v", err)
	}
	if renamed.Name != "Billing" || renamed.ID != created.ID {
		t.Errorf("unexpected renamed collection summary: %+v", renamed)
	}

	list, err := svc.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if len(list) != 1 || list[0].Name != "Billing" {
		t.Errorf("unexpected collection list: %+v", list)
	}

	if err := svc.DeleteCollection(created.ID); err != nil {
		t.Fatalf("DeleteCollection failed: %v", err)
	}

	afterDelete, err := svc.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections after delete failed: %v", err)
	}
	if len(afterDelete) != 0 {
		t.Errorf("expected 0 collections after delete, got %d", len(afterDelete))
	}

	// Missing folder check via fresh service instance.
	missingDir := filepath.Join(t.TempDir(), "gone")
	if err := os.MkdirAll(missingDir, 0o755); err != nil {
		t.Fatalf("MkdirAll failed: %v", err)
	}
	if _, err := svc.SelectWorkspace(missingDir); err != nil {
		t.Fatalf("SelectWorkspace missingDir failed: %v", err)
	}
	if err := os.RemoveAll(missingDir); err != nil {
		t.Fatalf("RemoveAll failed: %v", err)
	}

	reloadedStore, err := storage.NewStore(configPath)
	if err != nil {
		t.Fatalf("storage.NewStore reload failed: %v", err)
	}
	reloadedSvc := NewWorkspaceService(reloadedStore)
	missingState, err := reloadedSvc.GetWorkspaceState()
	if err != nil {
		t.Fatalf("reloaded GetWorkspaceState failed: %v", err)
	}
	if missingState.Status != storage.WorkspaceStatusMissing || missingState.MissingPath != missingDir {
		t.Errorf("expected missing workspace state for %q, got %+v", missingDir, missingState)
	}
}

func TestWorkspaceService_SavedRequestsCRUD(t *testing.T) {
	svc, configPath := newTestWorkspaceService(t)
	wsDir := t.TempDir()

	if _, err := svc.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}
	col, err := svc.CreateCollection("Users API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	created, err := svc.CreateRequest(col.ID, SaveRequestInput{
		Name:   "Get User",
		Method: "GET",
		URL:    "https://api.example.com/users/1",
		Params: []KeyValue{{Key: "expand", Value: "roles", Enabled: true}},
		Headers: []KeyValue{
			{Key: "Accept", Value: "application/json", Enabled: true},
		},
		Body: HTTPBody{
			Mode:    "none",
			RawType: "json",
		},
		Auth: HTTPAuth{
			Type:  "bearer",
			Token: "tok-123",
		},
	})
	if err != nil {
		t.Fatalf("CreateRequest failed: %v", err)
	}

	loaded, err := svc.GetRequest(col.ID, created.ID)
	if err != nil {
		t.Fatalf("GetRequest failed: %v", err)
	}
	if loaded.Name != "Get User" || loaded.Auth.Token != "tok-123" || len(loaded.Params) != 1 {
		t.Errorf("unexpected loaded request: %+v", loaded)
	}

	updated, err := svc.UpdateRequest(col.ID, created.ID, SaveRequestInput{
		Name:   "Update User",
		Method: "PATCH",
		URL:    "https://api.example.com/users/1",
		Body: HTTPBody{
			Mode:    "raw",
			RawType: "json",
			Raw:     `{"active":true}`,
		},
		Auth: HTTPAuth{
			Type:     "basic",
			Username: "admin",
			Password: "pw",
		},
	})
	if err != nil {
		t.Fatalf("UpdateRequest failed: %v", err)
	}
	if updated.Method != "PATCH" || updated.Body.Raw != `{"active":true}` || updated.Auth.Username != "admin" {
		t.Errorf("unexpected updated request: %+v", updated)
	}

	renamed, err := svc.RenameRequest(col.ID, created.ID, "Patch User")
	if err != nil {
		t.Fatalf("RenameRequest failed: %v", err)
	}
	if renamed.Name != "Patch User" || renamed.Body.Raw != `{"active":true}` {
		t.Errorf("unexpected renamed request: %+v", renamed)
	}

	duplicated, err := svc.DuplicateRequest(col.ID, created.ID, "")
	if err != nil {
		t.Fatalf("DuplicateRequest failed: %v", err)
	}
	if duplicated.ID == created.ID || duplicated.Name != "Patch User (copy)" {
		t.Errorf("unexpected duplicated request: %+v", duplicated)
	}

	// Verify CollectionSummary exposes the saved request summaries.
	collections, err := svc.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if len(collections) != 1 || collections[0].RequestCount != 2 || len(collections[0].Requests) != 2 {
		t.Fatalf("expected 1 collection with 2 request summaries, got %+v", collections)
	}

	if err := svc.DeleteRequest(col.ID, created.ID); err != nil {
		t.Fatalf("DeleteRequest failed: %v", err)
	}

	// Reload through a fresh service instance to verify disk persistence.
	reloadedStore, err := storage.NewStore(configPath)
	if err != nil {
		t.Fatalf("storage.NewStore reload failed: %v", err)
	}
	reloadedSvc := NewWorkspaceService(reloadedStore)
	reloadedReq, err := reloadedSvc.GetRequest(col.ID, duplicated.ID)
	if err != nil {
		t.Fatalf("reloaded GetRequest failed: %v", err)
	}
	if reloadedReq.Name != "Patch User (copy)" || reloadedReq.Method != "PATCH" || reloadedReq.Auth.Password != "pw" {
		t.Errorf("unexpected reloaded request: %+v", reloadedReq)
	}
}

func TestWorkspaceService_AutoSaveTogglePersistence(t *testing.T) {
	svc, configPath := newTestWorkspaceService(t)

	initial, err := svc.GetAutoSave()
	if err != nil {
		t.Fatalf("GetAutoSave failed: %v", err)
	}
	if !initial {
		t.Errorf("expected default auto-save true, got false")
	}

	disabled, err := svc.SetAutoSave(false)
	if err != nil {
		t.Fatalf("SetAutoSave(false) failed: %v", err)
	}
	if disabled {
		t.Errorf("expected SetAutoSave(false) to return false")
	}

	reloadedStore, err := storage.NewStore(configPath)
	if err != nil {
		t.Fatalf("storage.NewStore reload failed: %v", err)
	}
	reloadedSvc := NewWorkspaceService(reloadedStore)

	afterReload, err := reloadedSvc.GetAutoSave()
	if err != nil {
		t.Fatalf("reloaded GetAutoSave failed: %v", err)
	}
	if afterReload {
		t.Errorf("expected auto-save false after reload, got true")
	}

	reenabled, err := reloadedSvc.SetAutoSave(true)
	if err != nil {
		t.Fatalf("SetAutoSave(true) failed: %v", err)
	}
	if !reenabled {
		t.Errorf("expected SetAutoSave(true) to return true")
	}
}
