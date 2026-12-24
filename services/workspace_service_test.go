package services

import (
	"encoding/json"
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

func TestWorkspaceService_EnvironmentsCRUDAndActivePersistence(t *testing.T) {
	svc, configPath := newTestWorkspaceService(t)
	wsDir := t.TempDir()

	if _, err := svc.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	created, err := svc.CreateEnvironment("Staging")
	if err != nil {
		t.Fatalf("CreateEnvironment failed: %v", err)
	}
	if created.Name != "Staging" || created.ID == "" || len(created.Variables) != 0 {
		t.Fatalf("unexpected created environment: %+v", created)
	}

	updated, err := svc.UpdateEnvironment(created.ID, EnvironmentInput{
		Name: "Staging EU",
		Variables: []KeyValue{
			{Key: "BASE_URL", Value: "https://staging.example.com", Enabled: true},
			{Key: "DEBUG", Value: "1", Enabled: false},
		},
	})
	if err != nil {
		t.Fatalf("UpdateEnvironment failed: %v", err)
	}
	if updated.Name != "Staging EU" || len(updated.Variables) != 2 || updated.Variables[1].Enabled {
		t.Fatalf("unexpected updated environment: %+v", updated)
	}

	renamed, err := svc.RenameEnvironment(created.ID, "Stage")
	if err != nil {
		t.Fatalf("RenameEnvironment failed: %v", err)
	}
	if renamed.Name != "Stage" || len(renamed.Variables) != 2 {
		t.Fatalf("unexpected renamed environment: %+v", renamed)
	}

	activeID, err := svc.SetActiveEnvironment(created.ID)
	if err != nil {
		t.Fatalf("SetActiveEnvironment failed: %v", err)
	}
	if activeID != created.ID {
		t.Fatalf("expected active ID %q, got %q", created.ID, activeID)
	}

	// Reload through a fresh service instance to verify disk persistence.
	reloadedStore, err := storage.NewStore(configPath)
	if err != nil {
		t.Fatalf("storage.NewStore reload failed: %v", err)
	}
	reloadedSvc := NewWorkspaceService(reloadedStore)

	state, err := reloadedSvc.GetWorkspaceState()
	if err != nil {
		t.Fatalf("reloaded GetWorkspaceState failed: %v", err)
	}
	if state.ActiveEnvironmentID != created.ID {
		t.Errorf("expected persisted activeEnvironmentId %q, got %q", created.ID, state.ActiveEnvironmentID)
	}
	if len(state.Environments) != 1 || state.Environments[0].Name != "Stage" {
		t.Fatalf("unexpected reloaded environments in workspace state: %+v", state.Environments)
	}

	loaded, err := reloadedSvc.GetEnvironment(created.ID)
	if err != nil {
		t.Fatalf("reloaded GetEnvironment failed: %v", err)
	}
	if len(loaded.Variables) != 2 || loaded.Variables[0].Key != "BASE_URL" || loaded.Variables[1].Enabled {
		t.Fatalf("unexpected reloaded environment variables: %+v", loaded)
	}

	// Deleting the active environment resets activeEnvironmentId to "".
	if err := reloadedSvc.DeleteEnvironment(created.ID); err != nil {
		t.Fatalf("DeleteEnvironment failed: %v", err)
	}

	afterDelete, err := reloadedSvc.GetWorkspaceState()
	if err != nil {
		t.Fatalf("GetWorkspaceState after delete failed: %v", err)
	}
	if afterDelete.ActiveEnvironmentID != "" || len(afterDelete.Environments) != 0 {
		t.Fatalf("expected empty activeEnvironmentId and 0 environments after delete, got %+v", afterDelete)
	}

	list, err := reloadedSvc.ListEnvironments()
	if err != nil {
		t.Fatalf("ListEnvironments failed: %v", err)
	}
	if len(list) != 0 {
		t.Fatalf("expected 0 environments from ListEnvironments, got %d", len(list))
	}
}

func TestWorkspaceService_ExportAllTypes(t *testing.T) {
	svc, _ := newTestWorkspaceService(t)
	wsDir := t.TempDir()

	if _, err := svc.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	col, err := svc.CreateCollection("Orders API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}
	if _, err := svc.CreateRequest(col.ID, SaveRequestInput{
		Name:   "Get Order",
		Method: "GET",
		URL:    "{{base_url}}/orders/42",
	}); err != nil {
		t.Fatalf("CreateRequest failed: %v", err)
	}

	env1, err := svc.CreateEnvironment("Local")
	if err != nil {
		t.Fatalf("CreateEnvironment 1 failed: %v", err)
	}
	if _, err := svc.UpdateEnvironment(env1.ID, EnvironmentInput{
		Name:      "Local",
		Variables: []KeyValue{{Key: "base_url", Value: "http://localhost:3000", Enabled: true}},
	}); err != nil {
		t.Fatalf("UpdateEnvironment 1 failed: %v", err)
	}

	env2, err := svc.CreateEnvironment("Production")
	if err != nil {
		t.Fatalf("CreateEnvironment 2 failed: %v", err)
	}

	outDir := t.TempDir()

	// 1. Export collection
	colPath := filepath.Join(outDir, "orders.collection.json")
	colRes, err := svc.ExportCollection(col.ID, colPath)
	if err != nil {
		t.Fatalf("ExportCollection failed: %v", err)
	}
	if colRes.Type != storage.ExportTypeCollection || colRes.Path != colPath || colRes.CollectionName != "Orders API" || colRes.RequestCount != 1 {
		t.Errorf("unexpected collection ExportResult: %+v", colRes)
	}
	assertExportFileTypeAndVersion(t, colPath, storage.ExportTypeCollection)

	// 2. Export environment
	envPath := filepath.Join(outDir, "local.environment.json")
	envRes, err := svc.ExportEnvironment(env1.ID, envPath)
	if err != nil {
		t.Fatalf("ExportEnvironment failed: %v", err)
	}
	if envRes.Type != storage.ExportTypeEnvironment || envRes.Path != envPath || envRes.EnvironmentName != "Local" || envRes.EnvironmentCount != 1 {
		t.Errorf("unexpected environment ExportResult: %+v", envRes)
	}
	assertExportFileTypeAndVersion(t, envPath, storage.ExportTypeEnvironment)

	// 3. Export bundle
	bundlePath := filepath.Join(outDir, "orders.bundle.json")
	bundleRes, err := svc.ExportBundle(col.ID, []string{env1.ID, env2.ID}, bundlePath)
	if err != nil {
		t.Fatalf("ExportBundle failed: %v", err)
	}
	if bundleRes.Type != storage.ExportTypeBundle || bundleRes.Path != bundlePath || bundleRes.CollectionName != "Orders API" || bundleRes.RequestCount != 1 || bundleRes.EnvironmentCount != 2 {
		t.Errorf("unexpected bundle ExportResult: %+v", bundleRes)
	}
	assertExportFileTypeAndVersion(t, bundlePath, storage.ExportTypeBundle)
}

func assertExportFileTypeAndVersion(t *testing.T, path string, wantType string) {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("ReadFile %q failed: %v", path, err)
	}
	var doc storage.ExportDocument
	if err := json.Unmarshal(data, &doc); err != nil {
		t.Fatalf("json.Unmarshal %q failed: %v", path, err)
	}
	if doc.SchemaVersion != storage.ExportSchemaVersion {
		t.Errorf("%q: expected schemaVersion %d, got %d", path, storage.ExportSchemaVersion, doc.SchemaVersion)
	}
	if doc.Type != wantType {
		t.Errorf("%q: expected type %q, got %q", path, wantType, doc.Type)
	}
}

func TestWorkspaceService_ImportAllTypesAndCollisions(t *testing.T) {
	srcSvc, _ := newTestWorkspaceService(t)
	if _, err := srcSvc.SelectWorkspace(t.TempDir()); err != nil {
		t.Fatalf("src SelectWorkspace failed: %v", err)
	}

	col, err := srcSvc.CreateCollection("Orders API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}
	if _, err := srcSvc.CreateRequest(col.ID, SaveRequestInput{
		Name:   "Get Order",
		Method: "GET",
		URL:    "{{base_url}}/orders/42",
	}); err != nil {
		t.Fatalf("CreateRequest failed: %v", err)
	}

	env, err := srcSvc.CreateEnvironment("Staging")
	if err != nil {
		t.Fatalf("CreateEnvironment failed: %v", err)
	}
	if _, err := srcSvc.UpdateEnvironment(env.ID, EnvironmentInput{
		Name:      "Staging",
		Variables: []KeyValue{{Key: "base_url", Value: "https://staging.example.com", Enabled: true}},
	}); err != nil {
		t.Fatalf("UpdateEnvironment failed: %v", err)
	}

	exportDir := t.TempDir()
	colPath := filepath.Join(exportDir, "orders.collection.json")
	envPath := filepath.Join(exportDir, "staging.environment.json")
	bundlePath := filepath.Join(exportDir, "orders.bundle.json")

	if _, err := srcSvc.ExportCollection(col.ID, colPath); err != nil {
		t.Fatalf("ExportCollection failed: %v", err)
	}
	if _, err := srcSvc.ExportEnvironment(env.ID, envPath); err != nil {
		t.Fatalf("ExportEnvironment failed: %v", err)
	}
	if _, err := srcSvc.ExportBundle(col.ID, []string{env.ID}, bundlePath); err != nil {
		t.Fatalf("ExportBundle failed: %v", err)
	}

	dstSvc, _ := newTestWorkspaceService(t)
	if _, err := dstSvc.SelectWorkspace(t.TempDir()); err != nil {
		t.Fatalf("dst SelectWorkspace failed: %v", err)
	}

	// 1. Import collection
	colRes, err := dstSvc.ImportFile(colPath)
	if err != nil {
		t.Fatalf("ImportFile collection failed: %v", err)
	}
	if colRes.Type != storage.ExportTypeCollection || colRes.Collection == nil || colRes.Collection.Name != "Orders API" || colRes.Collection.Renamed || colRes.Collection.RequestCount != 1 {
		t.Fatalf("unexpected collection ImportResult: %+v", colRes)
	}

	// 2. Import environment
	envRes, err := dstSvc.ImportFile(envPath)
	if err != nil {
		t.Fatalf("ImportFile environment failed: %v", err)
	}
	if envRes.Type != storage.ExportTypeEnvironment || envRes.Collection != nil || len(envRes.Environments) != 1 || envRes.Environments[0].Name != "Staging" || envRes.Environments[0].VariableCount != 1 {
		t.Fatalf("unexpected environment ImportResult: %+v", envRes)
	}

	// 3. Import bundle into same workspace -> both collection and environment collide and are renamed
	bundleRes, err := dstSvc.ImportFile(bundlePath)
	if err != nil {
		t.Fatalf("ImportFile bundle failed: %v", err)
	}
	if bundleRes.Type != storage.ExportTypeBundle || bundleRes.Collection == nil || !bundleRes.Collection.Renamed || bundleRes.Collection.Name != "Orders API (imported)" {
		t.Fatalf("unexpected bundle collection ImportResult: %+v", bundleRes)
	}
	if len(bundleRes.Environments) != 1 || !bundleRes.Environments[0].Renamed || bundleRes.Environments[0].Name != "Staging (imported)" {
		t.Fatalf("unexpected bundle environments ImportResult: %+v", bundleRes.Environments)
	}

	// 4. Invalid file propagates clear error
	badPath := filepath.Join(exportDir, "bad.json")
	if err := os.WriteFile(badPath, []byte(`{"schemaVersion":99,"type":"collection"}`), 0o644); err != nil {
		t.Fatalf("WriteFile bad.json failed: %v", err)
	}
	if _, err := dstSvc.ImportFile(badPath); err == nil {
		t.Fatalf("expected error for unsupported schema version")
	}
}

func TestWorkspaceService_ImportPostmanCollectionV21(t *testing.T) {
	svc, _ := newTestWorkspaceService(t)
	if _, err := svc.SelectWorkspace(t.TempDir()); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	postmanPath := filepath.Join(t.TempDir(), "service.postman_collection.json")
	postmanJSON := `{
  "info": {
    "name": "Users API",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "auth": {
    "type": "bearer",
    "bearer": [{ "key": "token", "value": "tok-1" }]
  },
  "variable": [{ "key": "host", "value": "https://api.example.com" }],
  "item": [
    {
      "name": "Admin",
      "item": [
        {
          "name": "Get Profile",
          "request": {
            "method": "GET",
            "url": "{{host}}/profile"
          },
          "response": [{ "name": "200 OK", "code": 200 }]
        }
      ]
    }
  ]
}`
	if err := os.WriteFile(postmanPath, []byte(postmanJSON), 0o644); err != nil {
		t.Fatalf("WriteFile postmanPath failed: %v", err)
	}

	res, err := svc.ImportFile(postmanPath)
	if err != nil {
		t.Fatalf("ImportFile Postman failed: %v", err)
	}
	if res.SourceFormat != storage.ImportFormatPostmanV21 || res.Type != storage.ExportTypeBundle {
		t.Fatalf("unexpected Postman ImportResult metadata: %+v", res)
	}
	if res.Collection == nil || res.Collection.Name != "Users API" || res.Collection.RequestCount != 1 || res.Collection.FolderCount != 1 {
		t.Fatalf("unexpected Postman collection summary: %+v", res.Collection)
	}
	if len(res.Environments) != 1 || res.Environments[0].Name != "Users API" || res.Environments[0].VariableCount != 1 {
		t.Fatalf("unexpected Postman environment summary: %+v", res.Environments)
	}
	if len(res.Warnings) != 1 {
		t.Fatalf("expected 1 warning for skipped saved example, got %v", res.Warnings)
	}

	cols, err := svc.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if len(cols) != 1 || cols[0].RequestCount != 1 || cols[0].FolderCount != 1 || len(cols[0].Folders) != 1 || cols[0].Folders[0].Name != "Admin" || len(cols[0].Folders[0].Requests) != 1 || cols[0].Folders[0].Requests[0].Name != "Get Profile" {
		t.Fatalf("unexpected imported collection in sidebar list: %+v", cols)
	}

	if cols[0].Auth != (HTTPAuth{Type: storage.AuthTypeBearer, Token: "tok-1"}) {
		t.Fatalf("expected collection-level bearer auth, got %+v", cols[0].Auth)
	}

	req, err := svc.GetRequest(cols[0].ID, cols[0].Folders[0].Requests[0].ID)
	if err != nil {
		t.Fatalf("GetRequest failed: %v", err)
	}
	if req.Auth.Type != storage.AuthTypeInherit {
		t.Fatalf("expected request inside folder without auth override to use inherit auth, got %+v", req.Auth)
	}

	envs, err := svc.ListEnvironments()
	if err != nil {
		t.Fatalf("ListEnvironments failed: %v", err)
	}
	if len(envs) != 1 || envs[0].Name != "Users API" || len(envs[0].Variables) != 1 || envs[0].Variables[0].Key != "host" {
		t.Fatalf("unexpected imported environment: %+v", envs)
	}
}

func TestWorkspaceService_ImportPostmanEnvironment(t *testing.T) {
	svc, _ := newTestWorkspaceService(t)
	if _, err := svc.SelectWorkspace(t.TempDir()); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	envPath := filepath.Join(t.TempDir(), "prod.postman_environment.json")
	postmanEnvJSON := `{
  "id": "pm-env-123",
  "name": "Production",
  "_postman_variable_scope": "environment",
  "values": [
    { "key": "base_url", "value": "https://api.example.com", "type": "default", "enabled": true },
    { "key": "api_key", "value": "secret-123", "type": "secret" },
    { "key": "debug", "value": false, "enabled": false }
  ]
}`
	if err := os.WriteFile(envPath, []byte(postmanEnvJSON), 0o644); err != nil {
		t.Fatalf("WriteFile envPath failed: %v", err)
	}

	res, err := svc.ImportFile(envPath)
	if err != nil {
		t.Fatalf("ImportFile Postman environment failed: %v", err)
	}
	if res.SourceFormat != storage.ImportFormatPostmanEnvironment || res.Type != storage.ExportTypeEnvironment {
		t.Fatalf("unexpected Postman environment ImportResult metadata: %+v", res)
	}
	if res.Collection != nil {
		t.Fatalf("expected nil Collection, got %+v", res.Collection)
	}
	if len(res.Environments) != 1 || res.Environments[0].Name != "Production" || res.Environments[0].VariableCount != 3 || res.Environments[0].Renamed {
		t.Fatalf("unexpected Postman environment summary: %+v", res.Environments)
	}
	if len(res.Warnings) != 1 {
		t.Fatalf("expected 1 warning for secret variable, got %v", res.Warnings)
	}

	envs, err := svc.ListEnvironments()
	if err != nil {
		t.Fatalf("ListEnvironments failed: %v", err)
	}
	if len(envs) != 1 || envs[0].Name != "Production" || len(envs[0].Variables) != 3 {
		t.Fatalf("unexpected persisted environments: %+v", envs)
	}
	if envs[0].Variables[1].Key != "api_key" || !envs[0].Variables[1].Enabled || envs[0].Variables[2].Value != "false" || envs[0].Variables[2].Enabled {
		t.Fatalf("unexpected persisted variables: %+v", envs[0].Variables)
	}
}

func TestWorkspaceService_SidebarWidthPersistence(t *testing.T) {
	svc, configPath := newTestWorkspaceService(t)

	initial, err := svc.GetSidebarWidth()
	if err != nil {
		t.Fatalf("GetSidebarWidth failed: %v", err)
	}
	if initial != storage.DefaultSidebarWidth {
		t.Errorf("expected default sidebar width %d, got %d", storage.DefaultSidebarWidth, initial)
	}

	saved, err := svc.SetSidebarWidth(340)
	if err != nil {
		t.Fatalf("SetSidebarWidth(340) failed: %v", err)
	}
	if saved != 340 {
		t.Errorf("expected saved sidebar width 340, got %d", saved)
	}

	reloadedStore, err := storage.NewStore(configPath)
	if err != nil {
		t.Fatalf("storage.NewStore reload failed: %v", err)
	}
	reloadedSvc := NewWorkspaceService(reloadedStore)

	afterReload, err := reloadedSvc.GetSidebarWidth()
	if err != nil {
		t.Fatalf("reloaded GetSidebarWidth failed: %v", err)
	}
	if afterReload != 340 {
		t.Errorf("expected sidebar width 340 after reload, got %d", afterReload)
	}

	clamped, err := reloadedSvc.SetSidebarWidth(999)
	if err != nil {
		t.Fatalf("SetSidebarWidth(999) failed: %v", err)
	}
	if clamped != storage.MaxSidebarWidth {
		t.Errorf("expected clamped max sidebar width %d, got %d", storage.MaxSidebarWidth, clamped)
	}
}

func TestWorkspaceService_ThemePersistence(t *testing.T) {
	svc, configPath := newTestWorkspaceService(t)

	initial, err := svc.GetTheme()
	if err != nil {
		t.Fatalf("GetTheme failed: %v", err)
	}
	if initial != storage.DefaultTheme {
		t.Errorf("expected default theme %q, got %q", storage.DefaultTheme, initial)
	}

	saved, err := svc.SetTheme("light")
	if err != nil {
		t.Fatalf("SetTheme(light) failed: %v", err)
	}
	if saved != storage.ThemeLight {
		t.Errorf("expected saved theme %q, got %q", storage.ThemeLight, saved)
	}

	reloadedStore, err := storage.NewStore(configPath)
	if err != nil {
		t.Fatalf("storage.NewStore reload failed: %v", err)
	}
	reloadedSvc := NewWorkspaceService(reloadedStore)

	afterReload, err := reloadedSvc.GetTheme()
	if err != nil {
		t.Fatalf("reloaded GetTheme failed: %v", err)
	}
	if afterReload != storage.ThemeLight {
		t.Errorf("expected theme %q after reload, got %q", storage.ThemeLight, afterReload)
	}

	fallback, err := reloadedSvc.SetTheme("invalid-theme")
	if err != nil {
		t.Fatalf("SetTheme(invalid-theme) failed: %v", err)
	}
	if fallback != storage.DefaultTheme {
		t.Errorf("expected fallback theme %q, got %q", storage.DefaultTheme, fallback)
	}
}

func TestWorkspaceService_FoldersAndRecursiveSummaries(t *testing.T) {
	svc, _ := newTestWorkspaceService(t)
	wsDir := t.TempDir()
	if _, err := svc.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	col, err := svc.CreateCollection("Orders API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	if _, err := svc.CreateRequest(col.ID, SaveRequestInput{
		Name:   "Health",
		Method: "GET",
		URL:    "https://orders.test/health",
	}); err != nil {
		t.Fatalf("CreateRequest root failed: %v", err)
	}

	rootFolder, err := svc.CreateFolder(col.ID, "", "V1")
	if err != nil {
		t.Fatalf("CreateFolder root failed: %v", err)
	}
	subFolder, err := svc.CreateFolder(col.ID, rootFolder.ID, "Invoices")
	if err != nil {
		t.Fatalf("CreateFolder sub failed: %v", err)
	}

	nestedReq, err := svc.CreateRequestInFolder(col.ID, subFolder.ID, SaveRequestInput{
		Name:   "List Invoices",
		Method: "GET",
		URL:    "https://orders.test/v1/invoices",
	})
	if err != nil {
		t.Fatalf("CreateRequestInFolder failed: %v", err)
	}

	renamedFolder, err := svc.RenameFolder(col.ID, subFolder.ID, "Billing")
	if err != nil {
		t.Fatalf("RenameFolder failed: %v", err)
	}
	if renamedFolder.Name != "Billing" || renamedFolder.RequestCount != 1 {
		t.Errorf("unexpected renamed FolderSummary: %+v", renamedFolder)
	}

	cols, err := svc.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if len(cols) != 1 {
		t.Fatalf("expected 1 collection, got %d", len(cols))
	}
	if cols[0].FolderCount != 2 || cols[0].RequestCount != 2 {
		t.Fatalf("expected recursive counts 2 folders / 2 requests, got %d folders / %d requests", cols[0].FolderCount, cols[0].RequestCount)
	}
	if len(cols[0].Folders) != 1 || cols[0].Folders[0].RequestCount != 1 || cols[0].Folders[0].Folders[0].Name != "Billing" {
		t.Fatalf("unexpected recursive FolderSummary tree: %+v", cols[0].Folders)
	}

	// Verify ExportCollection reports recursive RequestCount.
	exportPath := filepath.Join(t.TempDir(), "orders.collection.json")
	exportRes, err := svc.ExportCollection(col.ID, exportPath)
	if err != nil {
		t.Fatalf("ExportCollection failed: %v", err)
	}
	if exportRes.RequestCount != 2 {
		t.Errorf("expected ExportCollection RequestCount 2, got %d", exportRes.RequestCount)
	}

	// Verify DeleteFolder cascades nested requests.
	if err := svc.DeleteFolder(col.ID, rootFolder.ID); err != nil {
		t.Fatalf("DeleteFolder failed: %v", err)
	}
	if _, err := svc.GetRequest(col.ID, nestedReq.ID); err == nil {
		t.Errorf("expected nested request to be deleted with parent folder")
	}
	colsAfter, err := svc.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections after DeleteFolder failed: %v", err)
	}
	if colsAfter[0].FolderCount != 0 || colsAfter[0].RequestCount != 1 {
		t.Errorf("expected 0 folders and 1 root request remaining, got %d folders / %d requests", colsAfter[0].FolderCount, colsAfter[0].RequestCount)
	}
}

func TestWorkspaceService_MoveRequest(t *testing.T) {
	svc, configPath := newTestWorkspaceService(t)
	wsDir := t.TempDir()
	if _, err := svc.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	col, err := svc.CreateCollection("Users API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}
	otherCol, err := svc.CreateCollection("Other API")
	if err != nil {
		t.Fatalf("CreateCollection other failed: %v", err)
	}
	otherFolder, err := svc.CreateFolder(otherCol.ID, "", "Foreign Folder")
	if err != nil {
		t.Fatalf("CreateFolder other failed: %v", err)
	}

	rootFolder, err := svc.CreateFolder(col.ID, "", "Auth")
	if err != nil {
		t.Fatalf("CreateFolder Auth failed: %v", err)
	}
	nestedFolder, err := svc.CreateFolder(col.ID, rootFolder.ID, "OAuth")
	if err != nil {
		t.Fatalf("CreateFolder OAuth failed: %v", err)
	}

	req, err := svc.CreateRequest(col.ID, SaveRequestInput{
		Name:   "Refresh Token",
		Method: "POST",
		URL:    "https://users.test/oauth/refresh",
		Auth:   HTTPAuth{Type: "bearer", Token: "tok-1"},
	})
	if err != nil {
		t.Fatalf("CreateRequest failed: %v", err)
	}

	// Move root -> nested folder.
	moved, err := svc.MoveRequest(col.ID, req.ID, nestedFolder.ID)
	if err != nil {
		t.Fatalf("MoveRequest root->nested failed: %v", err)
	}
	if moved.ID != req.ID || moved.Auth.Token != "tok-1" {
		t.Fatalf("unexpected moved request: %+v", moved)
	}

	// Updating the request after moving (e.g., auto-save / manual save from open tab) continues working by ID.
	updated, err := svc.UpdateRequest(col.ID, req.ID, SaveRequestInput{
		Name:   "Refresh Token",
		Method: "POST",
		URL:    "https://users.test/oauth/refresh?v=2",
		Auth:   HTTPAuth{Type: "bearer", Token: "tok-2"},
	})
	if err != nil {
		t.Fatalf("UpdateRequest after move failed: %v", err)
	}
	if updated.URL != "https://users.test/oauth/refresh?v=2" || updated.Auth.Token != "tok-2" {
		t.Fatalf("unexpected updated request after move: %+v", updated)
	}

	// Cross-collection move rejected.
	if _, err := svc.MoveRequest(col.ID, req.ID, otherFolder.ID); err == nil {
		t.Fatalf("expected error for cross-collection folder target")
	}

	// Move nested -> root and verify reloaded summary counts.
	if _, err := svc.MoveRequest(col.ID, req.ID, ""); err != nil {
		t.Fatalf("MoveRequest nested->root failed: %v", err)
	}

	reloadedStore, err := storage.NewStore(configPath)
	if err != nil {
		t.Fatalf("storage.NewStore reload failed: %v", err)
	}
	reloadedSvc := NewWorkspaceService(reloadedStore)
	cols, err := reloadedSvc.ListCollections()
	if err != nil {
		t.Fatalf("reloaded ListCollections failed: %v", err)
	}
	var usersCol *CollectionSummary
	for i := range cols {
		if cols[i].ID == col.ID {
			usersCol = &cols[i]
			break
		}
	}
	if usersCol == nil {
		t.Fatalf("Users API collection not found after reload")
	}
	if usersCol.RequestCount != 1 || len(usersCol.Requests) != 1 || usersCol.Requests[0].ID != req.ID {
		t.Fatalf("expected moved request at Users API root, got %+v", usersCol)
	}
	if usersCol.Folders[0].RequestCount != 0 || usersCol.Folders[0].Folders[0].RequestCount != 0 {
		t.Fatalf("expected 0 requests in folders after moving back to root, got %+v", usersCol.Folders)
	}
}

func TestWorkspaceService_CollectionAuthPersistence(t *testing.T) {
	svc, configPath := newTestWorkspaceService(t)
	wsDir := t.TempDir()
	if _, err := svc.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	col, err := svc.CreateCollection("Core API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}
	if col.Auth.Type != storage.AuthTypeNone {
		t.Fatalf("expected default collection auth none, got %+v", col.Auth)
	}

	updated, err := svc.UpdateCollectionAuth(col.ID, HTTPAuth{
		Type:  storage.AuthTypeBearer,
		Token: "{{core_token}}",
	})
	if err != nil {
		t.Fatalf("UpdateCollectionAuth failed: %v", err)
	}
	if updated.Auth != (HTTPAuth{Type: storage.AuthTypeBearer, Token: "{{core_token}}"}) {
		t.Fatalf("unexpected updated collection auth: %+v", updated.Auth)
	}

	// Rejects "inherit" at collection level.
	if _, err := svc.UpdateCollectionAuth(col.ID, HTTPAuth{Type: storage.AuthTypeInherit}); err == nil {
		t.Fatalf("expected error when setting collection auth to inherit")
	}

	// Reload via fresh service and check both GetWorkspaceState and ListCollections.
	reloadedStore, err := storage.NewStore(configPath)
	if err != nil {
		t.Fatalf("storage.NewStore reload failed: %v", err)
	}
	reloadedSvc := NewWorkspaceService(reloadedStore)

	state, err := reloadedSvc.GetWorkspaceState()
	if err != nil {
		t.Fatalf("GetWorkspaceState failed: %v", err)
	}
	if len(state.Collections) != 1 || state.Collections[0].Auth != (HTTPAuth{Type: storage.AuthTypeBearer, Token: "{{core_token}}"}) {
		t.Fatalf("expected persisted collection auth in WorkspaceState, got %+v", state.Collections)
	}
}
