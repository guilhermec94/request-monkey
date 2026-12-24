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

func TestImportFile_PostmanV21NestedFolderTree(t *testing.T) {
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

	if result.Collection == nil || result.Collection.RequestCount != 4 || result.Collection.FolderCount != 3 {
		t.Fatalf("expected 3 folders and 4 requests, got %+v", result.Collection)
	}

	cols, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	col := cols[0]

	// Root request preserved at collection root with unprefixed name.
	if len(col.Requests) != 1 || col.Requests[0].Name != "Health Check" {
		t.Fatalf("expected 1 root request 'Health Check', got %+v", col.Requests)
	}

	// Top-level folders: "Users" and "Empty Folder".
	if len(col.Folders) != 2 {
		t.Fatalf("expected 2 top-level folders, got %+v", col.Folders)
	}
	usersFolder := col.Folders[0]
	emptyFolder := col.Folders[1]
	if usersFolder.Name != "Users" || usersFolder.ID == "" {
		t.Fatalf("unexpected Users folder: %+v", usersFolder)
	}
	if emptyFolder.Name != "Empty Folder" || emptyFolder.ID == "" || len(emptyFolder.Folders) != 0 || len(emptyFolder.Requests) != 0 {
		t.Fatalf("expected empty folder preserved, got %+v", emptyFolder)
	}

	if len(usersFolder.Requests) != 1 || usersFolder.Requests[0].Name != "List Users" {
		t.Fatalf("expected 'List Users' inside Users folder, got %+v", usersFolder.Requests)
	}
	if len(usersFolder.Folders) != 1 || usersFolder.Folders[0].Name != "Admin" {
		t.Fatalf("expected 'Admin' subfolder inside Users, got %+v", usersFolder.Folders)
	}
	adminReqs := usersFolder.Folders[0].Requests
	if len(adminReqs) != 2 || adminReqs[0].Name != "Promote User" || adminReqs[1].Name != "Untitled Request" {
		t.Fatalf("expected unprefixed requests inside Admin subfolder, got %+v", adminReqs)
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
	if len(cols[0].Folders) != 1 || cols[0].Folders[0].Name != "Auth Folder" || len(cols[0].Folders[0].Requests) != 1 {
		t.Fatalf("expected Auth Folder with 1 request, got %+v", cols[0].Folders)
	}
	oauthReq := cols[0].Folders[0].Requests[0]
	if oauthReq.Name != "OAuth Endpoint" || oauthReq.Auth.Type != "none" || oauthReq.URL != "https://api.example.com/users/:id" {
		t.Errorf("unexpected OAuth Endpoint conversion: %+v", oauthReq)
	}
	rootReqs := cols[0].Requests
	if len(rootReqs) != 3 {
		t.Fatalf("expected 3 root requests, got %d", len(rootReqs))
	}
	if rootReqs[0].Body.Mode != "none" {
		t.Errorf("expected GraphQL body to be skipped (mode=none), got %+v", rootReqs[0].Body)
	}
	if rootReqs[1].Body.Mode != "none" {
		t.Errorf("expected binary file body to be skipped (mode=none), got %+v", rootReqs[1].Body)
	}
	if rootReqs[2].Method != "GET" {
		t.Errorf("expected unsupported PROPFIND method to default to GET, got %q", rootReqs[2].Method)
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
      "name": "Transparent Folder",
      "item": [
        {
          "name": "Nested Inherits Collection Auth",
          "request": {
            "method": "GET",
            "url": "{{baseUrl}}/nested/inherit"
          }
        }
      ]
    },
    {
      "name": "NoAuth Folder",
      "auth": { "type": "noauth" },
      "item": [
        {
          "name": "Folder Explicit NoAuth",
          "request": {
            "method": "GET",
            "url": "{{baseUrl}}/public/folder"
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
	if res1.Collection == nil || res1.Collection.Name != "My First Collection" || res1.Collection.RequestCount != 8 {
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
	col := cols[0]
	wantCollectionAuth := RequestAuth{Type: AuthTypeBasic, Username: "root-user", Password: "root-pass"}
	if col.Auth != wantCollectionAuth {
		t.Fatalf("collection auth mismatch:\n got: %+v\nwant: %+v", col.Auth, wantCollectionAuth)
	}
	if len(col.Requests) != 3 || len(col.Folders) != 4 {
		t.Fatalf("expected 3 root requests and 4 folders, got %d root requests, %d folders", len(col.Requests), len(col.Folders))
	}

	wantRootAuth := []RequestAuth{
		{Type: AuthTypeInherit},
		{Type: AuthTypeInherit},
		{Type: AuthTypeNone},
	}
	for i, want := range wantRootAuth {
		if col.Requests[i].Auth != want {
			t.Errorf("root request[%d] (%s) auth mismatch:\n got: %+v\nwant: %+v", i, col.Requests[i].Name, col.Requests[i].Auth, want)
		}
	}

	bearerFolder := col.Folders[0]
	if bearerFolder.Name != "Bearer Folder" || len(bearerFolder.Requests) != 2 {
		t.Fatalf("expected Bearer Folder with 2 requests, got %+v", bearerFolder)
	}
	if bearerFolder.Requests[0].Auth != (RequestAuth{Type: AuthTypeBearer, Token: "folder-token"}) {
		t.Errorf("folder request[0] auth mismatch: got %+v", bearerFolder.Requests[0].Auth)
	}
	if bearerFolder.Requests[1].Auth != (RequestAuth{Type: AuthTypeBasic, Username: "req-user", Password: "req-pass"}) {
		t.Errorf("folder request[1] auth mismatch: got %+v", bearerFolder.Requests[1].Auth)
	}

	transparentFolder := col.Folders[1]
	if transparentFolder.Name != "Transparent Folder" || len(transparentFolder.Requests) != 1 {
		t.Fatalf("expected Transparent Folder with 1 request, got %+v", transparentFolder)
	}
	if transparentFolder.Requests[0].Auth != (RequestAuth{Type: AuthTypeInherit}) {
		t.Errorf("expected request in folder without auth override to inherit from collection, got %+v", transparentFolder.Requests[0].Auth)
	}

	noAuthFolder := col.Folders[2]
	if noAuthFolder.Name != "NoAuth Folder" || len(noAuthFolder.Requests) != 1 {
		t.Fatalf("expected NoAuth Folder with 1 request, got %+v", noAuthFolder)
	}
	if noAuthFolder.Requests[0].Auth != (RequestAuth{Type: AuthTypeNone}) {
		t.Errorf("expected request in noauth folder to be none (not inherit), got %+v", noAuthFolder.Requests[0].Auth)
	}

	unsupportedFolder := col.Folders[3]
	if unsupportedFolder.Name != "Unsupported Auth Folder" || len(unsupportedFolder.Requests) != 1 {
		t.Fatalf("expected Unsupported Auth Folder with 1 request, got %+v", unsupportedFolder)
	}
	if unsupportedFolder.Requests[0].Auth != (RequestAuth{Type: AuthTypeNone}) {
		t.Errorf("expected unsupported folder request auth to be none, got %+v", unsupportedFolder.Requests[0].Auth)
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

func TestImportFile_PostmanEnvironmentValidConversion(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	postmanEnvJSON := `{
  "id": "env-postman-1",
  "name": "Production",
  "values": [
    { "key": "base_url", "value": "https://api.example.com", "type": "default", "enabled": true },
    { "key": "debug", "value": "false", "type": "default", "enabled": false },
    { "key": "implicit_enabled", "value": "yes", "type": "default" },
    { "key": "null_enabled", "value": "also-yes", "enabled": null },
    { "key": "api_secret", "value": "s3cr3t-token", "type": "secret", "enabled": true },
    { "key": "db_password", "value": "p@ss", "type": "SECRET", "enabled": false },
    { "key": "timeout_ms", "value": 5000, "type": "any", "enabled": true },
    { "key": "big_id", "value": 1234567890123, "type": "any", "enabled": true },
    { "key": "ratio", "value": 3.14, "enabled": true },
    { "key": "feature_flag", "value": true, "enabled": true },
    { "key": "meta", "value": { "region": "us-east-1" }, "enabled": true },
    { "key": "tags", "value": ["a", "b"], "enabled": true },
    { "key": "nullable", "value": null, "enabled": true },
    { "key": "   ", "value": "", "enabled": true }
  ],
  "_postman_variable_scope": "environment",
  "_postman_exported_at": "2026-12-24T07:00:00.000Z",
  "_postman_exported_using": "Postman/11.0.0"
}`

	filePath := writeTempPostmanFile(t, "prod.postman_environment.json", postmanEnvJSON)
	result, err := store.ImportFile(filePath)
	if err != nil {
		t.Fatalf("ImportFile failed: %v", err)
	}

	if result.Type != ExportTypeEnvironment {
		t.Errorf("expected type %q, got %q", ExportTypeEnvironment, result.Type)
	}
	if result.SourceFormat != ImportFormatPostmanEnvironment {
		t.Errorf("expected sourceFormat %q, got %q", ImportFormatPostmanEnvironment, result.SourceFormat)
	}
	if result.Collection != nil {
		t.Errorf("expected nil Collection, got %+v", result.Collection)
	}
	if len(result.Environments) != 1 {
		t.Fatalf("expected 1 imported environment, got %d", len(result.Environments))
	}

	summary := result.Environments[0]
	if summary.Name != "Production" || summary.OriginalName != "Production" || summary.Renamed {
		t.Errorf("unexpected environment summary: %+v", summary)
	}
	if summary.ID == "" || summary.ID == "env-postman-1" {
		t.Errorf("expected fresh environment ID distinct from Postman ID, got %q", summary.ID)
	}
	if summary.VariableCount != 13 {
		t.Errorf("expected 13 variables (skipping blank row), got %d", summary.VariableCount)
	}

	if len(result.Warnings) != 1 {
		t.Fatalf("expected 1 secret-variable warning, got %v", result.Warnings)
	}
	if !strings.Contains(result.Warnings[0], "plain text") ||
		!strings.Contains(result.Warnings[0], "api_secret") ||
		!strings.Contains(result.Warnings[0], "db_password") {
		t.Errorf("unexpected secret warning: %q", result.Warnings[0])
	}

	envs, err := store.ListEnvironments()
	if err != nil {
		t.Fatalf("ListEnvironments failed: %v", err)
	}
	if len(envs) != 1 {
		t.Fatalf("expected 1 persisted environment, got %d", len(envs))
	}

	wantVars := []KeyValue{
		{Key: "base_url", Value: "https://api.example.com", Enabled: true},
		{Key: "debug", Value: "false", Enabled: false},
		{Key: "implicit_enabled", Value: "yes", Enabled: true},
		{Key: "null_enabled", Value: "also-yes", Enabled: true},
		{Key: "api_secret", Value: "s3cr3t-token", Enabled: true},
		{Key: "db_password", Value: "p@ss", Enabled: false},
		{Key: "timeout_ms", Value: "5000", Enabled: true},
		{Key: "big_id", Value: "1234567890123", Enabled: true},
		{Key: "ratio", Value: "3.14", Enabled: true},
		{Key: "feature_flag", Value: "true", Enabled: true},
		{Key: "meta", Value: `{"region":"us-east-1"}`, Enabled: true},
		{Key: "tags", Value: `["a","b"]`, Enabled: true},
		{Key: "nullable", Value: "", Enabled: true},
	}
	if !reflect.DeepEqual(envs[0].Variables, wantVars) {
		t.Errorf("persisted variables mismatch:\n got: %+v\nwant: %+v", envs[0].Variables, wantVars)
	}
}

func TestImportFile_PostmanEnvironmentMinimalWithoutScope(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	minimalJSON := `{
  "name": "Local Dev",
  "values": [
    { "key": "host", "value": "http://localhost:8080" }
  ]
}`
	filePath := writeTempPostmanFile(t, "local.json", minimalJSON)
	result, err := store.ImportFile(filePath)
	if err != nil {
		t.Fatalf("ImportFile failed: %v", err)
	}

	if result.Type != ExportTypeEnvironment || result.SourceFormat != ImportFormatPostmanEnvironment {
		t.Fatalf("unexpected result metadata: type=%q source=%q", result.Type, result.SourceFormat)
	}
	if len(result.Warnings) != 0 {
		t.Errorf("expected 0 warnings, got %v", result.Warnings)
	}
	if len(result.Environments) != 1 || result.Environments[0].Name != "Local Dev" || result.Environments[0].VariableCount != 1 {
		t.Fatalf("unexpected environment summary: %+v", result.Environments)
	}

	envs, err := store.ListEnvironments()
	if err != nil {
		t.Fatalf("ListEnvironments failed: %v", err)
	}
	want := []KeyValue{{Key: "host", Value: "http://localhost:8080", Enabled: true}}
	if len(envs) != 1 || !reflect.DeepEqual(envs[0].Variables, want) {
		t.Fatalf("unexpected persisted environment: %+v", envs)
	}
}

func TestImportFile_PostmanEnvironmentCollisionHandlingOnReimport(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	postmanEnvJSON := `{
  "id": "pm-env-1",
  "name": "Staging",
  "_postman_variable_scope": "environment",
  "values": [
    { "key": "base_url", "value": "https://staging.example.com", "enabled": true }
  ]
}`
	filePath := writeTempPostmanFile(t, "staging.postman_environment.json", postmanEnvJSON)

	res1, err := store.ImportFile(filePath)
	if err != nil {
		t.Fatalf("first import failed: %v", err)
	}
	if len(res1.Environments) != 1 || res1.Environments[0].Name != "Staging" || res1.Environments[0].Renamed {
		t.Fatalf("unexpected first import summary: %+v", res1.Environments)
	}

	// Modify first imported environment to confirm re-imports never overwrite it.
	if _, err := store.UpdateEnvironment(res1.Environments[0].ID, EnvironmentInput{
		Name:      "Staging",
		Variables: []KeyValue{{Key: "base_url", Value: "https://custom-staging.example.com", Enabled: true}},
	}); err != nil {
		t.Fatalf("UpdateEnvironment failed: %v", err)
	}

	res2, err := store.ImportFile(filePath)
	if err != nil {
		t.Fatalf("second import failed: %v", err)
	}
	if len(res2.Environments) != 1 || !res2.Environments[0].Renamed ||
		res2.Environments[0].Name != "Staging (imported)" ||
		res2.Environments[0].OriginalName != "Staging" {
		t.Fatalf("unexpected second import summary: %+v", res2.Environments)
	}
	if res2.Environments[0].ID == res1.Environments[0].ID {
		t.Fatalf("re-imported environment must receive a distinct ID")
	}

	res3, err := store.ImportFile(filePath)
	if err != nil {
		t.Fatalf("third import failed: %v", err)
	}
	if len(res3.Environments) != 1 || !res3.Environments[0].Renamed || res3.Environments[0].Name != "Staging (imported 2)" {
		t.Fatalf("unexpected third import summary: %+v", res3.Environments)
	}

	// Confirm original environment is untouched.
	origEnv, err := store.GetEnvironment(res1.Environments[0].ID)
	if err != nil {
		t.Fatalf("GetEnvironment failed: %v", err)
	}
	if len(origEnv.Variables) != 1 || origEnv.Variables[0].Value != "https://custom-staging.example.com" {
		t.Errorf("original environment was unexpectedly modified: %+v", origEnv)
	}

	envs, err := store.ListEnvironments()
	if err != nil {
		t.Fatalf("ListEnvironments failed: %v", err)
	}
	if len(envs) != 3 {
		t.Errorf("expected 3 environments, got %d", len(envs))
	}
}

func TestImportFile_AutoDetectionAcrossAllSupportedFormats(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	nativeEnvPath := writeTempPostmanFile(t, "native.env.json", `{
  "schemaVersion": 1,
  "type": "environment",
  "environment": {
    "name": "Native Env",
    "variables": [{ "key": "k", "value": "v", "enabled": true }]
  }
}`)
	postmanColPath := writeTempPostmanFile(t, "postman.col.json", `{
  "info": {
    "name": "Postman Col",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "item": [
    { "name": "Ping", "request": { "method": "GET", "url": "https://example.com/ping" } }
  ]
}`)
	postmanEnvPath := writeTempPostmanFile(t, "postman.env.json", `{
  "name": "Postman Env",
  "_postman_variable_scope": "environment",
  "values": [{ "key": "token", "value": "abc", "enabled": true }]
}`)

	nativeRes, err := store.ImportFile(nativeEnvPath)
	if err != nil {
		t.Fatalf("native import failed: %v", err)
	}
	if nativeRes.SourceFormat != ImportFormatRequestMonkey || nativeRes.Type != ExportTypeEnvironment {
		t.Errorf("unexpected native result: %+v", nativeRes)
	}

	colRes, err := store.ImportFile(postmanColPath)
	if err != nil {
		t.Fatalf("postman collection import failed: %v", err)
	}
	if colRes.SourceFormat != ImportFormatPostmanV21 || colRes.Type != ExportTypeCollection {
		t.Errorf("unexpected postman collection result: %+v", colRes)
	}

	envRes, err := store.ImportFile(postmanEnvPath)
	if err != nil {
		t.Fatalf("postman environment import failed: %v", err)
	}
	if envRes.SourceFormat != ImportFormatPostmanEnvironment || envRes.Type != ExportTypeEnvironment {
		t.Errorf("unexpected postman environment result: %+v", envRes)
	}
}

func TestImportFile_PostmanEnvironmentValidationErrors(t *testing.T) {
	store, _ := newTestStoreWithWorkspace(t)

	cases := []struct {
		name       string
		content    string
		wantErr    error
		wantSubstr string
	}{
		{
			name:       "unsupported postman globals scope",
			content:    `{"name":"Globals","_postman_variable_scope":"globals","values":[]}`,
			wantErr:    ErrUnsupportedImportType,
			wantSubstr: "globals",
		},
		{
			name:       "empty postman variable scope",
			content:    `{"name":"Empty Scope","_postman_variable_scope":"","values":[]}`,
			wantErr:    ErrUnsupportedImportType,
			wantSubstr: "environment",
		},
		{
			name:       "non-string postman variable scope",
			content:    `{"name":"Bad Scope","_postman_variable_scope":123,"values":[]}`,
			wantErr:    ErrInvalidImportFormat,
			wantSubstr: "_postman_variable_scope",
		},
		{
			name:       "blank name with scope",
			content:    `{"name":"   ","_postman_variable_scope":"environment","values":[]}`,
			wantErr:    ErrInvalidImportFormat,
			wantSubstr: "name",
		},
		{
			name:       "missing name without scope",
			content:    `{"values":[{"key":"a","value":"1"}]}`,
			wantErr:    ErrInvalidImportFormat,
			wantSubstr: "name",
		},
		{
			name:       "values is not an array",
			content:    `{"name":"Bad Values","_postman_variable_scope":"environment","values":{"key":"a"}}`,
			wantErr:    ErrInvalidImportFormat,
			wantSubstr: "values",
		},
		{
			name:       "values contains null element",
			content:    `{"name":"Null Entry","_postman_variable_scope":"environment","values":[null]}`,
			wantErr:    ErrInvalidImportFormat,
			wantSubstr: "#1",
		},
		{
			name:       "values contains primitive element",
			content:    `{"name":"String Entry","_postman_variable_scope":"environment","values":["bad"]}`,
			wantErr:    ErrInvalidImportFormat,
			wantSubstr: "#1",
		},
		{
			name:       "variable has non-string key",
			content:    `{"name":"Bad Key","_postman_variable_scope":"environment","values":[{"key":123,"value":"x"}]}`,
			wantErr:    ErrInvalidImportFormat,
			wantSubstr: "#1",
		},
		{
			name:       "variable has non-boolean enabled",
			content:    `{"name":"Bad Enabled","_postman_variable_scope":"environment","values":[{"key":"a","value":"x","enabled":"yes"}]}`,
			wantErr:    ErrInvalidImportFormat,
			wantSubstr: "#1",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			path := writeTempPostmanFile(t, "env-case.json", tc.content)
			_, err := store.ImportFile(path)
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("expected error %v, got %v", tc.wantErr, err)
			}
			if tc.wantSubstr != "" && !strings.Contains(err.Error(), tc.wantSubstr) {
				t.Errorf("expected error message to contain %q, got %q", tc.wantSubstr, err.Error())
			}
		})
	}

	envs, err := store.ListEnvironments()
	if err != nil {
		t.Fatalf("ListEnvironments failed: %v", err)
	}
	if len(envs) != 0 {
		t.Errorf("expected 0 environments after failed imports, got %d", len(envs))
	}
}
