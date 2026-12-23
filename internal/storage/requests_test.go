package storage

import (
	"errors"
	"reflect"
	"testing"
	"time"
)

func TestStore_SavedRequestsFullFieldFidelityAcrossReloads(t *testing.T) {
	store, configPath := newTestStore(t)
	wsDir := t.TempDir()

	t1 := time.Date(2026, 6, 1, 9, 0, 0, 0, time.UTC)
	store.now = func() time.Time { return t1 }

	if _, err := store.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}
	col, err := store.CreateCollection("API Suite")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	cases := []struct {
		name  string
		input RequestInput
	}{
		{
			name: "raw json with basic auth and mixed enabled/disabled params & headers",
			input: RequestInput{
				Name:   "Create User",
				Method: "POST",
				URL:    "https://api.example.com/v1/users",
				Params: []KeyValue{
					{Key: "dryRun", Value: "true", Enabled: true},
					{Key: "debug", Value: "1", Enabled: false},
				},
				Headers: []KeyValue{
					{Key: "X-Trace-Id", Value: "abc-123", Enabled: true},
					{Key: "X-Optional", Value: "off", Enabled: false},
				},
				Body: RequestBody{
					Mode:            "raw",
					RawType:         "json",
					Raw:             "{\n  \"name\": \"Alice\",\n  \"role\": \"admin\"\n}",
					FormFields:      []KeyValue{},
					MultipartFields: []MultipartField{},
				},
				Auth: RequestAuth{
					Type:     "basic",
					Username: "alice",
					Password: "s3cr3t-password",
					Token:    "",
				},
			},
		},
		{
			name: "urlencoded form with bearer auth",
			input: RequestInput{
				Name:    "Exchange Token",
				Method:  "PUT",
				URL:     "https://auth.example.com/oauth/token",
				Params:  []KeyValue{},
				Headers: []KeyValue{{Key: "Accept", Value: "application/json", Enabled: true}},
				Body: RequestBody{
					Mode:    "x-www-form-urlencoded",
					RawType: "text",
					Raw:     "",
					FormFields: []KeyValue{
						{Key: "grant_type", Value: "refresh_token", Enabled: true},
						{Key: "scope", Value: "read write", Enabled: false},
					},
					MultipartFields: []MultipartField{},
				},
				Auth: RequestAuth{
					Type:  "bearer",
					Token: "tok_live_987654321",
				},
			},
		},
		{
			name: "multipart form-data with text and file paths and no auth",
			input: RequestInput{
				Name:    "Upload Avatar",
				Method:  "PATCH",
				URL:     "https://files.example.com/v2/avatars",
				Params:  []KeyValue{{Key: "resize", Value: "256", Enabled: true}},
				Headers: []KeyValue{},
				Body: RequestBody{
					Mode:       "multipart/form-data",
					RawType:    "xml",
					Raw:        "",
					FormFields: []KeyValue{},
					MultipartFields: []MultipartField{
						{Key: "caption", Type: "text", Value: "Profile pic", Enabled: true},
						{Key: "avatar", Type: "file", Value: `C:\tmp\avatar.png`, Enabled: true},
						{Key: "backup", Type: "file", Value: `C:\tmp\old.png`, Enabled: false},
					},
				},
				Auth: RequestAuth{
					Type: "none",
				},
			},
		},
	}

	createdIDs := make([]string, 0, len(cases))
	for _, tc := range cases {
		created, err := store.CreateRequest(col.ID, tc.input)
		if err != nil {
			t.Fatalf("CreateRequest(%s) failed: %v", tc.name, err)
		}
		if created.ID == "" {
			t.Fatalf("CreateRequest(%s): expected non-empty ID", tc.name)
		}
		createdIDs = append(createdIDs, created.ID)
	}

	// Simulate app restart with a fresh Store instance.
	reloaded, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore reload failed: %v", err)
	}

	for i, tc := range cases {
		got, err := reloaded.GetRequest(col.ID, createdIDs[i])
		if err != nil {
			t.Fatalf("reloaded GetRequest(%s) failed: %v", tc.name, err)
		}
		want := SavedRequest{
			ID:        createdIDs[i],
			Name:      tc.input.Name,
			Method:    tc.input.Method,
			URL:       tc.input.URL,
			Params:    tc.input.Params,
			Headers:   tc.input.Headers,
			Body:      tc.input.Body,
			Auth:      tc.input.Auth,
			CreatedAt: t1.Format(time.RFC3339),
			UpdatedAt: t1.Format(time.RFC3339),
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("case %q mismatch after reload:\ngot:  %+v\nwant: %+v", tc.name, got, want)
		}
	}
}

func TestStore_SavedRequestsCRUD(t *testing.T) {
	store, configPath := newTestStore(t)
	wsDir := t.TempDir()

	t1 := time.Date(2026, 6, 1, 10, 0, 0, 0, time.UTC)
	t2 := time.Date(2026, 6, 1, 10, 5, 0, 0, time.UTC)
	t3 := time.Date(2026, 6, 1, 10, 10, 0, 0, time.UTC)
	t4 := time.Date(2026, 6, 1, 10, 15, 0, 0, time.UTC)
	now := t1
	store.now = func() time.Time { return now }

	if _, err := store.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}
	col, err := store.CreateCollection("Orders")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	// Create with minimal defaults.
	req1, err := store.CreateRequest(col.ID, RequestInput{
		Name: "  List Orders  ",
		URL:  "https://api.example.com/orders",
	})
	if err != nil {
		t.Fatalf("CreateRequest failed: %v", err)
	}
	if req1.Name != "List Orders" || req1.Method != "GET" || req1.Body.Mode != "none" || req1.Auth.Type != "none" {
		t.Fatalf("unexpected defaults on created request: %+v", req1)
	}

	// Update request fields and verify ID/CreatedAt preserved and UpdatedAt bumped.
	now = t2
	updated, err := store.UpdateRequest(col.ID, req1.ID, RequestInput{
		Name:   "Create Order",
		Method: "post",
		URL:    "https://api.example.com/orders",
		Headers: []KeyValue{
			{Key: "Content-Type", Value: "application/json", Enabled: true},
		},
		Body: RequestBody{
			Mode:    "raw",
			RawType: "json",
			Raw:     `{"total":42}`,
		},
		Auth: RequestAuth{
			Type:  "bearer",
			Token: "secret-token",
		},
	})
	if err != nil {
		t.Fatalf("UpdateRequest failed: %v", err)
	}
	if updated.ID != req1.ID || updated.CreatedAt != t1.Format(time.RFC3339) || updated.UpdatedAt != t2.Format(time.RFC3339) {
		t.Errorf("unexpected metadata after update: %+v", updated)
	}
	if updated.Method != "POST" || updated.Body.Raw != `{"total":42}` || updated.Auth.Token != "secret-token" {
		t.Errorf("unexpected updated payload: %+v", updated)
	}

	// Rename only updates name & UpdatedAt, preserving everything else.
	now = t3
	renamed, err := store.RenameRequest(col.ID, req1.ID, "  Submit Order  ")
	if err != nil {
		t.Fatalf("RenameRequest failed: %v", err)
	}
	if renamed.Name != "Submit Order" || renamed.UpdatedAt != t3.Format(time.RFC3339) {
		t.Errorf("unexpected renamed request: %+v", renamed)
	}
	if renamed.Method != "POST" || renamed.Body.Raw != `{"total":42}` || renamed.Auth.Token != "secret-token" {
		t.Errorf("RenameRequest did not preserve fields: %+v", renamed)
	}

	// Duplicate with empty newName defaults to "<name> (copy)" and deep-copies fields.
	now = t4
	dup, err := store.DuplicateRequest(col.ID, req1.ID, "")
	if err != nil {
		t.Fatalf("DuplicateRequest failed: %v", err)
	}
	if dup.ID == "" || dup.ID == req1.ID {
		t.Fatalf("expected distinct ID on duplicate, got %q", dup.ID)
	}
	if dup.Name != "Submit Order (copy)" {
		t.Errorf("expected default duplicate name %q, got %q", "Submit Order (copy)", dup.Name)
	}
	if dup.Method != renamed.Method || dup.URL != renamed.URL || dup.Body.Raw != renamed.Body.Raw || dup.Auth.Token != renamed.Auth.Token {
		t.Errorf("duplicate did not copy fields: %+v", dup)
	}
	if dup.CreatedAt != t4.Format(time.RFC3339) || dup.UpdatedAt != t4.Format(time.RFC3339) {
		t.Errorf("expected fresh timestamps on duplicate, got %+v", dup)
	}

	// Delete the original request and verify only the duplicate remains after reload.
	if err := store.DeleteRequest(col.ID, req1.ID); err != nil {
		t.Fatalf("DeleteRequest failed: %v", err)
	}

	reloaded, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore reload failed: %v", err)
	}
	cols, err := reloaded.ListCollections()
	if err != nil {
		t.Fatalf("reloaded ListCollections failed: %v", err)
	}
	if len(cols) != 1 || len(cols[0].Requests) != 1 {
		t.Fatalf("expected 1 collection with 1 remaining request, got %+v", cols)
	}
	if cols[0].Requests[0].ID != dup.ID || cols[0].Requests[0].Name != "Submit Order (copy)" {
		t.Errorf("unexpected remaining request: %+v", cols[0].Requests[0])
	}
}

func TestStore_SavedRequestsValidationErrors(t *testing.T) {
	store, _ := newTestStore(t)
	wsDir := t.TempDir()

	if _, err := store.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}
	col, err := store.CreateCollection("Core")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	if _, err := store.CreateRequest(col.ID, RequestInput{Name: "   "}); !errors.Is(err, ErrInvalidRequestName) {
		t.Errorf("expected ErrInvalidRequestName, got %v", err)
	}
	if _, err := store.CreateRequest("../escape", RequestInput{Name: "Ok"}); !errors.Is(err, ErrInvalidCollectionID) {
		t.Errorf("expected ErrInvalidCollectionID, got %v", err)
	}
	if _, err := store.CreateRequest("missing-col", RequestInput{Name: "Ok"}); !errors.Is(err, ErrCollectionNotFound) {
		t.Errorf("expected ErrCollectionNotFound, got %v", err)
	}

	if _, err := store.GetRequest(col.ID, "../bad"); !errors.Is(err, ErrInvalidRequestID) {
		t.Errorf("expected ErrInvalidRequestID on GetRequest, got %v", err)
	}
	if _, err := store.GetRequest(col.ID, "missing-req"); !errors.Is(err, ErrRequestNotFound) {
		t.Errorf("expected ErrRequestNotFound on GetRequest, got %v", err)
	}
	if _, err := store.UpdateRequest(col.ID, "missing-req", RequestInput{Name: "Valid"}); !errors.Is(err, ErrRequestNotFound) {
		t.Errorf("expected ErrRequestNotFound on UpdateRequest, got %v", err)
	}
	if _, err := store.RenameRequest(col.ID, "missing-req", "   "); !errors.Is(err, ErrInvalidRequestName) {
		t.Errorf("expected ErrInvalidRequestName on blank rename, got %v", err)
	}
	if _, err := store.RenameRequest(col.ID, "missing-req", "Renamed"); !errors.Is(err, ErrRequestNotFound) {
		t.Errorf("expected ErrRequestNotFound on RenameRequest, got %v", err)
	}
	if _, err := store.DuplicateRequest(col.ID, "missing-req", ""); !errors.Is(err, ErrRequestNotFound) {
		t.Errorf("expected ErrRequestNotFound on DuplicateRequest, got %v", err)
	}
	if err := store.DeleteRequest(col.ID, "missing-req"); !errors.Is(err, ErrRequestNotFound) {
		t.Errorf("expected ErrRequestNotFound on DeleteRequest, got %v", err)
	}
}
