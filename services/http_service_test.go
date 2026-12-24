package services

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/guilhermec94/request-monkey/internal/httpclient"
	"github.com/guilhermec94/request-monkey/internal/storage"
)

func TestHTTPService_SendRequest(t *testing.T) {
	var receivedMethod string
	var receivedQuery string
	var receivedHeader string
	var receivedDisabledHeader string
	var receivedContentType string
	var receivedBody string

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		receivedMethod = r.Method
		receivedQuery = r.URL.RawQuery
		receivedHeader = r.Header.Get("X-Client")
		receivedDisabledHeader = r.Header.Get("X-Disabled")
		receivedContentType = r.Header.Get("Content-Type")
		bodyBytes, _ := io.ReadAll(r.Body)
		receivedBody = string(bodyBytes)
		w.Header().Set("X-Response-Id", "abc-123")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("pong"))
	}))
	defer server.Close()

	svc := NewHTTPService(httpclient.NewClient(5 * time.Second))
	resp, err := svc.SendRequest(context.Background(), HTTPRequest{
		Method: http.MethodPost,
		URL:    server.URL + "?existing=1",
		Params: []KeyValue{
			{Key: "added", Value: "2", Enabled: true},
			{Key: "ignored", Value: "3", Enabled: false},
		},
		Headers: []KeyValue{
			{Key: "X-Client", Value: "request-monkey", Enabled: true},
			{Key: "X-Disabled", Value: "nope", Enabled: false},
		},
		Body: HTTPBody{
			Mode:    httpclient.BodyModeRaw,
			RawType: httpclient.RawTypeJSON,
			Raw:     `{"ping":true}`,
		},
	})
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if receivedMethod != http.MethodPost {
		t.Errorf("expected method %q, got %q", http.MethodPost, receivedMethod)
	}
	if receivedQuery != "added=2&existing=1" {
		t.Errorf("expected query %q, got %q", "added=2&existing=1", receivedQuery)
	}
	if receivedHeader != "request-monkey" {
		t.Errorf("expected X-Client header %q, got %q", "request-monkey", receivedHeader)
	}
	if receivedDisabledHeader != "" {
		t.Errorf("expected disabled header to be omitted, got %q", receivedDisabledHeader)
	}
	if receivedContentType != "application/json" {
		t.Errorf("expected Content-Type %q, got %q", "application/json", receivedContentType)
	}
	if receivedBody != `{"ping":true}` {
		t.Errorf("expected body %q, got %q", `{"ping":true}`, receivedBody)
	}
	if resp.StatusCode != http.StatusOK {
		t.Errorf("expected status 200, got %d", resp.StatusCode)
	}
	if resp.StatusText != "OK" {
		t.Errorf("expected status text %q, got %q", "OK", resp.StatusText)
	}
	if resp.Body != "pong" {
		t.Errorf("expected body %q, got %q", "pong", resp.Body)
	}
	if resp.SizeBytes != 4 {
		t.Errorf("expected size 4, got %d", resp.SizeBytes)
	}

	foundHeader := false
	for _, h := range resp.Headers {
		if h.Key == "X-Response-Id" && h.Value == "abc-123" {
			foundHeader = true
			break
		}
	}
	if !foundHeader {
		t.Errorf("expected response headers to contain X-Response-Id=abc-123, got %+v", resp.Headers)
	}
}

func TestHTTPService_CancelRequest(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	defer close(release)

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		select {
		case <-r.Context().Done():
		case <-release:
		}
	}))
	defer server.Close()

	svc := NewHTTPService(httpclient.NewClient(5 * time.Second))

	if svc.CancelRequest() {
		t.Fatal("expected CancelRequest to return false when no request is in flight")
	}

	errCh := make(chan error, 1)
	go func() {
		_, err := svc.SendRequest(context.Background(), HTTPRequest{URL: server.URL})
		errCh <- err
	}()

	<-started
	if !svc.CancelRequest() {
		t.Fatal("expected CancelRequest to return true for an in-flight request")
	}

	err := <-errCh
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled error, got %v", err)
	}
}

func TestHTTPService_SendRequest_Multipart(t *testing.T) {
	tmpDir := t.TempDir()
	filePath := filepath.Join(tmpDir, "hello.txt")
	if err := os.WriteFile(filePath, []byte("file content"), 0o600); err != nil {
		t.Fatalf("failed to write temp file: %v", err)
	}

	var receivedContentType string
	var receivedText string
	var receivedFilename string
	var receivedFileBody string
	var parseErr error

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		receivedContentType = r.Header.Get("Content-Type")
		if err := r.ParseMultipartForm(10 << 20); err != nil {
			parseErr = err
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		receivedText = r.FormValue("caption")
		f, fh, err := r.FormFile("upload")
		if err != nil {
			parseErr = err
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		defer func() {
			_ = f.Close()
		}()
		receivedFilename = fh.Filename
		data, err := io.ReadAll(f)
		if err != nil {
			parseErr = err
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		receivedFileBody = string(data)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("uploaded"))
	}))
	defer server.Close()

	svc := NewHTTPService(httpclient.NewClient(5 * time.Second))
	resp, err := svc.SendRequest(context.Background(), HTTPRequest{
		Method: http.MethodPost,
		URL:    server.URL,
		Body: HTTPBody{
			Mode: httpclient.BodyModeMultipart,
			MultipartFields: []MultipartField{
				{Key: "caption", Type: httpclient.MultipartFieldTypeText, Value: "test caption", Enabled: true},
				{Key: "upload", Type: httpclient.MultipartFieldTypeFile, Value: filePath, Enabled: true},
				{Key: "disabled", Type: httpclient.MultipartFieldTypeFile, Value: filepath.Join(tmpDir, "missing.txt"), Enabled: false},
			},
		},
	})
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if parseErr != nil {
		t.Fatalf("server failed to parse multipart request: %v", parseErr)
	}
	if !strings.HasPrefix(receivedContentType, "multipart/form-data; boundary=") {
		t.Errorf("expected multipart Content-Type with boundary, got %q", receivedContentType)
	}
	if receivedText != "test caption" {
		t.Errorf("expected caption %q, got %q", "test caption", receivedText)
	}
	if receivedFilename != "hello.txt" {
		t.Errorf("expected filename %q, got %q", "hello.txt", receivedFilename)
	}
	if receivedFileBody != "file content" {
		t.Errorf("expected file body %q, got %q", "file content", receivedFileBody)
	}
	if resp.StatusCode != http.StatusOK || resp.Body != "uploaded" {
		t.Errorf("unexpected response: %+v", resp)
	}
}

func TestHTTPService_SendRequest_Auth(t *testing.T) {
	t.Run("basic auth", func(t *testing.T) {
		var gotUser, gotPass string
		var gotOK bool

		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			gotUser, gotPass, gotOK = r.BasicAuth()
			w.WriteHeader(http.StatusOK)
		}))
		defer server.Close()

		svc := NewHTTPService(httpclient.NewClient(5 * time.Second))
		_, err := svc.SendRequest(context.Background(), HTTPRequest{
			Method: http.MethodGet,
			URL:    server.URL,
			Auth: HTTPAuth{
				Type:     httpclient.AuthTypeBasic,
				Username: "bob",
				Password: "pw",
			},
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if !gotOK || gotUser != "bob" || gotPass != "pw" {
			t.Errorf("expected basic auth (bob, pw), got ok=%v (%q, %q)", gotOK, gotUser, gotPass)
		}
	})

	t.Run("bearer auth", func(t *testing.T) {
		var receivedAuth string

		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			receivedAuth = r.Header.Get("Authorization")
			w.WriteHeader(http.StatusOK)
		}))
		defer server.Close()

		svc := NewHTTPService(httpclient.NewClient(5 * time.Second))
		_, err := svc.SendRequest(context.Background(), HTTPRequest{
			Method: http.MethodGet,
			URL:    server.URL,
			Auth: HTTPAuth{
				Type:  httpclient.AuthTypeBearer,
				Token: "svc-token-42",
			},
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if receivedAuth != "Bearer svc-token-42" {
			t.Errorf("expected Authorization %q, got %q", "Bearer svc-token-42", receivedAuth)
		}
	})
}

func TestHTTPService_SendRequest_VariableInterpolation(t *testing.T) {
	configPath := filepath.Join(t.TempDir(), "config.json")
	store, err := storage.NewStore(configPath)
	if err != nil {
		t.Fatalf("storage.NewStore failed: %v", err)
	}
	wsDir := t.TempDir()
	if _, err := store.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	wsSvc := NewWorkspaceService(store)
	httpSvc := NewHTTPServiceWithWorkspace(httpclient.NewClient(5*time.Second), wsSvc)

	var (
		gotPath        string
		gotQuery       string
		gotHeader      string
		gotDisabledHdr string
		gotAuth        string
		gotBody        string
	)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotQuery = r.URL.RawQuery
		gotHeader = r.Header.Get("X-Env-Header")
		gotDisabledHdr = r.Header.Get("X-Missing-Var")
		gotAuth = r.Header.Get("Authorization")
		b, _ := io.ReadAll(r.Body)
		gotBody = string(b)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	}))
	defer server.Close()

	env, err := wsSvc.CreateEnvironment("Dev")
	if err != nil {
		t.Fatalf("CreateEnvironment failed: %v", err)
	}
	if _, err := wsSvc.UpdateEnvironment(env.ID, EnvironmentInput{
		Name: "Dev",
		Variables: []KeyValue{
			{Key: "base_url", Value: "http://overridden.invalid", Enabled: true},
			{Key: "base_url", Value: server.URL, Enabled: true}, // Duplicate key: last enabled wins.
			{Key: "base_url", Value: "http://disabled.invalid", Enabled: false},
			{Key: "resource", Value: "orders", Enabled: true},
			{Key: "status", Value: "open", Enabled: true},
			{Key: "hdr_val", Value: "from-dev", Enabled: true},
			{Key: "api_token", Value: "dev-secret", Enabled: true},
			{Key: "body_val", Value: "monkey", Enabled: true},
			{Key: "disabled_var", Value: "must-not-resolve", Enabled: false},
		},
	}); err != nil {
		t.Fatalf("UpdateEnvironment failed: %v", err)
	}
	if _, err := wsSvc.SetActiveEnvironment(env.ID); err != nil {
		t.Fatalf("SetActiveEnvironment failed: %v", err)
	}

	// Save a request containing placeholders in a collection to verify non-mutation on disk.
	col, err := wsSvc.CreateCollection("API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}
	saved, err := wsSvc.CreateRequest(col.ID, SaveRequestInput{
		Name:   "Create Order",
		Method: http.MethodPost,
		URL:    "{{base_url}}/{{resource}}",
		Params: []KeyValue{
			{Key: "status", Value: "{{status}}", Enabled: true},
		},
		Headers: []KeyValue{
			{Key: "X-Env-Header", Value: "{{hdr_val}}", Enabled: true},
			{Key: "X-Missing-Var", Value: "{{disabled_var}}-{{unknown_var}}", Enabled: true},
		},
		Body: HTTPBody{
			Mode:    httpclient.BodyModeRaw,
			RawType: httpclient.RawTypeJSON,
			Raw:     `{"client":"{{body_val}}"}`,
		},
		Auth: HTTPAuth{
			Type:  httpclient.AuthTypeBearer,
			Token: "{{api_token}}",
		},
	})
	if err != nil {
		t.Fatalf("CreateRequest failed: %v", err)
	}

	t.Run("active environment resolves enabled vars and leaves disabled/missing unresolved without mutating saved request", func(t *testing.T) {
		resp, err := httpSvc.SendRequest(context.Background(), HTTPRequest{
			Method:  saved.Method,
			URL:     saved.URL,
			Params:  saved.Params,
			Headers: saved.Headers,
			Body:    saved.Body,
			Auth:    saved.Auth,
		})
		if err != nil {
			t.Fatalf("SendRequest failed: %v", err)
		}

		if resp.StatusCode != http.StatusOK {
			t.Fatalf("expected 200 OK, got %d", resp.StatusCode)
		}
		if gotPath != "/orders" {
			t.Errorf("expected path /orders, got %q", gotPath)
		}
		if gotQuery != "status=open" {
			t.Errorf("expected query status=open, got %q", gotQuery)
		}
		if gotHeader != "from-dev" {
			t.Errorf("expected X-Env-Header=from-dev, got %q", gotHeader)
		}
		if gotDisabledHdr != "{{disabled_var}}-{{unknown_var}}" {
			t.Errorf("expected unresolved header literal, got %q", gotDisabledHdr)
		}
		if gotAuth != "Bearer dev-secret" {
			t.Errorf("expected Authorization 'Bearer dev-secret', got %q", gotAuth)
		}
		if gotBody != `{"client":"monkey"}` {
			t.Errorf("expected interpolated body, got %q", gotBody)
		}
		wantUnresolved := []string{"disabled_var", "unknown_var"}
		if !reflect.DeepEqual(resp.UnresolvedVariables, wantUnresolved) {
			t.Errorf("unresolved mismatch: got %v, want %v", resp.UnresolvedVariables, wantUnresolved)
		}

		// Reload saved request from disk to verify it was never mutated.
		reloaded, err := wsSvc.GetRequest(col.ID, saved.ID)
		if err != nil {
			t.Fatalf("GetRequest failed: %v", err)
		}
		if reloaded.URL != "{{base_url}}/{{resource}}" {
			t.Errorf("saved request URL was mutated: %q", reloaded.URL)
		}
		if reloaded.Params[0].Value != "{{status}}" {
			t.Errorf("saved request params were mutated: %+v", reloaded.Params)
		}
		if reloaded.Headers[0].Value != "{{hdr_val}}" {
			t.Errorf("saved request headers were mutated: %+v", reloaded.Headers)
		}
		if reloaded.Body.Raw != `{"client":"{{body_val}}"}` {
			t.Errorf("saved request body was mutated: %q", reloaded.Body.Raw)
		}
		if reloaded.Auth.Token != "{{api_token}}" {
			t.Errorf("saved request auth was mutated: %+v", reloaded.Auth)
		}
	})

	t.Run("no active environment leaves placeholders unresolved", func(t *testing.T) {
		if _, err := wsSvc.SetActiveEnvironment(""); err != nil {
			t.Fatalf("SetActiveEnvironment(\"\") failed: %v", err)
		}

		// Direct URL with unresolved query/header succeeds and reports unresolved variables.
		resp, err := httpSvc.SendRequest(context.Background(), HTTPRequest{
			Method: http.MethodGet,
			URL:    server.URL + "/check",
			Headers: []KeyValue{
				{Key: "X-Env-Header", Value: "{{hdr_val}}", Enabled: true},
			},
		})
		if err != nil {
			t.Fatalf("SendRequest failed: %v", err)
		}
		if gotHeader != "{{hdr_val}}" {
			t.Errorf("expected literal placeholder header, got %q", gotHeader)
		}
		if !reflect.DeepEqual(resp.UnresolvedVariables, []string{"hdr_val"}) {
			t.Errorf("expected unresolved [hdr_val], got %v", resp.UnresolvedVariables)
		}

		// Unresolved host placeholder fails URL validation with helpful unresolved variable context.
		_, err = httpSvc.SendRequest(context.Background(), HTTPRequest{
			Method: http.MethodGet,
			URL:    "{{base_url}}/check",
		})
		if err == nil {
			t.Fatal("expected error when URL has unresolved base_url")
		}
		if !strings.Contains(err.Error(), "unresolved variables: base_url") {
			t.Errorf("expected error to mention unresolved variables: base_url, got %q", err.Error())
		}
	})
}

func TestHTTPService_SendRequest_DynamicVariables(t *testing.T) {
	uuidPattern := regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)
	isoPattern := regexp.MustCompile(`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$`)

	configPath := filepath.Join(t.TempDir(), "config.json")
	store, err := storage.NewStore(configPath)
	if err != nil {
		t.Fatalf("storage.NewStore failed: %v", err)
	}
	wsDir := t.TempDir()
	if _, err := store.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	wsSvc := NewWorkspaceService(store)
	httpSvc := NewHTTPServiceWithWorkspace(httpclient.NewClient(5*time.Second), wsSvc)

	type capturedRequest struct {
		path      string
		tsQuery   string
		randQuery string
		reqID     string
		sentAt    string
		auth      string
		body      string
	}

	var captured []capturedRequest
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		bodyBytes, _ := io.ReadAll(r.Body)
		captured = append(captured, capturedRequest{
			path:      r.URL.Path,
			tsQuery:   r.URL.Query().Get("ts"),
			randQuery: r.URL.Query().Get("rand"),
			reqID:     r.Header.Get("X-Request-Id"),
			sentAt:    r.Header.Get("X-Sent-At"),
			auth:      r.Header.Get("Authorization"),
			body:      string(bodyBytes),
		})
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	}))
	defer server.Close()

	col, err := wsSvc.CreateCollection("Dynamic")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}
	saved, err := wsSvc.CreateRequest(col.ID, SaveRequestInput{
		Name:   "Dynamic Vars Request",
		Method: http.MethodPost,
		URL:    server.URL + "/runs/{{$uuid}}",
		Params: []KeyValue{
			{Key: "ts", Value: "{{$timestamp}}", Enabled: true},
			{Key: "rand", Value: "{{$randomInt}}", Enabled: true},
		},
		Headers: []KeyValue{
			{Key: "X-Request-Id", Value: "{{$uuid}}", Enabled: true},
			{Key: "X-Sent-At", Value: "{{$isoTimestamp}}", Enabled: true},
		},
		Body: HTTPBody{
			Mode:    httpclient.BodyModeRaw,
			RawType: httpclient.RawTypeJSON,
			Raw:     `{"trace":"{{$uuid}}","at":"{{$isoTimestamp}}"}`,
		},
		Auth: HTTPAuth{
			Type:  httpclient.AuthTypeBearer,
			Token: "tok-{{$uuid}}",
		},
	})
	if err != nil {
		t.Fatalf("CreateRequest failed: %v", err)
	}

	// Send twice with no active environment to verify built-ins resolve cleanly and produce fresh values.
	for i := 0; i < 2; i++ {
		if i == 1 {
			time.Sleep(5 * time.Millisecond)
		}
		resp, err := httpSvc.SendRequest(context.Background(), HTTPRequest{
			Method:  saved.Method,
			URL:     saved.URL,
			Params:  saved.Params,
			Headers: saved.Headers,
			Body:    saved.Body,
			Auth:    saved.Auth,
		})
		if err != nil {
			t.Fatalf("SendRequest #%d failed: %v", i+1, err)
		}
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("SendRequest #%d expected 200, got %d", i+1, resp.StatusCode)
		}
		if len(resp.UnresolvedVariables) != 0 {
			t.Fatalf("SendRequest #%d expected no unresolved variables, got %v", i+1, resp.UnresolvedVariables)
		}
	}

	if len(captured) != 2 {
		t.Fatalf("expected 2 captured requests, got %d", len(captured))
	}

	for idx, c := range captured {
		pathUUID := strings.TrimPrefix(c.path, "/runs/")
		if !uuidPattern.MatchString(pathUUID) {
			t.Errorf("request #%d path UUID invalid: %q", idx+1, pathUUID)
		}
		if !uuidPattern.MatchString(c.reqID) {
			t.Errorf("request #%d X-Request-Id invalid: %q", idx+1, c.reqID)
		}
		if pathUUID == c.reqID {
			t.Errorf("request #%d expected distinct UUIDs across fields, both got %q", idx+1, c.reqID)
		}
		if _, err := strconv.ParseInt(c.tsQuery, 10, 64); err != nil {
			t.Errorf("request #%d invalid $timestamp %q: %v", idx+1, c.tsQuery, err)
		}
		randVal, err := strconv.Atoi(c.randQuery)
		if err != nil || randVal < 0 || randVal > 1000 {
			t.Errorf("request #%d invalid $randomInt %q (err=%v)", idx+1, c.randQuery, err)
		}
		if !isoPattern.MatchString(c.sentAt) {
			t.Errorf("request #%d invalid $isoTimestamp %q", idx+1, c.sentAt)
		}
		authUUID := strings.TrimPrefix(c.auth, "Bearer tok-")
		if !uuidPattern.MatchString(authUUID) {
			t.Errorf("request #%d auth UUID invalid: %q", idx+1, c.auth)
		}
		if strings.Contains(c.body, "{{") {
			t.Errorf("request #%d body still contains unresolved placeholder: %q", idx+1, c.body)
		}
	}

	if captured[0].path == captured[1].path {
		t.Errorf("expected fresh path $uuid across sends, both got %q", captured[0].path)
	}
	if captured[0].reqID == captured[1].reqID {
		t.Errorf("expected fresh X-Request-Id $uuid across sends, both got %q", captured[0].reqID)
	}
	if captured[0].sentAt == captured[1].sentAt {
		t.Errorf("expected fresh $isoTimestamp across sends, both got %q", captured[0].sentAt)
	}
	if captured[0].auth == captured[1].auth {
		t.Errorf("expected fresh auth $uuid across sends, both got %q", captured[0].auth)
	}

	// Verify saved request on disk was never mutated.
	reloaded, err := wsSvc.GetRequest(col.ID, saved.ID)
	if err != nil {
		t.Fatalf("GetRequest failed: %v", err)
	}
	if reloaded.URL != server.URL+"/runs/{{$uuid}}" {
		t.Errorf("saved request URL was mutated: %q", reloaded.URL)
	}
	if reloaded.Headers[0].Value != "{{$uuid}}" || reloaded.Headers[1].Value != "{{$isoTimestamp}}" {
		t.Errorf("saved request headers were mutated: %+v", reloaded.Headers)
	}

	// Verify unknown $ variables still report as unresolved alongside resolved dynamic + env vars.
	env, err := wsSvc.CreateEnvironment("Local")
	if err != nil {
		t.Fatalf("CreateEnvironment failed: %v", err)
	}
	if _, err := wsSvc.UpdateEnvironment(env.ID, EnvironmentInput{
		Name: "Local",
		Variables: []KeyValue{
			{Key: "base_url", Value: server.URL, Enabled: true},
		},
	}); err != nil {
		t.Fatalf("UpdateEnvironment failed: %v", err)
	}
	if _, err := wsSvc.SetActiveEnvironment(env.ID); err != nil {
		t.Fatalf("SetActiveEnvironment failed: %v", err)
	}

	resp, err := httpSvc.SendRequest(context.Background(), HTTPRequest{
		Method: http.MethodGet,
		URL:    "{{base_url}}/runs/{{$uuid}}",
		Headers: []KeyValue{
			{Key: "X-Unknown", Value: "{{$unknown}}", Enabled: true},
		},
	})
	if err != nil {
		t.Fatalf("SendRequest with env + dynamic vars failed: %v", err)
	}
	if !reflect.DeepEqual(resp.UnresolvedVariables, []string{"$unknown"}) {
		t.Errorf("expected only [$unknown] unresolved, got %v", resp.UnresolvedVariables)
	}
}

func TestHTTPService_SendRequest_InheritedCollectionAuth(t *testing.T) {
	uuidPattern := regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)

	configPath := filepath.Join(t.TempDir(), "config.json")
	store, err := storage.NewStore(configPath)
	if err != nil {
		t.Fatalf("storage.NewStore failed: %v", err)
	}
	if _, err := store.SelectWorkspace(t.TempDir()); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	wsSvc := NewWorkspaceService(store)
	httpSvc := NewHTTPServiceWithWorkspace(httpclient.NewClient(5*time.Second), wsSvc)

	var (
		gotAuthHeader string
		gotBasicUser  string
		gotBasicPass  string
		gotBasicOK    bool
	)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuthHeader = r.Header.Get("Authorization")
		gotBasicUser, gotBasicPass, gotBasicOK = r.BasicAuth()
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	}))
	defer server.Close()

	env, err := wsSvc.CreateEnvironment("Dev")
	if err != nil {
		t.Fatalf("CreateEnvironment failed: %v", err)
	}
	if _, err := wsSvc.UpdateEnvironment(env.ID, EnvironmentInput{
		Name: "Dev",
		Variables: []KeyValue{
			{Key: "col_user", Value: "alice", Enabled: true},
			{Key: "col_pass", Value: "s3cr3t", Enabled: true},
			{Key: "col_token", Value: "env-bearer-token", Enabled: true},
			{Key: "disabled_tok", Value: "nope", Enabled: false},
		},
	}); err != nil {
		t.Fatalf("UpdateEnvironment failed: %v", err)
	}
	if _, err := wsSvc.SetActiveEnvironment(env.ID); err != nil {
		t.Fatalf("SetActiveEnvironment failed: %v", err)
	}

	col, err := wsSvc.CreateCollection("Secured API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	t.Run("inherits collection basic auth with env and dynamic interpolation without mutating collection", func(t *testing.T) {
		if _, err := wsSvc.UpdateCollectionAuth(col.ID, HTTPAuth{
			Type:     storage.AuthTypeBasic,
			Username: "{{col_user}}",
			Password: "{{col_pass}}-{{$uuid}}",
		}); err != nil {
			t.Fatalf("UpdateCollectionAuth failed: %v", err)
		}

		resp, err := httpSvc.SendRequest(context.Background(), HTTPRequest{
			Method:       http.MethodGet,
			URL:          server.URL,
			CollectionID: col.ID,
			Auth:         HTTPAuth{Type: storage.AuthTypeInherit},
		})
		if err != nil {
			t.Fatalf("SendRequest failed: %v", err)
		}
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("expected 200 OK, got %d", resp.StatusCode)
		}
		if len(resp.UnresolvedVariables) != 0 {
			t.Errorf("expected no unresolved variables, got %v", resp.UnresolvedVariables)
		}
		if !gotBasicOK || gotBasicUser != "alice" || !strings.HasPrefix(gotBasicPass, "s3cr3t-") {
			t.Errorf("unexpected basic auth: ok=%v user=%q pass=%q", gotBasicOK, gotBasicUser, gotBasicPass)
		}
		passUUID := strings.TrimPrefix(gotBasicPass, "s3cr3t-")
		if !uuidPattern.MatchString(passUUID) {
			t.Errorf("expected interpolated $uuid in password, got %q", passUUID)
		}

		// Verify stored collection auth was never mutated.
		storedAuth, err := store.GetCollectionAuth(col.ID)
		if err != nil {
			t.Fatalf("GetCollectionAuth failed: %v", err)
		}
		if storedAuth.Username != "{{col_user}}" || storedAuth.Password != "{{col_pass}}-{{$uuid}}" {
			t.Errorf("collection auth on disk was mutated: %+v", storedAuth)
		}
	})

	t.Run("inherits collection bearer auth and surfaces unresolved variables", func(t *testing.T) {
		if _, err := wsSvc.UpdateCollectionAuth(col.ID, HTTPAuth{
			Type:  storage.AuthTypeBearer,
			Token: "{{col_token}}-{{disabled_tok}}-{{missing_tok}}",
		}); err != nil {
			t.Fatalf("UpdateCollectionAuth failed: %v", err)
		}

		resp, err := httpSvc.SendRequest(context.Background(), HTTPRequest{
			Method:       http.MethodGet,
			URL:          server.URL,
			CollectionID: col.ID,
			Auth:         HTTPAuth{Type: storage.AuthTypeInherit},
		})
		if err != nil {
			t.Fatalf("SendRequest failed: %v", err)
		}
		if gotAuthHeader != "Bearer env-bearer-token-{{disabled_tok}}-{{missing_tok}}" {
			t.Errorf("unexpected Authorization header: %q", gotAuthHeader)
		}
		wantUnresolved := []string{"disabled_tok", "missing_tok"}
		if !reflect.DeepEqual(resp.UnresolvedVariables, wantUnresolved) {
			t.Errorf("unresolved mismatch: got %v, want %v", resp.UnresolvedVariables, wantUnresolved)
		}
	})

	t.Run("manual Authorization header takes precedence over inherited collection auth", func(t *testing.T) {
		if _, err := wsSvc.UpdateCollectionAuth(col.ID, HTTPAuth{
			Type:  storage.AuthTypeBearer,
			Token: "{{col_token}}",
		}); err != nil {
			t.Fatalf("UpdateCollectionAuth failed: %v", err)
		}

		_, err := httpSvc.SendRequest(context.Background(), HTTPRequest{
			Method:       http.MethodGet,
			URL:          server.URL,
			CollectionID: col.ID,
			Headers: []KeyValue{
				{Key: "Authorization", Value: "Custom manual-override", Enabled: true},
			},
			Auth: HTTPAuth{Type: storage.AuthTypeInherit},
		})
		if err != nil {
			t.Fatalf("SendRequest failed: %v", err)
		}
		if gotAuthHeader != "Custom manual-override" {
			t.Errorf("expected manual Authorization header to win, got %q", gotAuthHeader)
		}
	})

	t.Run("explicit request none auth overrides collection auth", func(t *testing.T) {
		_, err := httpSvc.SendRequest(context.Background(), HTTPRequest{
			Method:       http.MethodGet,
			URL:          server.URL,
			CollectionID: col.ID,
			Auth:         HTTPAuth{Type: storage.AuthTypeNone},
		})
		if err != nil {
			t.Fatalf("SendRequest failed: %v", err)
		}
		if gotAuthHeader != "" {
			t.Errorf("expected no Authorization header when request auth is none, got %q", gotAuthHeader)
		}
	})

	t.Run("inherits collection none auth cleanly", func(t *testing.T) {
		if _, err := wsSvc.UpdateCollectionAuth(col.ID, HTTPAuth{Type: storage.AuthTypeNone}); err != nil {
			t.Fatalf("UpdateCollectionAuth failed: %v", err)
		}
		_, err := httpSvc.SendRequest(context.Background(), HTTPRequest{
			Method:       http.MethodGet,
			URL:          server.URL,
			CollectionID: col.ID,
			Auth:         HTTPAuth{Type: storage.AuthTypeInherit},
		})
		if err != nil {
			t.Fatalf("SendRequest failed: %v", err)
		}
		if gotAuthHeader != "" {
			t.Errorf("expected empty Authorization header when collection auth is none, got %q", gotAuthHeader)
		}
	})

	t.Run("rejects inherit when collectionId is missing or not found", func(t *testing.T) {
		if _, err := httpSvc.SendRequest(context.Background(), HTTPRequest{
			Method: http.MethodGet,
			URL:    server.URL,
			Auth:   HTTPAuth{Type: storage.AuthTypeInherit},
		}); err == nil {
			t.Fatal("expected error when inheriting without collectionId")
		}

		if _, err := httpSvc.SendRequest(context.Background(), HTTPRequest{
			Method:       http.MethodGet,
			URL:          server.URL,
			CollectionID: "nonexistent-collection",
			Auth:         HTTPAuth{Type: storage.AuthTypeInherit},
		}); err == nil {
			t.Fatal("expected error when inheriting from nonexistent collection")
		}
	})
}
