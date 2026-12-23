package storage

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func writeTempPostmanFile(t *testing.T, name, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatalf("WriteFile %s failed: %v", name, err)
	}
	return path
}

func TestImportFile_PostmanV21ValidConversion(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	postmanJSON := `{
  "info": {
    "_postman_id": "abc-123",
    "name": "Petstore API",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "event": [
    {
      "listen": "prerequest",
      "script": {
        "type": "text/javascript",
        "exec": [""]
      }
    }
  ],
  "item": [
    {
      "name": "List Pets",
      "request": {
        "method": "get",
        "header": [
          { "key": "Accept", "value": "application/json" },
          { "key": "X-Debug", "value": "1", "disabled": true }
        ],
        "url": {
          "raw": "{{base_url}}/pets?limit=10&status=available#list",
          "host": ["{{base_url}}"],
          "path": ["pets"],
          "query": [
            { "key": "limit", "value": "10" },
            { "key": "status", "value": "available", "disabled": true }
          ]
        },
        "auth": {
          "type": "bearer",
          "bearer": [
            { "key": "token", "value": "{{api_token}}", "type": "string" }
          ]
        }
      }
    },
    {
      "name": "Create Pet (JSON)",
      "request": {
        "method": "POST",
        "header": [
          { "key": "X-Trace", "value": "trace-1" }
        ],
        "body": {
          "mode": "raw",
          "raw": "{\"name\":\"Milo\"}",
          "options": {
            "raw": {
              "language": "json"
            }
          }
        },
        "url": {
          "protocol": "https",
          "host": ["api", "example", "com"],
          "port": "8443",
          "path": ["v1", "pets"],
          "hash": "created"
        },
        "auth": {
          "type": "basic",
          "basic": [
            { "key": "username", "value": "admin", "type": "string" },
            { "key": "password", "value": "s3cr3t", "type": "string" }
          ]
        }
      }
    },
    {
      "name": "Update Pet (XML header fallback)",
      "request": {
        "method": "PUT",
        "header": [
          { "key": "Content-Type", "value": "application/xml" }
        ],
        "body": {
          "mode": "raw",
          "raw": "<pet><name>Milo</name></pet>"
        },
        "url": "https://api.example.com/v1/pets/1"
      }
    },
    {
      "name": "Form Submit",
      "request": {
        "method": "PATCH",
        "body": {
          "mode": "urlencoded",
          "urlencoded": [
            { "key": "name", "value": "Milo" },
            { "key": "unused", "value": "skip", "disabled": true }
          ]
        },
        "url": "https://api.example.com/v1/pets/1"
      }
    },
    {
      "name": "Upload Photo",
      "request": {
        "method": "POST",
        "body": {
          "mode": "formdata",
          "formdata": [
            { "key": "caption", "value": "Good boy", "type": "text" },
            { "key": "avatar", "src": "/tmp/milo.png", "type": "file" },
            { "key": "gallery", "src": ["/tmp/a.png", "/tmp/b.png"], "type": "file", "disabled": true }
          ]
        },
        "url": "https://api.example.com/v1/pets/1/photos"
      }
    },
    {
      "name": "Quick Ping",
      "request": "https://api.example.com/health"
    },
    {
      "name": "Disabled Body Request",
      "request": {
        "method": "DELETE",
        "body": {
          "mode": "raw",
          "raw": "ignored",
          "disabled": true
        },
        "auth": {
          "type": "noauth"
        },
        "url": "https://api.example.com/v1/pets/1"
      }
    }
  ]
}`

	filePath := writeTempPostmanFile(t, "petstore.postman_collection.json", postmanJSON)

	result, err := store.ImportFile(filePath)
	if err != nil {
		t.Fatalf("ImportFile failed: %v", err)
	}

	if result.Type != ExportTypeCollection {
		t.Errorf("expected type %q, got %q", ExportTypeCollection, result.Type)
	}
	if result.SourceFormat != ImportFormatPostmanV21 {
		t.Errorf("expected sourceFormat %q, got %q", ImportFormatPostmanV21, result.SourceFormat)
	}
	if result.Collection == nil {
		t.Fatalf("expected non-nil Collection summary")
	}
	if result.Collection.Name != "Petstore API" || result.Collection.Renamed || result.Collection.RequestCount != 7 {
		t.Errorf("unexpected collection summary: %+v", result.Collection)
	}
	if len(result.Warnings) != 0 {
		t.Errorf("expected 0 warnings for clean Postman collection (empty script stubs should be ignored), got: %v", result.Warnings)
	}

	// Verify persisted data survives reload.
	cols, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if len(cols) != 1 || len(cols[0].Requests) != 7 {
		t.Fatalf("expected 1 persisted collection with 7 requests, got %+v", cols)
	}

	reqs := cols[0].Requests

	// 1. List Pets: query stripped from raw URL, enabled/disabled params & headers, Bearer auth.
	if reqs[0].Name != "List Pets" || reqs[0].Method != "GET" || reqs[0].URL != "{{base_url}}/pets#list" {
		t.Errorf("req[0] mismatch: %+v", reqs[0])
	}
	wantParams0 := []KeyValue{
		{Key: "limit", Value: "10", Enabled: true},
		{Key: "status", Value: "available", Enabled: false},
	}
	if !reflect.DeepEqual(reqs[0].Params, wantParams0) {
		t.Errorf("req[0] params mismatch: got %+v, want %+v", reqs[0].Params, wantParams0)
	}
	wantHeaders0 := []KeyValue{
		{Key: "Accept", Value: "application/json", Enabled: true},
		{Key: "X-Debug", Value: "1", Enabled: false},
	}
	if !reflect.DeepEqual(reqs[0].Headers, wantHeaders0) {
		t.Errorf("req[0] headers mismatch: got %+v, want %+v", reqs[0].Headers, wantHeaders0)
	}
	if reqs[0].Auth != (RequestAuth{Type: "bearer", Token: "{{api_token}}"}) {
		t.Errorf("req[0] auth mismatch: %+v", reqs[0].Auth)
	}

	// 2. Create Pet: URL rebuilt from parts, raw JSON body, Basic auth.
	if reqs[1].Method != "POST" || reqs[1].URL != "https://api.example.com:8443/v1/pets#created" {
		t.Errorf("req[1] basics mismatch: %+v", reqs[1])
	}
	if reqs[1].Body.Mode != "raw" || reqs[1].Body.RawType != "json" || reqs[1].Body.Raw != `{"name":"Milo"}` {
		t.Errorf("req[1] body mismatch: %+v", reqs[1].Body)
	}
	if reqs[1].Auth != (RequestAuth{Type: "basic", Username: "admin", Password: "s3cr3t"}) {
		t.Errorf("req[1] auth mismatch: %+v", reqs[1].Auth)
	}

	// 3. Update Pet: XML rawType inferred from Content-Type header.
	if reqs[2].Method != "PUT" || reqs[2].Body.Mode != "raw" || reqs[2].Body.RawType != "xml" {
		t.Errorf("req[2] body mismatch: %+v", reqs[2])
	}

	// 4. Form Submit: x-www-form-urlencoded.
	if reqs[3].Method != "PATCH" || reqs[3].Body.Mode != "x-www-form-urlencoded" {
		t.Errorf("req[3] mismatch: %+v", reqs[3])
	}
	wantForm3 := []KeyValue{
		{Key: "name", Value: "Milo", Enabled: true},
		{Key: "unused", Value: "skip", Enabled: false},
	}
	if !reflect.DeepEqual(reqs[3].Body.FormFields, wantForm3) {
		t.Errorf("req[3] formFields mismatch: got %+v, want %+v", reqs[3].Body.FormFields, wantForm3)
	}

	// 5. Upload Photo: multipart/form-data with text, single file, and multi-file array.
	if reqs[4].Body.Mode != "multipart/form-data" {
		t.Errorf("req[4] expected multipart mode, got %q", reqs[4].Body.Mode)
	}
	wantMulti4 := []MultipartField{
		{Key: "caption", Type: "text", Value: "Good boy", Enabled: true},
		{Key: "avatar", Type: "file", Value: "/tmp/milo.png", Enabled: true},
		{Key: "gallery", Type: "file", Value: "/tmp/a.png", Enabled: false},
		{Key: "gallery", Type: "file", Value: "/tmp/b.png", Enabled: false},
	}
	if !reflect.DeepEqual(reqs[4].Body.MultipartFields, wantMulti4) {
		t.Errorf("req[4] multipart mismatch: got %+v, want %+v", reqs[4].Body.MultipartFields, wantMulti4)
	}

	// 6. Quick Ping: string request -> GET.
	if reqs[5].Method != "GET" || reqs[5].URL != "https://api.example.com/health" {
		t.Errorf("req[5] mismatch: %+v", reqs[5])
	}

	// 7. Disabled Body Request: disabled body becomes mode=none, noauth becomes type=none.
	if reqs[6].Method != "DELETE" || reqs[6].Body.Mode != "none" || reqs[6].Auth.Type != "none" {
		t.Errorf("req[6] mismatch: %+v", reqs[6])
	}
}

func TestImportFile_PostmanV21NestedFoldersFlattening(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	postmanJSON := `{
  "info": {
    "name": "Nested Service",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "item": [
    {
      "name": "Health Check",
      "request": { "method": "GET", "url": "https://api.example.com/health" }
    },
    {
      "name": "Users",
      "item": [
        {
          "name": "List Users",
          "request": { "method": "GET", "url": "https://api.example.com/users" }
        },
        {
          "name": "Admin",
          "item": [
            {
              "name": "Promote User",
              "request": { "method": "POST", "url": "https://api.example.com/admin/promote" }
            },
            {
              "name": "",
              "request": { "method": "DELETE", "url": "https://api.example.com/admin/temp" }
            }
          ]
        }
      ]
    },
    {
      "name": "Empty Folder",
      "item": []
    }
  ]
}`

	filePath := writeTempPostmanFile(t, "nested.json", postmanJSON)
	result, err := store.ImportFile(filePath)
	if err != nil {
		t.Fatalf("ImportFile failed: %v", err)
	}

	if result.Collection == nil || result.Collection.RequestCount != 4 {
		t.Fatalf("expected 4 flattened requests, got %+v", result.Collection)
	}

	cols, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	gotNames := make([]string, len(cols[0].Requests))
	for i, r := range cols[0].Requests {
		gotNames[i] = r.Name
	}

	wantNames := []string{
		"Health Check",
		"Users / List Users",
		"Users / Admin / Promote User",
		"Users / Admin / Untitled Request",
	}
	if !reflect.DeepEqual(gotNames, wantNames) {
		t.Errorf("flattened request names mismatch:\n got: %v\nwant: %v", gotNames, wantNames)
	}
}

func TestImportFile_PostmanV21SkipsUnsupportedFeaturesWithWarnings(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	postmanJSON := `{
  "info": {
    "name": "Full Featured Postman",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "auth": {
    "type": "awsv4"
  },
  "event": [
    {
      "listen": "prerequest",
      "script": { "exec": ["console.log('collection pre');"] }
    },
    {
      "listen": "test",
      "script": { "exec": ["pm.test('ok', () => {});"] }
    }
  ],
  "item": [
    {
      "name": "Auth Folder",
      "auth": {
        "type": "apikey",
        "apikey": [{ "key": "key", "value": "X-API-Key" }]
      },
      "event": [
        {
          "listen": "prerequest",
          "script": { "exec": ["console.log('folder pre');"] }
        }
      ],
      "item": [
        {
          "name": "OAuth Endpoint",
          "event": [
            {
              "listen": "test",
              "script": { "exec": ["pm.response.to.have.status(200);"] }
            }
          ],
          "request": {
            "method": "GET",
            "auth": { "type": "oauth2" },
            "url": {
              "raw": "https://api.example.com/users/:id",
              "variable": [{ "key": "id", "value": "42" }]
            }
          },
          "response": [
            { "name": "200 OK", "code": 200 },
            { "name": "404 Not Found", "code": 404 }
          ]
        }
      ]
    },
    {
      "name": "GraphQL Query",
      "request": {
        "method": "POST",
        "body": {
          "mode": "graphql",
          "graphql": { "query": "{ users { id } }" }
        },
        "url": "https://api.example.com/graphql"
      }
    },
    {
      "name": "Binary Upload",
      "request": {
        "method": "POST",
        "body": {
          "mode": "file",
          "file": { "src": "/tmp/blob.bin" }
        },
        "url": "https://api.example.com/binary"
      }
    },
    {
      "name": "WebDAV Check",
      "request": {
        "method": "PROPFIND",
        "url": "https://api.example.com/dav"
      }
    }
  ]
}`

	filePath := writeTempPostmanFile(t, "unsupported-features.json", postmanJSON)
	result, err := store.ImportFile(filePath)
	if err != nil {
		t.Fatalf("ImportFile should succeed when skipping unsupported Postman features, got error: %v", err)
	}

	if result.Collection == nil || result.Collection.RequestCount != 4 {
		t.Fatalf("expected 4 imported requests, got %+v", result.Collection)
	}

	// Verify converted fallback values on disk.
	cols, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	reqs := cols[0].Requests
	if reqs[0].Name != "Auth Folder / OAuth Endpoint" || reqs[0].Auth.Type != "none" || reqs[0].URL != "https://api.example.com/users/:id" {
		t.Errorf("unexpected OAuth Endpoint conversion: %+v", reqs[0])
	}
	if reqs[1].Body.Mode != "none" {
		t.Errorf("expected GraphQL body to be skipped (mode=none), got %+v", reqs[1].Body)
	}
	if reqs[2].Body.Mode != "none" {
		t.Errorf("expected binary file body to be skipped (mode=none), got %+v", reqs[2].Body)
	}
	if reqs[3].Method != "GET" {
		t.Errorf("expected unsupported PROPFIND method to default to GET, got %q", reqs[3].Method)
	}

	// Verify every unsupported feature category is reported in warnings.
	joined := strings.Join(result.Warnings, "\n")
	expectedSubstrings := []string{
		"Collection-level auth (awsv4)",
		"Collection-level scripts (prerequest, test)",
		"Folder-level auth",
		"Auth Folder (apikey)",
		"Folder-level scripts",
		"Pre-request/test scripts",
		"Auth Folder / OAuth Endpoint",
		"Unsupported auth",
		"oauth2",
		"GraphQL body",
		"GraphQL Query",
		"Binary file body",
		"Binary Upload",
		"Saved examples (2)",
		"URL path variables",
		"PROPFIND",
	}
	for _, substr := range expectedSubstrings {
		if !strings.Contains(joined, substr) {
			t.Errorf("expected warnings to contain %q; got:\n%s", substr, joined)
		}
	}
}

func TestImportFile_PostmanV21AuthInheritanceAndCollectionVariables(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	postmanJSON := `{
  "info": {
    "name": "My First Collection",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "auth": {
    "type": "basic",
    "basic": [
      { "key": "username", "value": "root-user", "type": "string" },
      { "key": "password", "value": "root-pass", "type": "string" }
    ]
  },
  "variable": [
    { "key": "baseUrl", "value": "http://localhost:3000", "type": "string" },
    { "key": "timeout", "value": 5000, "type": "number" },
    { "key": "unused", "value": "off", "disabled": true }
  ],
  "item": [
    {
      "name": "Inherit Collection Auth",
      "request": {
        "method": "GET",
        "url": "{{baseUrl}}/user"
      }
    },
    {
      "name": "String Request Inherits Collection Auth",
      "request": "{{baseUrl}}/ping"
    },
    {
      "name": "Explicit NoAuth",
      "request": {
        "method": "GET",
        "auth": { "type": "noauth" },
        "url": "{{baseUrl}}/public"
      }
    },
    {
      "name": "Bearer Folder",
      "auth": {
        "type": "bearer",
        "bearer": [{ "key": "token", "value": "folder-token" }]
      },
      "item": [
        {
          "name": "Inherit Folder Bearer",
          "request": {
            "method": "GET",
            "url": "{{baseUrl}}/folder/a"
          }
        },
        {
          "name": "Override With Request Basic",
          "request": {
            "method": "POST",
            "auth": {
              "type": "basic",
              "basic": [
                { "key": "username", "value": "req-user" },
                { "key": "password", "value": "req-pass" }
              ]
            },
            "url": "{{baseUrl}}/folder/b"
          }
        }
      ]
    },
    {
      "name": "Unsupported Auth Folder",
      "auth": { "type": "apikey" },
      "item": [
        {
          "name": "Should Not Leak Collection Auth",
          "request": {
            "method": "GET",
            "url": "{{baseUrl}}/apikey-only"
          }
        }
      ]
    }
  ]
}`

	filePath := writeTempPostmanFile(t, "inherited-and-vars.json", postmanJSON)
	res1, err := store.ImportFile(filePath)
	if err != nil {
		t.Fatalf("ImportFile failed: %v", err)
	}

	if res1.Type != ExportTypeBundle || res1.SourceFormat != ImportFormatPostmanV21 {
		t.Fatalf("expected bundle/postman-v2.1 result, got type=%q source=%q", res1.Type, res1.SourceFormat)
	}
	if res1.Collection == nil || res1.Collection.Name != "My First Collection" || res1.Collection.RequestCount != 6 {
		t.Fatalf("unexpected collection summary: %+v", res1.Collection)
	}
	if len(res1.Environments) != 1 || res1.Environments[0].Name != "My First Collection" || res1.Environments[0].VariableCount != 3 || res1.Environments[0].Renamed {
		t.Fatalf("unexpected environment summary: %+v", res1.Environments)
	}
	if len(res1.Warnings) != 1 || !strings.Contains(res1.Warnings[0], "Unsupported Auth Folder (apikey)") {
		t.Fatalf("expected only unsupported folder auth warning, got %v", res1.Warnings)
	}

	cols, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	reqs := cols[0].Requests

	wantAuth := []RequestAuth{
		{Type: "basic", Username: "root-user", Password: "root-pass"},
		{Type: "basic", Username: "root-user", Password: "root-pass"},
		{Type: "none"},
		{Type: "bearer", Token: "folder-token"},
		{Type: "basic", Username: "req-user", Password: "req-pass"},
		{Type: "none"},
	}
	for i, want := range wantAuth {
		if reqs[i].Auth != want {
			t.Errorf("request[%d] (%s) auth mismatch:\n got: %+v\nwant: %+v", i, reqs[i].Name, reqs[i].Auth, want)
		}
	}

	envs, err := store.ListEnvironments()
	if err != nil {
		t.Fatalf("ListEnvironments failed: %v", err)
	}
	if len(envs) != 1 {
		t.Fatalf("expected 1 persisted environment, got %d", len(envs))
	}
	wantVars := []KeyValue{
		{Key: "baseUrl", Value: "http://localhost:3000", Enabled: true},
		{Key: "timeout", Value: "5000", Enabled: true},
		{Key: "unused", Value: "off", Enabled: false},
	}
	if !reflect.DeepEqual(envs[0].Variables, wantVars) {
		t.Errorf("imported environment variables mismatch:\n got: %+v\nwant: %+v", envs[0].Variables, wantVars)
	}

	// Re-importing avoids colliding on both the collection and the created environment.
	res2, err := store.ImportFile(filePath)
	if err != nil {
		t.Fatalf("second ImportFile failed: %v", err)
	}
	if res2.Collection == nil || !res2.Collection.Renamed || res2.Collection.Name != "My First Collection (imported)" {
		t.Errorf("expected renamed collection on re-import, got %+v", res2.Collection)
	}
	if len(res2.Environments) != 1 || !res2.Environments[0].Renamed || res2.Environments[0].Name != "My First Collection (imported)" {
		t.Errorf("expected renamed environment on re-import, got %+v", res2.Environments)
	}
}

func TestImportFile_PostmanV21CollisionHandlingOnReimport(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	postmanJSON := `{
  "info": {
    "name": "Orders API",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "item": [
    {
      "name": "Get Orders",
      "request": { "method": "GET", "url": "https://api.example.com/orders" }
    }
  ]
}`
	filePath := writeTempPostmanFile(t, "orders.postman_collection.json", postmanJSON)

	res1, err := store.ImportFile(filePath)
	if err != nil {
		t.Fatalf("first import failed: %v", err)
	}
	if res1.Collection == nil || res1.Collection.Name != "Orders API" || res1.Collection.Renamed {
		t.Fatalf("unexpected first import summary: %+v", res1.Collection)
	}

	// Modify first imported collection request to verify re-import does not overwrite it.
	colsBefore, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	firstReqID := colsBefore[0].Requests[0].ID
	if _, err := store.UpdateRequest(res1.Collection.ID, firstReqID, RequestInput{
		Name:   "Get Orders (customized)",
		Method: "GET",
		URL:    "https://custom.example.com/orders",
	}); err != nil {
		t.Fatalf("UpdateRequest failed: %v", err)
	}

	// Second import collides -> "Orders API (imported)".
	res2, err := store.ImportFile(filePath)
	if err != nil {
		t.Fatalf("second import failed: %v", err)
	}
	if res2.Collection == nil || !res2.Collection.Renamed || res2.Collection.Name != "Orders API (imported)" || res2.Collection.OriginalName != "Orders API" {
		t.Fatalf("unexpected second import summary: %+v", res2.Collection)
	}
	if res2.Collection.ID == res1.Collection.ID {
		t.Fatalf("re-imported collection must receive a distinct ID")
	}

	// Third import collides -> "Orders API (imported 2)".
	res3, err := store.ImportFile(filePath)
	if err != nil {
		t.Fatalf("third import failed: %v", err)
	}
	if res3.Collection == nil || !res3.Collection.Renamed || res3.Collection.Name != "Orders API (imported 2)" {
		t.Fatalf("unexpected third import summary: %+v", res3.Collection)
	}

	// Verify first collection remained completely untouched.
	gotFirstReq, err := store.GetRequest(res1.Collection.ID, firstReqID)
	if err != nil {
		t.Fatalf("first collection request should still exist: %v", err)
	}
	if gotFirstReq.Name != "Get Orders (customized)" || gotFirstReq.URL != "https://custom.example.com/orders" {
		t.Errorf("first collection request was unexpectedly modified: %+v", gotFirstReq)
	}

	colsAfter, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if len(colsAfter) != 3 {
		t.Errorf("expected 3 total collections, got %d", len(colsAfter))
	}
}

func TestImportFile_PostmanValidationErrorsAndUnsupportedVersions(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	cases := []struct {
		name       string
		content    string
		wantErr    error
		wantSubstr string
	}{
		{
			name:    "invalid json",
			content: `{"info": {broken`,
			wantErr: ErrInvalidImportFormat,
		},
		{
			name:       "postman v2.0.0 schema unsupported",
			content:    `{"info":{"name":"Old API","schema":"https://schema.getpostman.com/json/collection/v2.0.0/collection.json"},"item":[]}`,
			wantErr:    ErrUnsupportedImportVersion,
			wantSubstr: "v2.1",
		},
		{
			name:       "postman v1 format unsupported",
			content:    `{"id":"123","name":"Legacy API","order":["req-1"],"requests":[{"id":"req-1","name":"Ping","url":"https://example.com","method":"GET"}]}`,
			wantErr:    ErrUnsupportedImportVersion,
			wantSubstr: "v1",
		},
		{
			name:       "missing info schema",
			content:    `{"info":{"name":"No Schema"},"item":[]}`,
			wantErr:    ErrUnsupportedImportVersion,
			wantSubstr: "v2.1",
		},
		{
			name:       "unknown schema url",
			content:    `{"info":{"name":"Other","schema":"https://example.com/custom/v2.1.0/schema.json"},"item":[]}`,
			wantErr:    ErrUnsupportedImportVersion,
			wantSubstr: "v2.1",
		},
		{
			name:       "blank postman collection name",
			content:    `{"info":{"name":"   ","schema":"https://schema.getpostman.com/json/collection/v2.1.0/collection.json"},"item":[]}`,
			wantErr:    ErrInvalidImportFormat,
			wantSubstr: "name",
		},
		{
			name:       "null info object",
			content:    `{"info":null,"item":[]}`,
			wantErr:    ErrInvalidImportFormat,
			wantSubstr: "info",
		},
		{
			name:       "item is not an array",
			content:    `{"info":{"name":"Bad Items","schema":"https://schema.getpostman.com/json/collection/v2.1.0/collection.json"},"item":{"name":"not-array"}}`,
			wantErr:    ErrInvalidImportFormat,
			wantSubstr: "item",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			path := writeTempPostmanFile(t, "case.json", tc.content)
			_, err := store.ImportFile(path)
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("expected error %v, got %v", tc.wantErr, err)
			}
			if tc.wantSubstr != "" && !strings.Contains(err.Error(), tc.wantSubstr) {
				t.Errorf("expected error message to contain %q, got %q", tc.wantSubstr, err.Error())
			}
		})
	}

	cols, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if len(cols) != 0 {
		t.Errorf("expected 0 collections after failed imports, got %d", len(cols))
	}
}
