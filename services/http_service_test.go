package services

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/guilhermec94/request-monkey/internal/httpclient"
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
		defer f.Close()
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
