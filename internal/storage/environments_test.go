package storage

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestStore_EnvironmentsCRUDAndPersistence(t *testing.T) {
	store, configPath := newTestStore(t)
	wsDir := t.TempDir()

	if _, err := store.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	// Empty initially.
	initial, err := store.ListEnvironments()
	if err != nil {
		t.Fatalf("ListEnvironments failed: %v", err)
	}
	if len(initial) != 0 {
		t.Fatalf("expected 0 environments initially, got %d", len(initial))
	}

	// Create two environments (verify case-insensitive sorting).
	prod, err := store.CreateEnvironment("  Production  ")
	if err != nil {
		t.Fatalf("CreateEnvironment(Production) failed: %v", err)
	}
	if prod.Name != "Production" || prod.ID == "" || prod.SchemaVersion != SchemaVersion {
		t.Fatalf("unexpected created environment: %+v", prod)
	}
	if prod.Variables == nil || len(prod.Variables) != 0 {
		t.Fatalf("expected empty non-nil variables slice, got %#v", prod.Variables)
	}

	local, err := store.CreateEnvironment("local")
	if err != nil {
		t.Fatalf("CreateEnvironment(local) failed: %v", err)
	}

	// Verify readable indented JSON on disk under <workspace>/environments/<id>.json.
	envFile := filepath.Join(wsDir, EnvironmentsDirName, prod.ID+".json")
	rawBytes, err := os.ReadFile(envFile)
	if err != nil {
		t.Fatalf("expected environment JSON file at %s: %v", envFile, err)
	}
	if !strings.Contains(string(rawBytes), "\n  \"schemaVersion\": 1,") {
		t.Errorf("expected indented JSON with schemaVersion 1, got:\n%s", string(rawBytes))
	}

	// Update variables (including enabled & disabled entries) and name.
	updated, err := store.UpdateEnvironment(prod.ID, EnvironmentInput{
		Name: "Production US",
		Variables: []KeyValue{
			{Key: "BASE_URL", Value: "https://api.example.com", Enabled: true},
			{Key: "API_TOKEN", Value: "secret-prod", Enabled: false},
			{Key: "REGION", Value: "us-east-1", Enabled: true},
		},
	})
	if err != nil {
		t.Fatalf("UpdateEnvironment failed: %v", err)
	}
	if updated.ID != prod.ID || updated.CreatedAt != prod.CreatedAt {
		t.Errorf("expected ID and CreatedAt to be preserved, got %+v vs %+v", updated, prod)
	}
	if updated.Name != "Production US" || len(updated.Variables) != 3 {
		t.Fatalf("unexpected updated environment: %+v", updated)
	}

	// Rename preserves variables.
	renamed, err := store.RenameEnvironment(prod.ID, "Prod")
	if err != nil {
		t.Fatalf("RenameEnvironment failed: %v", err)
	}
	if renamed.Name != "Prod" || len(renamed.Variables) != 3 {
		t.Fatalf("expected RenameEnvironment to preserve variables, got %+v", renamed)
	}

	// Verify sorted order (local before Prod).
	listed, err := store.ListEnvironments()
	if err != nil {
		t.Fatalf("ListEnvironments failed: %v", err)
	}
	if len(listed) != 2 || listed[0].ID != local.ID || listed[1].ID != prod.ID {
		t.Fatalf("expected [local, Prod], got %+v", listed)
	}

	// Reload with a fresh Store instance to confirm persistence across restarts.
	reloaded, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore reload failed: %v", err)
	}

	gotProd, err := reloaded.GetEnvironment(prod.ID)
	if err != nil {
		t.Fatalf("reloaded GetEnvironment failed: %v", err)
	}
	if gotProd.Name != "Prod" || len(gotProd.Variables) != 3 {
		t.Fatalf("unexpected reloaded environment: %+v", gotProd)
	}
	if gotProd.Variables[0] != (KeyValue{Key: "BASE_URL", Value: "https://api.example.com", Enabled: true}) {
		t.Errorf("unexpected variable[0]: %+v", gotProd.Variables[0])
	}
	if gotProd.Variables[1] != (KeyValue{Key: "API_TOKEN", Value: "secret-prod", Enabled: false}) {
		t.Errorf("unexpected variable[1] (disabled): %+v", gotProd.Variables[1])
	}

	// Delete local environment.
	if err := reloaded.DeleteEnvironment(local.ID); err != nil {
		t.Fatalf("DeleteEnvironment failed: %v", err)
	}
	if _, err := os.Stat(filepath.Join(wsDir, EnvironmentsDirName, local.ID+".json")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("expected deleted environment file to be removed, stat err = %v", err)
	}

	afterDelete, err := reloaded.ListEnvironments()
	if err != nil {
		t.Fatalf("ListEnvironments after delete failed: %v", err)
	}
	if len(afterDelete) != 1 || afterDelete[0].ID != prod.ID {
		t.Fatalf("expected only Prod after delete, got %+v", afterDelete)
	}
}

func TestStore_ActiveEnvironmentPersistenceAndFallback(t *testing.T) {
	store, configPath := newTestStore(t)
	ws1 := t.TempDir()
	ws2 := t.TempDir()

	if _, err := store.SelectWorkspace(ws1); err != nil {
		t.Fatalf("SelectWorkspace(ws1) failed: %v", err)
	}

	// Default active environment is empty ("None").
	state, err := store.GetWorkspaceState()
	if err != nil {
		t.Fatalf("GetWorkspaceState failed: %v", err)
	}
	if state.ActiveEnvironmentID != "" {
		t.Fatalf("expected empty activeEnvironmentId by default, got %q", state.ActiveEnvironmentID)
	}

	staging, err := store.CreateEnvironment("Staging")
	if err != nil {
		t.Fatalf("CreateEnvironment(Staging) failed: %v", err)
	}
	dev, err := store.CreateEnvironment("Dev")
	if err != nil {
		t.Fatalf("CreateEnvironment(Dev) failed: %v", err)
	}

	// Select Staging as active.
	activeID, err := store.SetActiveEnvironment(staging.ID)
	if err != nil {
		t.Fatalf("SetActiveEnvironment(staging) failed: %v", err)
	}
	if activeID != staging.ID {
		t.Fatalf("expected active ID %q, got %q", staging.ID, activeID)
	}

	// Toggle auto-save and verify it does not clobber activeEnvironmentId.
	if _, err := store.SetAutoSave(false); err != nil {
		t.Fatalf("SetAutoSave(false) failed: %v", err)
	}

	// Reload from disk and verify active environment + auto-save both persisted.
	reloaded, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore reload failed: %v", err)
	}
	reloadedState, err := reloaded.GetWorkspaceState()
	if err != nil {
		t.Fatalf("reloaded GetWorkspaceState failed: %v", err)
	}
	if reloadedState.ActiveEnvironmentID != staging.ID {
		t.Fatalf("expected persisted activeEnvironmentId %q, got %q", staging.ID, reloadedState.ActiveEnvironmentID)
	}
	if len(reloadedState.Environments) != 2 {
		t.Fatalf("expected 2 environments in workspace state, got %d", len(reloadedState.Environments))
	}
	autoSave, err := reloaded.GetAutoSave()
	if err != nil || autoSave {
		t.Fatalf("expected autoSave false after reload, got %v (err=%v)", autoSave, err)
	}

	// Deleting the active environment resets activeEnvironmentId to "" (None).
	if err := reloaded.DeleteEnvironment(staging.ID); err != nil {
		t.Fatalf("DeleteEnvironment(staging) failed: %v", err)
	}
	afterDeleteState, err := reloaded.GetWorkspaceState()
	if err != nil {
		t.Fatalf("GetWorkspaceState after delete failed: %v", err)
	}
	if afterDeleteState.ActiveEnvironmentID != "" {
		t.Fatalf("expected activeEnvironmentId to fall back to empty after delete, got %q", afterDeleteState.ActiveEnvironmentID)
	}

	// Select Dev, then remove its JSON file externally on disk; reload should fall back to "".
	if _, err := reloaded.SetActiveEnvironment(dev.ID); err != nil {
		t.Fatalf("SetActiveEnvironment(dev) failed: %v", err)
	}
	if err := os.Remove(filepath.Join(ws1, EnvironmentsDirName, dev.ID+".json")); err != nil {
		t.Fatalf("os.Remove dev environment failed: %v", err)
	}

	reloaded2, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore reload 2 failed: %v", err)
	}
	fallbackState, err := reloaded2.GetWorkspaceState()
	if err != nil {
		t.Fatalf("GetWorkspaceState after external deletion failed: %v", err)
	}
	if fallbackState.ActiveEnvironmentID != "" {
		t.Fatalf("expected fallback to empty activeEnvironmentId after external deletion, got %q", fallbackState.ActiveEnvironmentID)
	}

	// Verify config.json was also cleaned up to empty activeEnvironmentId.
	cfgBytes, err := os.ReadFile(configPath)
	if err != nil {
		t.Fatalf("ReadFile config failed: %v", err)
	}
	var cfg AppConfig
	if err := json.Unmarshal(cfgBytes, &cfg); err != nil {
		t.Fatalf("Unmarshal config failed: %v", err)
	}
	if cfg.ActiveEnvironmentID != "" {
		t.Errorf("expected config.json activeEnvironmentId to be cleared, got %q", cfg.ActiveEnvironmentID)
	}

	// Switching to a different workspace that doesn't contain the active environment falls back to "".
	qa, err := reloaded2.CreateEnvironment("QA")
	if err != nil {
		t.Fatalf("CreateEnvironment(QA) failed: %v", err)
	}
	if _, err := reloaded2.SetActiveEnvironment(qa.ID); err != nil {
		t.Fatalf("SetActiveEnvironment(qa) failed: %v", err)
	}
	ws2State, err := reloaded2.SelectWorkspace(ws2)
	if err != nil {
		t.Fatalf("SelectWorkspace(ws2) failed: %v", err)
	}
	if ws2State.ActiveEnvironmentID != "" {
		t.Fatalf("expected activeEnvironmentId to reset when switching to ws2, got %q", ws2State.ActiveEnvironmentID)
	}

	// Explicitly setting None ("") clears an active environment.
	ws2Env, err := reloaded2.CreateEnvironment("Local")
	if err != nil {
		t.Fatalf("CreateEnvironment(Local) in ws2 failed: %v", err)
	}
	if _, err := reloaded2.SetActiveEnvironment(ws2Env.ID); err != nil {
		t.Fatalf("SetActiveEnvironment(ws2Env) failed: %v", err)
	}
	cleared, err := reloaded2.SetActiveEnvironment("")
	if err != nil {
		t.Fatalf("SetActiveEnvironment(\"\") failed: %v", err)
	}
	if cleared != "" {
		t.Fatalf("expected empty activeEnvironmentId after clear, got %q", cleared)
	}
	gotActive, err := reloaded2.GetActiveEnvironmentID()
	if err != nil || gotActive != "" {
		t.Fatalf("expected GetActiveEnvironmentID \"\", got %q (err=%v)", gotActive, err)
	}
}

func TestStore_EnvironmentsValidationErrors(t *testing.T) {
	store, _ := newTestStore(t)

	// Unconfigured workspace errors.
	if _, err := store.ListEnvironments(); !errors.Is(err, ErrNoWorkspace) {
		t.Errorf("expected ErrNoWorkspace for ListEnvironments, got %v", err)
	}
	if _, err := store.CreateEnvironment("Local"); !errors.Is(err, ErrNoWorkspace) {
		t.Errorf("expected ErrNoWorkspace for CreateEnvironment, got %v", err)
	}

	wsDir := t.TempDir()
	if _, err := store.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	// Blank names rejected.
	if _, err := store.CreateEnvironment("   "); !errors.Is(err, ErrInvalidEnvironmentName) {
		t.Errorf("expected ErrInvalidEnvironmentName on create, got %v", err)
	}

	env, err := store.CreateEnvironment("Dev")
	if err != nil {
		t.Fatalf("CreateEnvironment failed: %v", err)
	}

	if _, err := store.RenameEnvironment(env.ID, "  "); !errors.Is(err, ErrInvalidEnvironmentName) {
		t.Errorf("expected ErrInvalidEnvironmentName on rename, got %v", err)
	}
	if _, err := store.UpdateEnvironment(env.ID, EnvironmentInput{Name: ""}); !errors.Is(err, ErrInvalidEnvironmentName) {
		t.Errorf("expected ErrInvalidEnvironmentName on update, got %v", err)
	}

	// Path traversal / invalid IDs rejected.
	for _, badID := range []string{"", "../secret", "a/b", "has space"} {
		if _, err := store.GetEnvironment(badID); !errors.Is(err, ErrInvalidEnvironmentID) {
			t.Errorf("GetEnvironment(%q) expected ErrInvalidEnvironmentID, got %v", badID, err)
		}
		if _, err := store.RenameEnvironment(badID, "Valid"); !errors.Is(err, ErrInvalidEnvironmentID) {
			t.Errorf("RenameEnvironment(%q) expected ErrInvalidEnvironmentID, got %v", badID, err)
		}
		if _, err := store.UpdateEnvironment(badID, EnvironmentInput{Name: "Valid"}); !errors.Is(err, ErrInvalidEnvironmentID) {
			t.Errorf("UpdateEnvironment(%q) expected ErrInvalidEnvironmentID, got %v", badID, err)
		}
		if err := store.DeleteEnvironment(badID); !errors.Is(err, ErrInvalidEnvironmentID) {
			t.Errorf("DeleteEnvironment(%q) expected ErrInvalidEnvironmentID, got %v", badID, err)
		}
	}
	if _, err := store.SetActiveEnvironment("../escape"); !errors.Is(err, ErrInvalidEnvironmentID) {
		t.Errorf("SetActiveEnvironment path traversal expected ErrInvalidEnvironmentID, got %v", err)
	}

	// Nonexistent environment ID returns ErrEnvironmentNotFound.
	if _, err := store.GetEnvironment("does-not-exist"); !errors.Is(err, ErrEnvironmentNotFound) {
		t.Errorf("GetEnvironment missing expected ErrEnvironmentNotFound, got %v", err)
	}
	if _, err := store.SetActiveEnvironment("does-not-exist"); !errors.Is(err, ErrEnvironmentNotFound) {
		t.Errorf("SetActiveEnvironment missing expected ErrEnvironmentNotFound, got %v", err)
	}
	if err := store.DeleteEnvironment("does-not-exist"); !errors.Is(err, ErrEnvironmentNotFound) {
		t.Errorf("DeleteEnvironment missing expected ErrEnvironmentNotFound, got %v", err)
	}
}

func TestStore_GetActiveEnvironment(t *testing.T) {
	store, _ := newTestStore(t)

	// Unconfigured workspace -> (empty, false, nil).
	if env, ok, err := store.GetActiveEnvironment(); err != nil || ok || env.ID != "" {
		t.Fatalf("expected no active environment when unconfigured, got env=%+v ok=%v err=%v", env, ok, err)
	}

	wsDir := t.TempDir()
	if _, err := store.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	// Ready workspace with None selected -> (empty, false, nil).
	if env, ok, err := store.GetActiveEnvironment(); err != nil || ok || env.ID != "" {
		t.Fatalf("expected no active environment by default, got env=%+v ok=%v err=%v", env, ok, err)
	}

	created, err := store.CreateEnvironment("Local")
	if err != nil {
		t.Fatalf("CreateEnvironment failed: %v", err)
	}
	if _, err := store.UpdateEnvironment(created.ID, EnvironmentInput{
		Name: "Local",
		Variables: []KeyValue{
			{Key: "BASE_URL", Value: "http://localhost:8080", Enabled: true},
			{Key: "DISABLED", Value: "nope", Enabled: false},
		},
	}); err != nil {
		t.Fatalf("UpdateEnvironment failed: %v", err)
	}
	if _, err := store.SetActiveEnvironment(created.ID); err != nil {
		t.Fatalf("SetActiveEnvironment failed: %v", err)
	}

	active, ok, err := store.GetActiveEnvironment()
	if err != nil {
		t.Fatalf("GetActiveEnvironment failed: %v", err)
	}
	if !ok || active.ID != created.ID || len(active.Variables) != 2 {
		t.Fatalf("unexpected active environment: ok=%v env=%+v", ok, active)
	}

	// Deleting active environment externally falls back cleanly to (empty, false, nil).
	if err := os.Remove(filepath.Join(wsDir, EnvironmentsDirName, created.ID+".json")); err != nil {
		t.Fatalf("os.Remove failed: %v", err)
	}
	if env, ok, err := store.GetActiveEnvironment(); err != nil || ok || env.ID != "" {
		t.Fatalf("expected fallback after external deletion, got env=%+v ok=%v err=%v", env, ok, err)
	}
}
