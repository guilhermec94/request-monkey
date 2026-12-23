package storage

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"
)

func newTestStoreWithWorkspace(t *testing.T) (*Store, string) {
	t.Helper()
	configPath := filepath.Join(t.TempDir(), "config.json")
	store, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore failed: %v", err)
	}
	fixed := time.Date(2026, 12, 23, 16, 45, 0, 0, time.UTC)
	store.now = func() time.Time { return fixed }

	wsDir := t.TempDir()
	if _, err := store.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}
	return store, wsDir
}

func TestExportCollection_WritesValidVersionedPayload(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	col, err := store.CreateCollection("Payments API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	req1, err := store.CreateRequest(col.ID, RequestInput{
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

	req2, err := store.CreateRequest(col.ID, RequestInput{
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

	destPath := filepath.Join(t.TempDir(), "exports", "payments.collection.json")
	returnedDoc, err := store.ExportCollection(col.ID, destPath)
	if err != nil {
		t.Fatalf("ExportCollection failed: %v", err)
	}

	data, err := os.ReadFile(destPath)
	if err != nil {
		t.Fatalf("ReadFile exported collection failed: %v", err)
	}

	// Verify exact top-level JSON shape (no unintended environment/environments keys).
	var raw map[string]any
	if err := json.Unmarshal(data, &raw); err != nil {
		t.Fatalf("json.Unmarshal raw failed: %v", err)
	}
	if _, hasEnv := raw["environment"]; hasEnv {
		t.Errorf("collection export should omit 'environment' field, got raw: %v", raw)
	}
	if _, hasEnvs := raw["environments"]; hasEnvs {
		t.Errorf("collection export should omit 'environments' field, got raw: %v", raw)
	}

	var parsed ExportDocument
	if err := json.Unmarshal(data, &parsed); err != nil {
		t.Fatalf("json.Unmarshal ExportDocument failed: %v", err)
	}

	if parsed.SchemaVersion != ExportSchemaVersion {
		t.Errorf("expected schemaVersion %d, got %d", ExportSchemaVersion, parsed.SchemaVersion)
	}
	if parsed.Type != ExportTypeCollection {
		t.Errorf("expected type %q, got %q", ExportTypeCollection, parsed.Type)
	}
	if parsed.ExportedAt != "2026-12-23T16:45:00Z" {
		t.Errorf("unexpected exportedAt: %q", parsed.ExportedAt)
	}
	if parsed.Collection == nil {
		t.Fatalf("expected non-nil collection in export document")
	}
	if parsed.Collection.ID != col.ID || parsed.Collection.Name != "Payments API" {
		t.Errorf("unexpected collection metadata: %+v", parsed.Collection)
	}
	if len(parsed.Collection.Requests) != 2 {
		t.Fatalf("expected 2 requests, got %d", len(parsed.Collection.Requests))
	}
	if !reflect.DeepEqual(parsed.Collection.Requests[0], req1) {
		t.Errorf("request 1 mismatch:\ngot:  %+v\nwant: %+v", parsed.Collection.Requests[0], req1)
	}
	if !reflect.DeepEqual(parsed.Collection.Requests[1], req2) {
		t.Errorf("request 2 mismatch:\ngot:  %+v\nwant: %+v", parsed.Collection.Requests[1], req2)
	}
	if !reflect.DeepEqual(returnedDoc, parsed) {
		t.Errorf("returned document does not match file contents")
	}
}

func TestExportEnvironment_WritesValidVersionedPayload(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	env, err := store.CreateEnvironment("Staging")
	if err != nil {
		t.Fatalf("CreateEnvironment failed: %v", err)
	}
	updated, err := store.UpdateEnvironment(env.ID, EnvironmentInput{
		Name: "Staging EU",
		Variables: []KeyValue{
			{Key: "base_url", Value: "https://staging.example.com", Enabled: true},
			{Key: "api_token", Value: "plain-text-secret", Enabled: true},
			{Key: "debug", Value: "true", Enabled: false},
		},
	})
	if err != nil {
		t.Fatalf("UpdateEnvironment failed: %v", err)
	}

	destPath := filepath.Join(t.TempDir(), "staging.environment.json")
	returnedDoc, err := store.ExportEnvironment(env.ID, destPath)
	if err != nil {
		t.Fatalf("ExportEnvironment failed: %v", err)
	}

	data, err := os.ReadFile(destPath)
	if err != nil {
		t.Fatalf("ReadFile exported environment failed: %v", err)
	}

	var raw map[string]any
	if err := json.Unmarshal(data, &raw); err != nil {
		t.Fatalf("json.Unmarshal raw failed: %v", err)
	}
	if _, hasCol := raw["collection"]; hasCol {
		t.Errorf("environment export should omit 'collection' field")
	}
	if _, hasEnvs := raw["environments"]; hasEnvs {
		t.Errorf("environment export should omit 'environments' field")
	}

	var parsed ExportDocument
	if err := json.Unmarshal(data, &parsed); err != nil {
		t.Fatalf("json.Unmarshal ExportDocument failed: %v", err)
	}

	if parsed.SchemaVersion != ExportSchemaVersion {
		t.Errorf("expected schemaVersion %d, got %d", ExportSchemaVersion, parsed.SchemaVersion)
	}
	if parsed.Type != ExportTypeEnvironment {
		t.Errorf("expected type %q, got %q", ExportTypeEnvironment, parsed.Type)
	}
	if parsed.ExportedAt != "2026-12-23T16:45:00Z" {
		t.Errorf("unexpected exportedAt: %q", parsed.ExportedAt)
	}
	if parsed.Environment == nil {
		t.Fatalf("expected non-nil environment in export document")
	}
	if !reflect.DeepEqual(*parsed.Environment, updated) {
		t.Errorf("environment mismatch:\ngot:  %+v\nwant: %+v", *parsed.Environment, updated)
	}
	if !reflect.DeepEqual(returnedDoc, parsed) {
		t.Errorf("returned document does not match file contents")
	}
}

func TestExportBundle_WritesCollectionAndSelectedEnvironments(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	col, err := store.CreateCollection("Users API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}
	req, err := store.CreateRequest(col.ID, RequestInput{
		Name:   "List Users",
		Method: "GET",
		URL:    "{{base_url}}/users",
	})
	if err != nil {
		t.Fatalf("CreateRequest failed: %v", err)
	}

	envLocal, err := store.CreateEnvironment("Local")
	if err != nil {
		t.Fatalf("CreateEnvironment Local failed: %v", err)
	}
	envLocal, err = store.UpdateEnvironment(envLocal.ID, EnvironmentInput{
		Name:      "Local",
		Variables: []KeyValue{{Key: "base_url", Value: "http://localhost:8080", Enabled: true}},
	})
	if err != nil {
		t.Fatalf("UpdateEnvironment Local failed: %v", err)
	}

	envStaging, err := store.CreateEnvironment("Staging")
	if err != nil {
		t.Fatalf("CreateEnvironment Staging failed: %v", err)
	}

	envProd, err := store.CreateEnvironment("Production")
	if err != nil {
		t.Fatalf("CreateEnvironment Production failed: %v", err)
	}
	envProd, err = store.UpdateEnvironment(envProd.ID, EnvironmentInput{
		Name:      "Production",
		Variables: []KeyValue{{Key: "base_url", Value: "https://api.example.com", Enabled: true}},
	})
	if err != nil {
		t.Fatalf("UpdateEnvironment Production failed: %v", err)
	}

	destDir := t.TempDir()
	destPath := filepath.Join(destDir, "users.bundle.json")

	// Include duplicate envProd.ID to verify deduplication and order preservation.
	returnedDoc, err := store.ExportBundle(col.ID, []string{envProd.ID, envLocal.ID, envProd.ID}, destPath)
	if err != nil {
		t.Fatalf("ExportBundle failed: %v", err)
	}

	data, err := os.ReadFile(destPath)
	if err != nil {
		t.Fatalf("ReadFile exported bundle failed: %v", err)
	}

	var raw map[string]any
	if err := json.Unmarshal(data, &raw); err != nil {
		t.Fatalf("json.Unmarshal raw failed: %v", err)
	}
	if _, hasSingleEnv := raw["environment"]; hasSingleEnv {
		t.Errorf("bundle export should omit singular 'environment' field")
	}

	var parsed ExportDocument
	if err := json.Unmarshal(data, &parsed); err != nil {
		t.Fatalf("json.Unmarshal ExportDocument failed: %v", err)
	}

	if parsed.SchemaVersion != ExportSchemaVersion {
		t.Errorf("expected schemaVersion %d, got %d", ExportSchemaVersion, parsed.SchemaVersion)
	}
	if parsed.Type != ExportTypeBundle {
		t.Errorf("expected type %q, got %q", ExportTypeBundle, parsed.Type)
	}
	if parsed.ExportedAt != "2026-12-23T16:45:00Z" {
		t.Errorf("unexpected exportedAt: %q", parsed.ExportedAt)
	}
	if parsed.Collection == nil || parsed.Collection.ID != col.ID || len(parsed.Collection.Requests) != 1 || parsed.Collection.Requests[0].ID != req.ID {
		t.Fatalf("unexpected bundle collection: %+v", parsed.Collection)
	}
	if len(parsed.Environments) != 2 {
		t.Fatalf("expected 2 deduplicated environments in bundle, got %d", len(parsed.Environments))
	}
	if !reflect.DeepEqual(parsed.Environments[0], envProd) {
		t.Errorf("bundle env[0] mismatch:\ngot:  %+v\nwant: %+v", parsed.Environments[0], envProd)
	}
	if !reflect.DeepEqual(parsed.Environments[1], envLocal) {
		t.Errorf("bundle env[1] mismatch:\ngot:  %+v\nwant: %+v", parsed.Environments[1], envLocal)
	}
	for _, env := range parsed.Environments {
		if env.ID == envStaging.ID {
			t.Errorf("unselected environment %q should not be in bundle", envStaging.Name)
		}
	}
	if !reflect.DeepEqual(returnedDoc, parsed) {
		t.Errorf("returned document does not match file contents")
	}

	// Verify no temporary files left behind next to the exported file.
	entries, err := os.ReadDir(destDir)
	if err != nil {
		t.Fatalf("ReadDir destDir failed: %v", err)
	}
	if len(entries) != 1 || entries[0].Name() != "users.bundle.json" {
		t.Errorf("unexpected files in export directory: %+v", entries)
	}
}

func TestExport_ValidationAndErrors(t *testing.T) {
	// Unconfigured workspace.
	unconfiguredStore, err := NewStore(filepath.Join(t.TempDir(), "config.json"))
	if err != nil {
		t.Fatalf("NewStore failed: %v", err)
	}
	if _, err := unconfiguredStore.BuildCollectionExport("valid-id"); !errors.Is(err, ErrNoWorkspace) {
		t.Errorf("expected ErrNoWorkspace, got %v", err)
	}
	if _, err := unconfiguredStore.BuildEnvironmentExport("valid-id"); !errors.Is(err, ErrNoWorkspace) {
		t.Errorf("expected ErrNoWorkspace, got %v", err)
	}

	store, _ := newTestStoreWithWorkspace(t)
	col, err := store.CreateCollection("Core")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}
	env, err := store.CreateEnvironment("Dev")
	if err != nil {
		t.Fatalf("CreateEnvironment failed: %v", err)
	}

	destFile := filepath.Join(t.TempDir(), "out.json")
	destDir := t.TempDir()

	if _, err := store.ExportCollection("../bad", destFile); !errors.Is(err, ErrInvalidCollectionID) {
		t.Errorf("expected ErrInvalidCollectionID, got %v", err)
	}
	if _, err := store.ExportCollection("missing-id", destFile); !errors.Is(err, ErrCollectionNotFound) {
		t.Errorf("expected ErrCollectionNotFound, got %v", err)
	}
	if _, err := store.ExportEnvironment("../bad", destFile); !errors.Is(err, ErrInvalidEnvironmentID) {
		t.Errorf("expected ErrInvalidEnvironmentID, got %v", err)
	}
	if _, err := store.ExportEnvironment("missing-env", destFile); !errors.Is(err, ErrEnvironmentNotFound) {
		t.Errorf("expected ErrEnvironmentNotFound, got %v", err)
	}
	if _, err := store.ExportBundle(col.ID, nil, destFile); !errors.Is(err, ErrEmptyBundleEnvironments) {
		t.Errorf("expected ErrEmptyBundleEnvironments for nil slice, got %v", err)
	}
	if _, err := store.ExportBundle(col.ID, []string{}, destFile); !errors.Is(err, ErrEmptyBundleEnvironments) {
		t.Errorf("expected ErrEmptyBundleEnvironments for empty slice, got %v", err)
	}
	if _, err := store.ExportBundle(col.ID, []string{"missing-env"}, destFile); !errors.Is(err, ErrEnvironmentNotFound) {
		t.Errorf("expected ErrEnvironmentNotFound in bundle, got %v", err)
	}
	if _, err := store.ExportBundle(col.ID, []string{env.ID, "../bad"}, destFile); !errors.Is(err, ErrInvalidEnvironmentID) {
		t.Errorf("expected ErrInvalidEnvironmentID in bundle, got %v", err)
	}
	if _, err := store.ExportCollection(col.ID, "   "); !errors.Is(err, ErrInvalidExportPath) {
		t.Errorf("expected ErrInvalidExportPath, got %v", err)
	}
	if _, err := store.ExportEnvironment(env.ID, destDir); !errors.Is(err, ErrExportPathIsDirectory) {
		t.Errorf("expected ErrExportPathIsDirectory, got %v", err)
	}
	if _, err := store.ExportBundle(col.ID, []string{env.ID}, destDir); !errors.Is(err, ErrExportPathIsDirectory) {
		t.Errorf("expected ErrExportPathIsDirectory for bundle, got %v", err)
	}
}
