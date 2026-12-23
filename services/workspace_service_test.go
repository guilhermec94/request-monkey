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
