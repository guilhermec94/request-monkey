package storage

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestImportFile_CollectionRoundTrip(t *testing.T) {
	srcStore, _ := newTestStoreWithWorkspace(t)

	col, err := srcStore.CreateCollection("Payments API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	req1, err := srcStore.CreateRequest(col.ID, RequestInput{
		Name:   "Create Charge",
		Method: "POST",
		URL:    "{{base_url}}/v1/charges",
		Params: []KeyValue{
			{Key: "idempotency", Value: "{{$uuid}}", Enabled: true},
			{Key: "debug", Value: "1", Enabled: false},
		},
		Headers: []KeyValue{
			{Key: "X-Custom", Value: "abc", Enabled: true},
		},
		Body: RequestBody{
			Mode:    "raw",
			RawType: "json",
			Raw:     `{"amount":1000}`,
		},
		Auth: RequestAuth{
			Type:  "bearer",
			Token: "{{api_token}}",
		},
	})
	if err != nil {
		t.Fatalf("CreateRequest 1 failed: %v", err)
	}

	req2, err := srcStore.CreateRequest(col.ID, RequestInput{
		Name:   "Upload Receipt",
		Method: "POST",
		URL:    "{{base_url}}/v1/receipts",
		Body: RequestBody{
			Mode: "multipart/form-data",
			MultipartFields: []MultipartField{
				{Key: "note", Type: "text", Value: "Invoice", Enabled: true},
				{Key: "file", Type: "file", Value: "/tmp/receipt.pdf", Enabled: true},
			},
		},
		Auth: RequestAuth{
			Type:     "basic",
			Username: "svc",
			Password: "secret",
		},
	})
	if err != nil {
		t.Fatalf("CreateRequest 2 failed: %v", err)
	}

	exportPath := filepath.Join(t.TempDir(), "payments.collection.json")
	if _, err := srcStore.ExportCollection(col.ID, exportPath); err != nil {
		t.Fatalf("ExportCollection failed: %v", err)
	}

	// Import into a brand new workspace.
	dstStore, _ := newTestStoreWithWorkspace(t)
	result, err := dstStore.ImportFile(exportPath)
	if err != nil {
		t.Fatalf("ImportFile failed: %v", err)
	}

	if result.Type != ExportTypeCollection {
		t.Errorf("expected type %q, got %q", ExportTypeCollection, result.Type)
	}
	if result.Path != exportPath {
		t.Errorf("expected path %q, got %q", exportPath, result.Path)
	}
	if result.Collection == nil {
		t.Fatalf("expected non-nil Collection summary")
	}
	if result.Collection.Name != "Payments API" || result.Collection.OriginalName != "Payments API" || result.Collection.Renamed {
		t.Errorf("unexpected collection summary: %+v", result.Collection)
	}
	if result.Collection.ID == "" || result.Collection.ID == col.ID {
		t.Errorf("expected fresh collection ID distinct from %q, got %q", col.ID, result.Collection.ID)
	}
	if result.Collection.RequestCount != 2 {
		t.Errorf("expected 2 requests, got %d", result.Collection.RequestCount)
	}
	if len(result.Environments) != 0 {
		t.Errorf("expected 0 environments, got %d", len(result.Environments))
	}

	// Verify persisted data survives reload.
	collections, err := dstStore.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if len(collections) != 1 {
		t.Fatalf("expected 1 collection in destination workspace, got %d", len(collections))
	}
	imported := collections[0]
	if imported.ID != result.Collection.ID || imported.Name != "Payments API" || imported.SchemaVersion != SchemaVersion {
		t.Fatalf("unexpected persisted collection metadata: %+v", imported)
	}
	if len(imported.Requests) != 2 {
		t.Fatalf("expected 2 persisted requests, got %d", len(imported.Requests))
	}

	got1 := imported.Requests[0]
	if got1.ID == "" || got1.ID == req1.ID {
		t.Errorf("expected fresh request 1 ID distinct from %q, got %q", req1.ID, got1.ID)
	}
	if got1.Name != req1.Name || got1.Method != req1.Method || got1.URL != req1.URL {
		t.Errorf("request 1 basics mismatch: got %+v, want %+v", got1, req1)
	}
	if !reflect.DeepEqual(got1.Params, req1.Params) || !reflect.DeepEqual(got1.Headers, req1.Headers) || !reflect.DeepEqual(got1.Body, req1.Body) || !reflect.DeepEqual(got1.Auth, req1.Auth) {
		t.Errorf("request 1 payload mismatch: got %+v, want %+v", got1, req1)
	}

	got2 := imported.Requests[1]
	if got2.ID == "" || got2.ID == req2.ID || got2.ID == got1.ID {
		t.Errorf("expected unique fresh request 2 ID, got %q", got2.ID)
	}
	if !reflect.DeepEqual(got2.Body, req2.Body) || !reflect.DeepEqual(got2.Auth, req2.Auth) {
		t.Errorf("request 2 payload mismatch: got %+v, want %+v", got2, req2)
	}
}

func TestImportFile_EnvironmentRoundTrip(t *testing.T) {
	srcStore, _ := newTestStoreWithWorkspace(t)

	env, err := srcStore.CreateEnvironment("Staging")
	if err != nil {
		t.Fatalf("CreateEnvironment failed: %v", err)
	}
	updated, err := srcStore.UpdateEnvironment(env.ID, EnvironmentInput{
		Name: "Staging",
		Variables: []KeyValue{
			{Key: "base_url", Value: "https://staging.example.com", Enabled: true},
			{Key: "debug", Value: "true", Enabled: false},
		},
	})
	if err != nil {
		t.Fatalf("UpdateEnvironment failed: %v", err)
	}

	exportPath := filepath.Join(t.TempDir(), "staging.environment.json")
	if _, err := srcStore.ExportEnvironment(env.ID, exportPath); err != nil {
		t.Fatalf("ExportEnvironment failed: %v", err)
	}

	dstStore, _ := newTestStoreWithWorkspace(t)
	result, err := dstStore.ImportFile(exportPath)
	if err != nil {
		t.Fatalf("ImportFile failed: %v", err)
	}

	if result.Type != ExportTypeEnvironment {
		t.Errorf("expected type %q, got %q", ExportTypeEnvironment, result.Type)
	}
	if result.Collection != nil {
		t.Errorf("expected nil collection for environment import, got %+v", result.Collection)
	}
	if len(result.Environments) != 1 {
		t.Fatalf("expected 1 imported environment, got %d", len(result.Environments))
	}
	summary := result.Environments[0]
	if summary.Name != "Staging" || summary.OriginalName != "Staging" || summary.Renamed || summary.VariableCount != 2 {
		t.Errorf("unexpected environment summary: %+v", summary)
	}
	if summary.ID == "" || summary.ID == env.ID {
		t.Errorf("expected fresh environment ID distinct from %q, got %q", env.ID, summary.ID)
	}

	envs, err := dstStore.ListEnvironments()
	if err != nil {
		t.Fatalf("ListEnvironments failed: %v", err)
	}
	if len(envs) != 1 {
		t.Fatalf("expected 1 environment in destination workspace, got %d", len(envs))
	}
	if !reflect.DeepEqual(envs[0].Variables, updated.Variables) {
		t.Errorf("imported variables mismatch: got %+v, want %+v", envs[0].Variables, updated.Variables)
	}
}

func TestImportFile_BundleRoundTrip(t *testing.T) {
	srcStore, _ := newTestStoreWithWorkspace(t)

	col, err := srcStore.CreateCollection("Orders API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}
	if _, err := srcStore.CreateRequest(col.ID, RequestInput{
		Name:   "List Orders",
		Method: "GET",
		URL:    "{{base_url}}/orders",
	}); err != nil {
		t.Fatalf("CreateRequest failed: %v", err)
	}

	env1, err := srcStore.CreateEnvironment("Local")
	if err != nil {
		t.Fatalf("CreateEnvironment 1 failed: %v", err)
	}
	if _, err := srcStore.UpdateEnvironment(env1.ID, EnvironmentInput{
		Name:      "Local",
		Variables: []KeyValue{{Key: "base_url", Value: "http://localhost:8080", Enabled: true}},
	}); err != nil {
		t.Fatalf("UpdateEnvironment 1 failed: %v", err)
	}

	env2, err := srcStore.CreateEnvironment("Production")
	if err != nil {
		t.Fatalf("CreateEnvironment 2 failed: %v", err)
	}
	if _, err := srcStore.UpdateEnvironment(env2.ID, EnvironmentInput{
		Name:      "Production",
		Variables: []KeyValue{{Key: "base_url", Value: "https://api.example.com", Enabled: true}},
	}); err != nil {
		t.Fatalf("UpdateEnvironment 2 failed: %v", err)
	}

	exportPath := filepath.Join(t.TempDir(), "orders.bundle.json")
	if _, err := srcStore.ExportBundle(col.ID, []string{env1.ID, env2.ID}, exportPath); err != nil {
		t.Fatalf("ExportBundle failed: %v", err)
	}

	dstStore, _ := newTestStoreWithWorkspace(t)
	result, err := dstStore.ImportFile(exportPath)
	if err != nil {
		t.Fatalf("ImportFile failed: %v", err)
	}

	if result.Type != ExportTypeBundle {
		t.Errorf("expected type %q, got %q", ExportTypeBundle, result.Type)
	}
	if result.Collection == nil || result.Collection.Name != "Orders API" || result.Collection.RequestCount != 1 {
		t.Errorf("unexpected collection summary: %+v", result.Collection)
	}
	if len(result.Environments) != 2 {
		t.Fatalf("expected 2 imported environments, got %d", len(result.Environments))
	}
	if result.Environments[0].Name != "Local" || result.Environments[1].Name != "Production" {
		t.Errorf("unexpected environment summaries: %+v", result.Environments)
	}

	cols, err := dstStore.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if len(cols) != 1 || len(cols[0].Requests) != 1 {
		t.Fatalf("unexpected destination collections: %+v", cols)
	}

	envs, err := dstStore.ListEnvironments()
	if err != nil {
		t.Fatalf("ListEnvironments failed: %v", err)
	}
	if len(envs) != 2 {
		t.Fatalf("expected 2 destination environments, got %d", len(envs))
	}
}

func TestImportFile_CollisionHandlingPreservesExisting(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	// Existing collection and environment in the same workspace.
	col, err := store.CreateCollection("Payments API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}
	origReq, err := store.CreateRequest(col.ID, RequestInput{
		Name:   "Original Request",
		Method: "GET",
		URL:    "https://original.example.com",
	})
	if err != nil {
		t.Fatalf("CreateRequest failed: %v", err)
	}

	env, err := store.CreateEnvironment("Staging")
	if err != nil {
		t.Fatalf("CreateEnvironment failed: %v", err)
	}
	if _, err := store.UpdateEnvironment(env.ID, EnvironmentInput{
		Name:      "Staging",
		Variables: []KeyValue{{Key: "host", Value: "original-staging", Enabled: true}},
	}); err != nil {
		t.Fatalf("UpdateEnvironment failed: %v", err)
	}
	if _, err := store.SetActiveEnvironment(env.ID); err != nil {
		t.Fatalf("SetActiveEnvironment failed: %v", err)
	}

	bundlePath := filepath.Join(t.TempDir(), "payments.bundle.json")
	if _, err := store.ExportBundle(col.ID, []string{env.ID}, bundlePath); err != nil {
		t.Fatalf("ExportBundle failed: %v", err)
	}

	// Re-import into the SAME workspace: first collision -> " (imported)".
	res1, err := store.ImportFile(bundlePath)
	if err != nil {
		t.Fatalf("first re-import failed: %v", err)
	}
	if res1.Collection == nil || !res1.Collection.Renamed || res1.Collection.Name != "Payments API (imported)" || res1.Collection.OriginalName != "Payments API" {
		t.Fatalf("unexpected first re-import collection summary: %+v", res1.Collection)
	}
	if res1.Collection.ID == col.ID {
		t.Fatalf("re-imported collection must not reuse existing ID %q", col.ID)
	}
	if len(res1.Environments) != 1 || !res1.Environments[0].Renamed || res1.Environments[0].Name != "Staging (imported)" {
		t.Fatalf("unexpected first re-import environment summary: %+v", res1.Environments)
	}
	if res1.Environments[0].ID == env.ID {
		t.Fatalf("re-imported environment must not reuse existing ID %q", env.ID)
	}

	// Re-import again: second collision -> " (imported 2)".
	res2, err := store.ImportFile(bundlePath)
	if err != nil {
		t.Fatalf("second re-import failed: %v", err)
	}
	if res2.Collection == nil || !res2.Collection.Renamed || res2.Collection.Name != "Payments API (imported 2)" {
		t.Fatalf("unexpected second re-import collection summary: %+v", res2.Collection)
	}
	if len(res2.Environments) != 1 || !res2.Environments[0].Renamed || res2.Environments[0].Name != "Staging (imported 2)" {
		t.Fatalf("unexpected second re-import environment summary: %+v", res2.Environments)
	}

	// Verify original collection, request, environment, and active environment are untouched.
	gotOrigReq, err := store.GetRequest(col.ID, origReq.ID)
	if err != nil {
		t.Fatalf("original request should still exist: %v", err)
	}
	if gotOrigReq.URL != "https://original.example.com" {
		t.Errorf("original request was modified: %+v", gotOrigReq)
	}
	gotOrigEnv, err := store.GetEnvironment(env.ID)
	if err != nil {
		t.Fatalf("original environment should still exist: %v", err)
	}
	if gotOrigEnv.Name != "Staging" || len(gotOrigEnv.Variables) != 1 || gotOrigEnv.Variables[0].Value != "original-staging" {
		t.Errorf("original environment was modified: %+v", gotOrigEnv)
	}
	activeID, err := store.GetActiveEnvironmentID()
	if err != nil {
		t.Fatalf("GetActiveEnvironmentID failed: %v", err)
	}
	if activeID != env.ID {
		t.Errorf("expected active environment to remain %q, got %q", env.ID, activeID)
	}

	cols, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if len(cols) != 3 {
		t.Errorf("expected 3 total collections, got %d", len(cols))
	}
	envs, err := store.ListEnvironments()
	if err != nil {
		t.Fatalf("ListEnvironments failed: %v", err)
	}
	if len(envs) != 3 {
		t.Errorf("expected 3 total environments, got %d", len(envs))
	}
}

func TestImportFile_CaseInsensitiveAndInBundleDuplicateNames(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	if _, err := store.CreateCollection("orders api"); err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	// Bundle with collection colliding case-insensitively and two environments sharing the same name.
	rawBundle := `{
  "schemaVersion": 1,
  "type": "bundle",
  "exportedAt": "2026-12-23T16:45:00Z",
  "collection": {
    "schemaVersion": 1,
    "id": "same-id",
    "name": "Orders API",
    "requests": []
  },
  "environments": [
    {
      "schemaVersion": 1,
      "id": "env-1",
      "name": "Dev",
      "variables": [{"key": "a", "value": "1", "enabled": true}]
    },
    {
      "schemaVersion": 1,
      "id": "env-1",
      "name": "dev",
      "variables": [{"key": "b", "value": "2", "enabled": true}]
    }
  ]
}`
	filePath := filepath.Join(t.TempDir(), "dups.bundle.json")
	if err := os.WriteFile(filePath, []byte(rawBundle), 0o644); err != nil {
		t.Fatalf("WriteFile failed: %v", err)
	}

	result, err := store.ImportFile(filePath)
	if err != nil {
		t.Fatalf("ImportFile failed: %v", err)
	}

	if result.Collection == nil || result.Collection.Name != "Orders API (imported)" || !result.Collection.Renamed {
		t.Errorf("expected case-insensitive collision rename for collection, got %+v", result.Collection)
	}
	if len(result.Environments) != 2 {
		t.Fatalf("expected 2 imported environments, got %d", len(result.Environments))
	}
	if result.Environments[0].Name != "Dev" || result.Environments[0].Renamed {
		t.Errorf("first env should keep original name: %+v", result.Environments[0])
	}
	if result.Environments[1].Name != "dev (imported)" || !result.Environments[1].Renamed {
		t.Errorf("second env should be disambiguated: %+v", result.Environments[1])
	}
	if result.Environments[0].ID == result.Environments[1].ID {
		t.Errorf("duplicate IDs in bundle should receive distinct fresh UUIDs, got %q", result.Environments[0].ID)
	}
}

func TestImportFile_ValidationErrorsAndNoPartialWrites(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)
	tmpDir := t.TempDir()

	writeFile := func(name, content string) string {
		t.Helper()
		p := filepath.Join(tmpDir, name)
		if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
			t.Fatalf("WriteFile %s failed: %v", name, err)
		}
		return p
	}

	cases := []struct {
		name       string
		path       string
		wantErr    error
		wantSubstr string
	}{
		{
			name:    "empty path",
			path:    "   ",
			wantErr: ErrInvalidImportPath,
		},
		{
			name:    "missing file",
			path:    filepath.Join(tmpDir, "does-not-exist.json"),
			wantErr: ErrImportFileNotFound,
		},
		{
			name:    "directory path",
			path:    tmpDir,
			wantErr: ErrImportPathIsDirectory,
		},
		{
			name:    "empty file",
			path:    writeFile("empty.json", "   \n"),
			wantErr: ErrInvalidImportFormat,
		},
		{
			name:    "invalid json",
			path:    writeFile("bad.json", "{not valid json"),
			wantErr: ErrInvalidImportFormat,
		},
		{
			name:    "json array instead of object",
			path:    writeFile("array.json", `[{"schemaVersion":1}]`),
			wantErr: ErrInvalidImportFormat,
		},
		{
			name:    "missing schemaVersion",
			path:    writeFile("no-version.json", `{"type":"collection","collection":{"name":"X"}}`),
			wantErr: ErrUnsupportedImportVersion,
		},
		{
			name:       "unsupported schemaVersion",
			path:       writeFile("v2.json", `{"schemaVersion":2,"type":"collection","collection":{"name":"X"}}`),
			wantErr:    ErrUnsupportedImportVersion,
			wantSubstr: "schemaVersion 2",
		},
		{
			name:    "missing type",
			path:    writeFile("no-type.json", `{"schemaVersion":1}`),
			wantErr: ErrUnsupportedImportType,
		},
		{
			name:       "unsupported type",
			path:       writeFile("bad-type.json", `{"schemaVersion":1,"type":"postman"}`),
			wantErr:    ErrUnsupportedImportType,
			wantSubstr: "postman",
		},
		{
			name:    "collection missing payload",
			path:    writeFile("missing-col.json", `{"schemaVersion":1,"type":"collection"}`),
			wantErr: ErrInvalidImportFormat,
		},
		{
			name:    "collection blank name",
			path:    writeFile("blank-col.json", `{"schemaVersion":1,"type":"collection","collection":{"name":"   "}}`),
			wantErr: ErrInvalidImportFormat,
		},
		{
			name:    "collection request blank name",
			path:    writeFile("blank-req.json", `{"schemaVersion":1,"type":"collection","collection":{"name":"API","requests":[{"name":""}]}}`),
			wantErr: ErrInvalidImportFormat,
		},
		{
			name:    "collection unsupported nested schemaVersion",
			path:    writeFile("bad-col-ver.json", `{"schemaVersion":1,"type":"collection","collection":{"schemaVersion":9,"name":"API"}}`),
			wantErr: ErrUnsupportedImportVersion,
		},
		{
			name:    "environment missing payload",
			path:    writeFile("missing-env.json", `{"schemaVersion":1,"type":"environment"}`),
			wantErr: ErrInvalidImportFormat,
		},
		{
			name:    "environment blank name",
			path:    writeFile("blank-env.json", `{"schemaVersion":1,"type":"environment","environment":{"name":""}}`),
			wantErr: ErrInvalidImportFormat,
		},
		{
			name:    "bundle empty environments",
			path:    writeFile("bundle-no-envs.json", `{"schemaVersion":1,"type":"bundle","collection":{"name":"API"},"environments":[]}`),
			wantErr: ErrInvalidImportFormat,
		},
		{
			name:    "bundle with invalid second environment must not write collection",
			path:    writeFile("bundle-bad-env.json", `{"schemaVersion":1,"type":"bundle","collection":{"name":"API"},"environments":[{"name":"Dev"},{"name":"  "}]}`),
			wantErr: ErrInvalidImportFormat,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := store.ImportFile(tc.path)
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("expected error %v, got %v", tc.wantErr, err)
			}
			if tc.wantSubstr != "" && !strings.Contains(err.Error(), tc.wantSubstr) {
				t.Errorf("expected error message to contain %q, got %q", tc.wantSubstr, err.Error())
			}
		})
	}

	// Verify zero partial writes occurred in the workspace across all invalid cases.
	cols, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if len(cols) != 0 {
		t.Errorf("expected 0 collections after failed imports, got %d", len(cols))
	}
	envs, err := store.ListEnvironments()
	if err != nil {
		t.Fatalf("ListEnvironments failed: %v", err)
	}
	if len(envs) != 0 {
		t.Errorf("expected 0 environments after failed imports, got %d", len(envs))
	}
}

func TestImportFile_NoWorkspace(t *testing.T) {
	configPath := filepath.Join(t.TempDir(), "config.json")
	store, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore failed: %v", err)
	}

	validFile := filepath.Join(t.TempDir(), "env.json")
	if err := os.WriteFile(validFile, []byte(`{"schemaVersion":1,"type":"environment","environment":{"name":"Local","variables":[]}}`), 0o644); err != nil {
		t.Fatalf("WriteFile failed: %v", err)
	}

	_, err = store.ImportFile(validFile)
	if !errors.Is(err, ErrNoWorkspace) {
		t.Fatalf("expected ErrNoWorkspace, got %v", err)
	}
}

func TestImportFile_CollectionWithNestedFoldersRoundTrip(t *testing.T) {
	srcStore, _ := newTestStoreWithWorkspace(t)

	col, err := srcStore.CreateCollection("Users Service")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}
	rootReq, err := srcStore.CreateRequest(col.ID, RequestInput{
		Name:   "Health",
		Method: "GET",
		URL:    "{{base_url}}/health",
	})
	if err != nil {
		t.Fatalf("CreateRequest root failed: %v", err)
	}
	usersFolder, err := srcStore.CreateFolder(col.ID, "", "Users")
	if err != nil {
		t.Fatalf("CreateFolder Users failed: %v", err)
	}
	adminFolder, err := srcStore.CreateFolder(col.ID, usersFolder.ID, "Admin")
	if err != nil {
		t.Fatalf("CreateFolder Admin failed: %v", err)
	}
	emptyFolder, err := srcStore.CreateFolder(col.ID, "", "Empty")
	if err != nil {
		t.Fatalf("CreateFolder Empty failed: %v", err)
	}
	listReq, err := srcStore.CreateRequestInFolder(col.ID, usersFolder.ID, RequestInput{
		Name:   "List Users",
		Method: "GET",
		URL:    "{{base_url}}/users",
	})
	if err != nil {
		t.Fatalf("CreateRequestInFolder Users failed: %v", err)
	}
	promoteReq, err := srcStore.CreateRequestInFolder(col.ID, adminFolder.ID, RequestInput{
		Name:   "Promote User",
		Method: "POST",
		URL:    "{{base_url}}/users/promote",
		Auth:   RequestAuth{Type: "bearer", Token: "{{admin_token}}"},
	})
	if err != nil {
		t.Fatalf("CreateRequestInFolder Admin failed: %v", err)
	}

	exportPath := filepath.Join(t.TempDir(), "users-service.collection.json")
	if _, err := srcStore.ExportCollection(col.ID, exportPath); err != nil {
		t.Fatalf("ExportCollection failed: %v", err)
	}

	dstStore, _ := newTestStoreWithWorkspace(t)
	result, err := dstStore.ImportFile(exportPath)
	if err != nil {
		t.Fatalf("ImportFile failed: %v", err)
	}
	if result.Collection == nil || result.Collection.FolderCount != 3 || result.Collection.RequestCount != 3 {
		t.Fatalf("expected 3 folders and 3 requests in import summary, got %+v", result.Collection)
	}

	cols, err := dstStore.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if len(cols) != 1 {
		t.Fatalf("expected 1 imported collection, got %d", len(cols))
	}
	imported := cols[0]
	if imported.TotalFolderCount() != 3 || imported.TotalRequestCount() != 3 {
		t.Fatalf("expected 3 folders and 3 requests on disk, got %d folders, %d requests", imported.TotalFolderCount(), imported.TotalRequestCount())
	}
	if len(imported.Requests) != 1 || imported.Requests[0].Name != "Health" || imported.Requests[0].ID == rootReq.ID {
		t.Errorf("unexpected imported root request: %+v", imported.Requests)
	}
	if len(imported.Folders) != 2 || imported.Folders[0].Name != "Users" || imported.Folders[1].Name != "Empty" {
		t.Fatalf("unexpected imported top-level folders: %+v", imported.Folders)
	}
	if imported.Folders[0].ID == usersFolder.ID || imported.Folders[1].ID == emptyFolder.ID {
		t.Errorf("imported folders must receive fresh UUIDs")
	}
	if len(imported.Folders[0].Requests) != 1 || imported.Folders[0].Requests[0].Name != "List Users" || imported.Folders[0].Requests[0].ID == listReq.ID {
		t.Errorf("unexpected imported Users folder requests: %+v", imported.Folders[0].Requests)
	}
	if len(imported.Folders[0].Folders) != 1 || imported.Folders[0].Folders[0].Name != "Admin" || imported.Folders[0].Folders[0].ID == adminFolder.ID {
		t.Fatalf("unexpected imported Admin subfolder: %+v", imported.Folders[0].Folders)
	}
	gotPromote := imported.Folders[0].Folders[0].Requests[0]
	if gotPromote.Name != "Promote User" || gotPromote.ID == promoteReq.ID || gotPromote.Auth.Token != "{{admin_token}}" {
		t.Errorf("unexpected imported nested Admin request: %+v", gotPromote)
	}
}

func TestImportFile_FolderValidationErrors(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)
	dir := t.TempDir()

	writeFile := func(name, content string) string {
		p := filepath.Join(dir, name)
		if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
			t.Fatalf("WriteFile %s failed: %v", name, err)
		}
		return p
	}

	missingFolderName := writeFile("missing-folder-name.json", `{
		"schemaVersion": 1,
		"type": "collection",
		"collection": {
			"name": "API",
			"folders": [{ "name": "   ", "folders": [], "requests": [] }],
			"requests": []
		}
	}`)
	if _, err := store.ImportFile(missingFolderName); !errors.Is(err, ErrInvalidImportFormat) {
		t.Errorf("expected ErrInvalidImportFormat for blank folder name, got %v", err)
	}

	missingNestedReqName := writeFile("missing-nested-req-name.json", `{
		"schemaVersion": 1,
		"type": "collection",
		"collection": {
			"name": "API",
			"folders": [{
				"name": "Users",
				"folders": [],
				"requests": [{ "name": "", "method": "GET", "url": "https://a.test" }]
			}],
			"requests": []
		}
	}`)
	if _, err := store.ImportFile(missingNestedReqName); !errors.Is(err, ErrInvalidImportFormat) {
		t.Errorf("expected ErrInvalidImportFormat for blank nested request name, got %v", err)
	}
}

func TestImportExport_CollectionAuthRoundTripAndValidation(t *testing.T) {
	srcStore, _ := newTestStoreWithWorkspace(t)

	col, err := srcStore.CreateCollection("Auth API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}
	if _, err := srcStore.UpdateCollectionAuth(col.ID, RequestAuth{
		Type:     AuthTypeBasic,
		Username: "{{api_user}}",
		Password: "{{api_pass}}",
	}); err != nil {
		t.Fatalf("UpdateCollectionAuth failed: %v", err)
	}
	if _, err := srcStore.CreateRequest(col.ID, RequestInput{
		Name:   "Inherited Endpoint",
		Method: "GET",
		URL:    "{{base_url}}/private",
		Auth:   RequestAuth{Type: AuthTypeInherit},
	}); err != nil {
		t.Fatalf("CreateRequest failed: %v", err)
	}
	env, err := srcStore.CreateEnvironment("Prod")
	if err != nil {
		t.Fatalf("CreateEnvironment failed: %v", err)
	}

	exportDir := t.TempDir()
	colExportPath := filepath.Join(exportDir, "auth-api.collection.json")
	bundleExportPath := filepath.Join(exportDir, "auth-api.bundle.json")

	colDoc, err := srcStore.ExportCollection(col.ID, colExportPath)
	if err != nil {
		t.Fatalf("ExportCollection failed: %v", err)
	}
	if colDoc.Collection == nil || colDoc.Collection.Auth != (RequestAuth{Type: AuthTypeBasic, Username: "{{api_user}}", Password: "{{api_pass}}"}) {
		t.Fatalf("exported collection auth mismatch: %+v", colDoc.Collection)
	}
	if _, err := srcStore.ExportBundle(col.ID, []string{env.ID}, bundleExportPath); err != nil {
		t.Fatalf("ExportBundle failed: %v", err)
	}

	dstStore, _ := newTestStoreWithWorkspace(t)

	// 1. Round-trip collection export.
	if _, err := dstStore.ImportFile(colExportPath); err != nil {
		t.Fatalf("ImportFile collection failed: %v", err)
	}
	cols, err := dstStore.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if len(cols) != 1 {
		t.Fatalf("expected 1 imported collection, got %d", len(cols))
	}
	wantColAuth := RequestAuth{Type: AuthTypeBasic, Username: "{{api_user}}", Password: "{{api_pass}}"}
	if cols[0].Auth != wantColAuth {
		t.Errorf("imported collection auth mismatch:\n got: %+v\nwant: %+v", cols[0].Auth, wantColAuth)
	}
	if len(cols[0].Requests) != 1 || cols[0].Requests[0].Auth.Type != AuthTypeInherit {
		t.Errorf("expected imported request to preserve inherit auth, got %+v", cols[0].Requests)
	}

	// 2. Round-trip bundle export.
	if _, err := dstStore.ImportFile(bundleExportPath); err != nil {
		t.Fatalf("ImportFile bundle failed: %v", err)
	}
	cols, err = dstStore.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections after bundle failed: %v", err)
	}
	if len(cols) != 2 || cols[1].Auth != wantColAuth {
		t.Errorf("expected bundle-imported collection to preserve auth %+v, got %+v", wantColAuth, cols)
	}

	// 3. Legacy native export missing collection.auth defaults to none.
	legacyPath := filepath.Join(exportDir, "legacy.collection.json")
	legacyJSON := `{
		"schemaVersion": 1,
		"type": "collection",
		"collection": {
			"name": "Legacy Export",
			"requests": [{ "name": "Ping", "method": "GET", "url": "https://a.test" }]
		}
	}`
	if err := os.WriteFile(legacyPath, []byte(legacyJSON), 0o644); err != nil {
		t.Fatalf("WriteFile legacy export failed: %v", err)
	}
	legacyRes, err := dstStore.ImportFile(legacyPath)
	if err != nil {
		t.Fatalf("ImportFile legacy export failed: %v", err)
	}
	legacyAuth, err := dstStore.GetCollectionAuth(legacyRes.Collection.ID)
	if err != nil {
		t.Fatalf("GetCollectionAuth legacy import failed: %v", err)
	}
	if legacyAuth.Type != AuthTypeNone {
		t.Errorf("expected legacy export collection auth to default to %q, got %+v", AuthTypeNone, legacyAuth)
	}

	// 4. Invalid collection.auth.type ("inherit") is rejected cleanly.
	invalidPath := filepath.Join(exportDir, "invalid-col-auth.json")
	invalidJSON := `{
		"schemaVersion": 1,
		"type": "collection",
		"collection": {
			"name": "Bad Auth Collection",
			"auth": { "type": "inherit" },
			"requests": []
		}
	}`
	if err := os.WriteFile(invalidPath, []byte(invalidJSON), 0o644); err != nil {
		t.Fatalf("WriteFile invalid export failed: %v", err)
	}
	if _, err := dstStore.ImportFile(invalidPath); !errors.Is(err, ErrInvalidImportFormat) {
		t.Errorf("expected ErrInvalidImportFormat for collection auth type inherit, got %v", err)
	}
}
