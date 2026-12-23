package httpclient

import (
	"bytes"
	"context"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestExecute_200OK(t *testing.T) {
	const payload = `{"status":"ok","message":"hello request-monkey"}`
	var receivedMethod string

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		receivedMethod = r.Method
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(payload))
	}))
	defer server.Close()

	client := NewClient(5 * time.Second)
	resp, err := client.Execute(context.Background(), Request{URL: "  " + server.URL + "  "})
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}

	if receivedMethod != http.MethodGet {
		t.Errorf("expected method %q, got %q", http.MethodGet, receivedMethod)
	}
	if resp.StatusCode != http.StatusOK {
		t.Errorf("expected status code %d, got %d", http.StatusOK, resp.StatusCode)
	}
	if resp.StatusText != "OK" {
		t.Errorf("expected status text %q, got %q", "OK", resp.StatusText)
	}
	if resp.Body != payload {
		t.Errorf("expected body %q, got %q", payload, resp.Body)
	}
	if resp.SizeBytes != int64(len(payload)) {
		t.Errorf("expected size %d, got %d", len(payload), resp.SizeBytes)
	}
	if resp.ElapsedMs < 0 {
		t.Errorf("expected non-negative elapsed time, got %d", resp.ElapsedMs)
	}
}

func TestExecute_Non2xxStatus(t *testing.T) {
	cases := []struct {
		name       string
		statusCode int
		statusText string
		body       string
	}{
		{
			name:       "404 Not Found",
			statusCode: http.StatusNotFound,
			statusText: "Not Found",
			body:       "resource not found",
		},
		{
			name:       "500 Internal Server Error",
			statusCode: http.StatusInternalServerError,
			statusText: "Internal Server Error",
			body:       "server error",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.statusCode)
				_, _ = w.Write([]byte(tc.body))
			}))
			defer server.Close()

			client := NewClient(5 * time.Second)
			resp, err := client.Execute(context.Background(), Request{URL: server.URL})
			if err != nil {
				t.Fatalf("expected non-2xx to return response without error, got %v", err)
			}
			if resp.StatusCode != tc.statusCode {
				t.Errorf("expected status code %d, got %d", tc.statusCode, resp.StatusCode)
			}
			if resp.StatusText != tc.statusText {
				t.Errorf("expected status text %q, got %q", tc.statusText, resp.StatusText)
			}
			if resp.Body != tc.body {
				t.Errorf("expected body %q, got %q", tc.body, resp.Body)
			}
			if resp.SizeBytes != int64(len(tc.body)) {
				t.Errorf("expected size %d, got %d", len(tc.body), resp.SizeBytes)
			}
		})
	}
}

func TestExecute_InvalidURL(t *testing.T) {
	client := NewClient(5 * time.Second)

	cases := []struct {
		name   string
		rawURL string
	}{
		{name: "empty", rawURL: ""},
		{name: "whitespace only", rawURL: "   "},
		{name: "missing scheme", rawURL: "example.com/api"},
		{name: "unsupported scheme", rawURL: "ftp://example.com/file"},
		{name: "missing host", rawURL: "https://"},
		{name: "malformed URL", rawURL: "http://[::1]:namedport"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := client.Execute(context.Background(), Request{URL: tc.rawURL})
			if err == nil {
				t.Fatalf("expected error for invalid URL %q, got nil", tc.rawURL)
			}
		})
	}
}

func TestExecute_NetworkError(t *testing.T) {
	// Start and immediately close a server to guarantee a connection-refused error on localhost.
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	closedURL := server.URL
	server.Close()

	client := NewClient(2 * time.Second)
	_, err := client.Execute(context.Background(), Request{URL: closedURL})
	if err == nil {
		t.Fatal("expected network error for closed server, got nil")
	}
	if !strings.Contains(err.Error(), "request failed") {
		t.Errorf("expected error to mention 'request failed', got %q", err.Error())
	}
}

func TestExecute_Cancellation(t *testing.T) {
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

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	go func() {
		<-started
		cancel()
	}()

	client := NewClient(5 * time.Second)
	_, err := client.Execute(ctx, Request{URL: server.URL})
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled error, got %v", err)
	}
	if err.Error() != "request canceled" {
		t.Errorf("expected message %q, got %q", "request canceled", err.Error())
	}
}

func TestExecute_Timeout(t *testing.T) {
	release := make(chan struct{})
	defer close(release)

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		case <-release:
		}
	}))
	defer server.Close()

	client := NewClient(60 * time.Millisecond)
	_, err := client.Execute(context.Background(), Request{URL: server.URL})
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("expected context.DeadlineExceeded error, got %v", err)
	}
	if !strings.Contains(err.Error(), "request timed out") {
		t.Errorf("expected timeout message, got %q", err.Error())
	}
}

func TestNewClient_DefaultTimeout(t *testing.T) {
	client := NewClient(0)
	if client.timeout != DefaultTimeout {
		t.Errorf("expected default timeout %s, got %s", DefaultTimeout, client.timeout)
	}
}

func TestExecute_HTTPMethods(t *testing.T) {
	methods := []struct {
		input    string
		expected string
	}{
		{input: "", expected: http.MethodGet},
		{input: "get", expected: http.MethodGet},
		{input: http.MethodGet, expected: http.MethodGet},
		{input: http.MethodPost, expected: http.MethodPost},
		{input: http.MethodPut, expected: http.MethodPut},
		{input: http.MethodPatch, expected: http.MethodPatch},
		{input: http.MethodDelete, expected: http.MethodDelete},
		{input: http.MethodHead, expected: http.MethodHead},
		{input: http.MethodOptions, expected: http.MethodOptions},
	}

	for _, tc := range methods {
		t.Run("method_"+tc.expected+"_"+tc.input, func(t *testing.T) {
			var receivedMethod string
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				receivedMethod = r.Method
				w.Header().Set("X-Method-Echo", r.Method)
				w.WriteHeader(http.StatusOK)
				if r.Method != http.MethodHead {
					_, _ = w.Write([]byte("ok"))
				}
			}))
			defer server.Close()

			client := NewClient(5 * time.Second)
			resp, err := client.Execute(context.Background(), Request{
				Method: tc.input,
				URL:    server.URL,
			})
			if err != nil {
				t.Fatalf("expected no error, got %v", err)
			}
			if receivedMethod != tc.expected {
				t.Errorf("expected server to receive %q, got %q", tc.expected, receivedMethod)
			}
			if tc.expected == http.MethodHead && resp.Body != "" {
				t.Errorf("expected empty body for HEAD, got %q", resp.Body)
			}
		})
	}
}

func TestExecute_UnsupportedMethod(t *testing.T) {
	client := NewClient(5 * time.Second)
	_, err := client.Execute(context.Background(), Request{
		Method: "TRACE",
		URL:    "https://example.com",
	})
	if err == nil {
		t.Fatal("expected error for unsupported method, got nil")
	}
	if !strings.Contains(err.Error(), "unsupported HTTP method") {
		t.Errorf("expected unsupported HTTP method error, got %q", err.Error())
	}
}

func TestExecute_QueryParams(t *testing.T) {
	var receivedQuery url.Values

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		receivedQuery = r.URL.Query()
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	client := NewClient(5 * time.Second)
	_, err := client.Execute(context.Background(), Request{
		Method: http.MethodGet,
		URL:    server.URL + "/items?existing=keep&tag=first",
		QueryParams: []KeyValue{
			{Key: "tag", Value: "second", Enabled: true},
			{Key: "search", Value: "hello world", Enabled: true},
			{Key: "emptyVal", Value: "", Enabled: true},
			{Key: "disabled", Value: "skip-me", Enabled: false},
			{Key: "   ", Value: "blank-key", Enabled: true},
		},
	})
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}

	expected := url.Values{
		"existing": {"keep"},
		"tag":      {"first", "second"},
		"search":   {"hello world"},
		"emptyVal": {""},
	}
	if !reflect.DeepEqual(receivedQuery, expected) {
		t.Errorf("expected query %v, got %v", expected, receivedQuery)
	}
}

func TestExecute_CustomHeaders(t *testing.T) {
	var receivedHeaders http.Header
	var receivedHost string

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		receivedHeaders = r.Header.Clone()
		receivedHost = r.Host
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	client := NewClient(5 * time.Second)
	_, err := client.Execute(context.Background(), Request{
		Method: http.MethodGet,
		URL:    server.URL,
		Headers: []KeyValue{
			{Key: "X-Custom-One", Value: "alpha", Enabled: true},
			{Key: "X-Multi", Value: "one", Enabled: true},
			{Key: "X-Multi", Value: "two", Enabled: true},
			{Key: "X-Disabled", Value: "should-not-send", Enabled: false},
			{Key: "   ", Value: "blank-key", Enabled: true},
			{Key: "Host", Value: "api.local.test", Enabled: true},
		},
	})
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}

	if got := receivedHeaders.Get("X-Custom-One"); got != "alpha" {
		t.Errorf("expected X-Custom-One=%q, got %q", "alpha", got)
	}
	if got := receivedHeaders.Values("X-Multi"); !reflect.DeepEqual(got, []string{"one", "two"}) {
		t.Errorf("expected X-Multi=[one two], got %v", got)
	}
	if got := receivedHeaders.Get("X-Disabled"); got != "" {
		t.Errorf("expected X-Disabled to be omitted, got %q", got)
	}
	if receivedHost != "api.local.test" {
		t.Errorf("expected Host=%q, got %q", "api.local.test", receivedHost)
	}
}

func TestExecute_ResponseHeaders(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Zeta", "last")
		w.Header().Set("X-Alpha", "first")
		w.Header().Add("Set-Cookie", "a=1")
		w.Header().Add("Set-Cookie", "b=2")
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	client := NewClient(5 * time.Second)
	resp, err := client.Execute(context.Background(), Request{URL: server.URL})
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}

	var cookies []string
	alphaIdx, zetaIdx := -1, -1
	for i, h := range resp.Headers {
		if h.Key == "Set-Cookie" {
			cookies = append(cookies, h.Value)
		}
		if h.Key == "X-Alpha" && h.Value == "first" {
			alphaIdx = i
		}
		if h.Key == "X-Zeta" && h.Value == "last" {
			zetaIdx = i
		}
	}

	if !reflect.DeepEqual(cookies, []string{"a=1", "b=2"}) {
		t.Errorf("expected both Set-Cookie values [a=1 b=2], got %v", cookies)
	}
	if alphaIdx == -1 || zetaIdx == -1 {
		t.Fatalf("expected X-Alpha and X-Zeta in response headers, got %+v", resp.Headers)
	}
	if alphaIdx >= zetaIdx {
		t.Errorf("expected response headers to be sorted alphabetically (X-Alpha before X-Zeta), got indices %d and %d", alphaIdx, zetaIdx)
	}
}

func TestExecute_BodyNone(t *testing.T) {
	var receivedBody string
	var receivedContentType string

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		receivedBody = string(b)
		receivedContentType = r.Header.Get("Content-Type")
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	client := NewClient(5 * time.Second)
	_, err := client.Execute(context.Background(), Request{
		Method: http.MethodPost,
		URL:    server.URL,
		Body: Body{
			Mode:    BodyModeNone,
			RawType: RawTypeJSON,
			Raw:     `{"ignored":true}`,
		},
	})
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if receivedBody != "" {
		t.Errorf("expected empty body for none mode, got %q", receivedBody)
	}
	if receivedContentType != "" {
		t.Errorf("expected no Content-Type for none mode, got %q", receivedContentType)
	}
}

func TestExecute_BodyRaw(t *testing.T) {
	cases := []struct {
		name                string
		rawType             string
		payload             string
		expectedContentType string
	}{
		{
			name:                "JSON",
			rawType:             RawTypeJSON,
			payload:             `{"name":"monkey","active":true}`,
			expectedContentType: "application/json",
		},
		{
			name:                "Text",
			rawType:             RawTypeText,
			payload:             "hello plain text",
			expectedContentType: "text/plain",
		},
		{
			name:                "DefaultEmptyRawTypeToText",
			rawType:             "",
			payload:             "default text",
			expectedContentType: "text/plain",
		},
		{
			name:                "XML",
			rawType:             RawTypeXML,
			payload:             `<note><to>Alice</to></note>`,
			expectedContentType: "application/xml",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var receivedBody string
			var receivedContentType string

			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				b, _ := io.ReadAll(r.Body)
				receivedBody = string(b)
				receivedContentType = r.Header.Get("Content-Type")
				w.WriteHeader(http.StatusOK)
			}))
			defer server.Close()

			client := NewClient(5 * time.Second)
			_, err := client.Execute(context.Background(), Request{
				Method: http.MethodPost,
				URL:    server.URL,
				Body: Body{
					Mode:    BodyModeRaw,
					RawType: tc.rawType,
					Raw:     tc.payload,
				},
			})
			if err != nil {
				t.Fatalf("expected no error, got %v", err)
			}
			if receivedBody != tc.payload {
				t.Errorf("expected body %q, got %q", tc.payload, receivedBody)
			}
			if receivedContentType != tc.expectedContentType {
				t.Errorf("expected Content-Type %q, got %q", tc.expectedContentType, receivedContentType)
			}
		})
	}
}

func TestExecute_BodyFormURLEncoded(t *testing.T) {
	var receivedBody string
	var receivedContentType string

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		receivedBody = string(b)
		receivedContentType = r.Header.Get("Content-Type")
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	client := NewClient(5 * time.Second)
	_, err := client.Execute(context.Background(), Request{
		Method: http.MethodPost,
		URL:    server.URL,
		Body: Body{
			Mode: BodyModeFormURLEncoded,
			FormFields: []KeyValue{
				{Key: "name", Value: "Ada Lovelace", Enabled: true},
				{Key: "tag", Value: "one", Enabled: true},
				{Key: "tag", Value: "two", Enabled: true},
				{Key: "empty", Value: "", Enabled: true},
				{Key: "disabled", Value: "skip", Enabled: false},
				{Key: "   ", Value: "blank-key", Enabled: true},
			},
		},
	})
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if receivedContentType != "application/x-www-form-urlencoded" {
		t.Errorf("expected Content-Type %q, got %q", "application/x-www-form-urlencoded", receivedContentType)
	}

	parsed, err := url.ParseQuery(receivedBody)
	if err != nil {
		t.Fatalf("failed to parse encoded form body %q: %v", receivedBody, err)
	}
	expected := url.Values{
		"name":  {"Ada Lovelace"},
		"tag":   {"one", "two"},
		"empty": {""},
	}
	if !reflect.DeepEqual(parsed, expected) {
		t.Errorf("expected form values %v, got %v", expected, parsed)
	}
}

func TestExecute_BodyContentTypePrecedence(t *testing.T) {
	t.Run("manual Content-Type overrides raw default (case-insensitive)", func(t *testing.T) {
		var receivedContentType string
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			receivedContentType = r.Header.Get("Content-Type")
			w.WriteHeader(http.StatusOK)
		}))
		defer server.Close()

		client := NewClient(5 * time.Second)
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodPost,
			URL:    server.URL,
			Headers: []KeyValue{
				{Key: "content-type", Value: "application/vnd.api+json; charset=utf-8", Enabled: true},
			},
			Body: Body{
				Mode:    BodyModeRaw,
				RawType: RawTypeJSON,
				Raw:     `{"ok":true}`,
			},
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if receivedContentType != "application/vnd.api+json; charset=utf-8" {
			t.Errorf("expected manual Content-Type, got %q", receivedContentType)
		}
	})

	t.Run("manual Content-Type overrides form-urlencoded default", func(t *testing.T) {
		var receivedContentType string
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			receivedContentType = r.Header.Get("Content-Type")
			w.WriteHeader(http.StatusOK)
		}))
		defer server.Close()

		client := NewClient(5 * time.Second)
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodPost,
			URL:    server.URL,
			Headers: []KeyValue{
				{Key: "Content-Type", Value: "application/x-www-form-urlencoded; charset=utf-8", Enabled: true},
			},
			Body: Body{
				Mode: BodyModeFormURLEncoded,
				FormFields: []KeyValue{
					{Key: "a", Value: "1", Enabled: true},
				},
			},
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if receivedContentType != "application/x-www-form-urlencoded; charset=utf-8" {
			t.Errorf("expected manual Content-Type, got %q", receivedContentType)
		}
	})

	t.Run("disabled manual Content-Type does not override auto Content-Type", func(t *testing.T) {
		var receivedContentType string
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			receivedContentType = r.Header.Get("Content-Type")
			w.WriteHeader(http.StatusOK)
		}))
		defer server.Close()

		client := NewClient(5 * time.Second)
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodPost,
			URL:    server.URL,
			Headers: []KeyValue{
				{Key: "Content-Type", Value: "text/custom", Enabled: false},
			},
			Body: Body{
				Mode:    BodyModeRaw,
				RawType: RawTypeJSON,
				Raw:     `{"ok":true}`,
			},
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if receivedContentType != "application/json" {
			t.Errorf("expected automatic Content-Type %q, got %q", "application/json", receivedContentType)
		}
	})

	t.Run("disabled manual Content-Type does not override multipart auto Content-Type", func(t *testing.T) {
		var receivedContentType string
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			receivedContentType = r.Header.Get("Content-Type")
			w.WriteHeader(http.StatusOK)
		}))
		defer server.Close()

		client := NewClient(5 * time.Second)
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodPost,
			URL:    server.URL,
			Headers: []KeyValue{
				{Key: "Content-Type", Value: "multipart/mixed", Enabled: false},
			},
			Body: Body{
				Mode: BodyModeMultipart,
				MultipartFields: []MultipartField{
					{Key: "note", Type: MultipartFieldTypeText, Value: "hello", Enabled: true},
				},
			},
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		mediaType, params, err := mime.ParseMediaType(receivedContentType)
		if err != nil {
			t.Fatalf("failed to parse Content-Type %q: %v", receivedContentType, err)
		}
		if mediaType != "multipart/form-data" || params["boundary"] == "" {
			t.Errorf("expected multipart/form-data with boundary, got %q", receivedContentType)
		}
	})

	t.Run("manual Content-Type overrides multipart auto Content-Type", func(t *testing.T) {
		var receivedContentType string
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			receivedContentType = r.Header.Get("Content-Type")
			w.WriteHeader(http.StatusOK)
		}))
		defer server.Close()

		client := NewClient(5 * time.Second)
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodPost,
			URL:    server.URL,
			Headers: []KeyValue{
				{Key: "Content-Type", Value: "multipart/mixed; boundary=custom", Enabled: true},
			},
			Body: Body{
				Mode: BodyModeMultipart,
				MultipartFields: []MultipartField{
					{Key: "note", Type: MultipartFieldTypeText, Value: "hello", Enabled: true},
				},
			},
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if receivedContentType != "multipart/mixed; boundary=custom" {
			t.Errorf("expected manual Content-Type, got %q", receivedContentType)
		}
	})
}

func TestExecute_BodyMultipart(t *testing.T) {
	tmpDir := t.TempDir()

	notesPath := filepath.Join(tmpDir, "notes.txt")
	notesContent := []byte("hello multipart file\nline 2")
	if err := os.WriteFile(notesPath, notesContent, 0o600); err != nil {
		t.Fatalf("failed to create temp text file: %v", err)
	}

	binaryPath := filepath.Join(tmpDir, "avatar.bin")
	binaryContent := []byte{0x00, 0x01, 0x02, 0xFF, 0xFE, 0x10}
	if err := os.WriteFile(binaryPath, binaryContent, 0o600); err != nil {
		t.Fatalf("failed to create temp binary file: %v", err)
	}

	missingPath := filepath.Join(tmpDir, "does-not-exist.txt")

	type receivedFile struct {
		filename string
		content  []byte
	}
	var receivedContentType string
	var receivedValues map[string][]string
	receivedFiles := make(map[string][]receivedFile)
	var parseErr error

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		receivedContentType = r.Header.Get("Content-Type")
		if err := r.ParseMultipartForm(10 << 20); err != nil {
			parseErr = err
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		receivedValues = r.MultipartForm.Value
		for fieldName, headers := range r.MultipartForm.File {
			for _, fh := range headers {
				f, err := fh.Open()
				if err != nil {
					parseErr = err
					w.WriteHeader(http.StatusInternalServerError)
					return
				}
				data, readErr := io.ReadAll(f)
				_ = f.Close()
				if readErr != nil {
					parseErr = readErr
					w.WriteHeader(http.StatusInternalServerError)
					return
				}
				receivedFiles[fieldName] = append(receivedFiles[fieldName], receivedFile{
					filename: fh.Filename,
					content:  data,
				})
			}
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	client := NewClient(5 * time.Second)
	_, err := client.Execute(context.Background(), Request{
		Method: http.MethodPost,
		URL:    server.URL,
		Body: Body{
			Mode: BodyModeMultipart,
			MultipartFields: []MultipartField{
				{Key: "title", Type: MultipartFieldTypeText, Value: "Upload test", Enabled: true},
				{Key: "description", Type: "", Value: "", Enabled: true},
				{Key: "tag", Type: MultipartFieldTypeText, Value: "v1", Enabled: true},
				{Key: "tag", Type: MultipartFieldTypeText, Value: "v2", Enabled: true},
				{Key: "document", Type: MultipartFieldTypeFile, Value: notesPath, Enabled: true},
				{Key: "attachment", Type: MultipartFieldTypeFile, Value: binaryPath, Enabled: true},
				{Key: "ignored_text", Type: MultipartFieldTypeText, Value: "skip-me", Enabled: false},
				{Key: "ignored_file", Type: MultipartFieldTypeFile, Value: missingPath, Enabled: false},
				{Key: "   ", Type: MultipartFieldTypeText, Value: "blank-key", Enabled: true},
			},
		},
	})
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if parseErr != nil {
		t.Fatalf("server failed to parse multipart form: %v", parseErr)
	}

	mediaType, params, err := mime.ParseMediaType(receivedContentType)
	if err != nil {
		t.Fatalf("failed to parse Content-Type %q: %v", receivedContentType, err)
	}
	if mediaType != "multipart/form-data" {
		t.Errorf("expected media type %q, got %q", "multipart/form-data", mediaType)
	}
	if params["boundary"] == "" {
		t.Errorf("expected non-empty multipart boundary in %q", receivedContentType)
	}

	expectedValues := map[string][]string{
		"title":       {"Upload test"},
		"description": {""},
		"tag":         {"v1", "v2"},
	}
	if !reflect.DeepEqual(receivedValues, expectedValues) {
		t.Errorf("expected text fields %v, got %v", expectedValues, receivedValues)
	}

	if len(receivedFiles) != 2 {
		t.Fatalf("expected 2 file fields, got %d (%+v)", len(receivedFiles), receivedFiles)
	}

	docFiles := receivedFiles["document"]
	if len(docFiles) != 1 || docFiles[0].filename != "notes.txt" || !bytes.Equal(docFiles[0].content, notesContent) {
		t.Errorf("unexpected document file payload: %+v", docFiles)
	}

	binFiles := receivedFiles["attachment"]
	if len(binFiles) != 1 || binFiles[0].filename != "avatar.bin" || !bytes.Equal(binFiles[0].content, binaryContent) {
		t.Errorf("unexpected attachment file payload: %+v", binFiles)
	}
}

func TestExecute_BodyMultipart_Errors(t *testing.T) {
	client := NewClient(5 * time.Second)
	tmpDir := t.TempDir()

	t.Run("missing file", func(t *testing.T) {
		missingPath := filepath.Join(tmpDir, "missing.png")
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodPost,
			URL:    "https://example.com/upload",
			Body: Body{
				Mode: BodyModeMultipart,
				MultipartFields: []MultipartField{
					{Key: "avatar", Type: MultipartFieldTypeFile, Value: missingPath, Enabled: true},
				},
			},
		})
		if err == nil {
			t.Fatal("expected error for missing file, got nil")
		}
		if !errors.Is(err, os.ErrNotExist) {
			t.Errorf("expected error to wrap os.ErrNotExist, got %v", err)
		}
		if !strings.Contains(err.Error(), "avatar") || !strings.Contains(err.Error(), missingPath) {
			t.Errorf("expected error to mention field name and path, got %q", err.Error())
		}
	})

	t.Run("empty file path", func(t *testing.T) {
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodPost,
			URL:    "https://example.com/upload",
			Body: Body{
				Mode: BodyModeMultipart,
				MultipartFields: []MultipartField{
					{Key: "avatar", Type: MultipartFieldTypeFile, Value: "   ", Enabled: true},
				},
			},
		})
		if err == nil {
			t.Fatal("expected error for empty file path, got nil")
		}
		if !strings.Contains(err.Error(), "avatar") || !strings.Contains(err.Error(), "no file selected") {
			t.Errorf("expected clear empty-file error, got %q", err.Error())
		}
	})

	t.Run("directory path instead of file", func(t *testing.T) {
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodPost,
			URL:    "https://example.com/upload",
			Body: Body{
				Mode: BodyModeMultipart,
				MultipartFields: []MultipartField{
					{Key: "bundle", Type: MultipartFieldTypeFile, Value: tmpDir, Enabled: true},
				},
			},
		})
		if err == nil {
			t.Fatal("expected error when file path is a directory, got nil")
		}
		if !strings.Contains(err.Error(), "bundle") || !strings.Contains(err.Error(), "is a directory") {
			t.Errorf("expected directory error, got %q", err.Error())
		}
	})

	t.Run("unsupported field type", func(t *testing.T) {
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodPost,
			URL:    "https://example.com/upload",
			Body: Body{
				Mode: BodyModeMultipart,
				MultipartFields: []MultipartField{
					{Key: "payload", Type: "binary", Value: "abc", Enabled: true},
				},
			},
		})
		if err == nil {
			t.Fatal("expected error for unsupported multipart field type, got nil")
		}
		if !strings.Contains(err.Error(), "unsupported field type") {
			t.Errorf("expected unsupported field type error, got %q", err.Error())
		}
	})
}

func TestExecute_InvalidBodyConfig(t *testing.T) {
	client := NewClient(5 * time.Second)

	t.Run("unsupported body mode", func(t *testing.T) {
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodPost,
			URL:    "https://example.com",
			Body:   Body{Mode: "graphql"},
		})
		if err == nil {
			t.Fatal("expected error for unsupported body mode, got nil")
		}
		if !strings.Contains(err.Error(), "unsupported body mode") {
			t.Errorf("expected unsupported body mode error, got %q", err.Error())
		}
	})

	t.Run("unsupported raw type", func(t *testing.T) {
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodPost,
			URL:    "https://example.com",
			Body: Body{
				Mode:    BodyModeRaw,
				RawType: "yaml",
				Raw:     "a: 1",
			},
		})
		if err == nil {
			t.Fatal("expected error for unsupported raw type, got nil")
		}
		if !strings.Contains(err.Error(), "unsupported raw body type") {
			t.Errorf("expected unsupported raw body type error, got %q", err.Error())
		}
	})
}

func TestExecute_AuthNone(t *testing.T) {
	cases := []struct {
		name string
		auth Auth
	}{
		{
			name: "empty auth type",
			auth: Auth{
				Username: "alice",
				Password: "secret",
				Token:    "ignored-token",
			},
		},
		{
			name: "explicit none auth type",
			auth: Auth{
				Type:     AuthTypeNone,
				Username: "alice",
				Password: "secret",
				Token:    "ignored-token",
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var receivedAuthValues []string
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				receivedAuthValues = r.Header.Values("Authorization")
				w.WriteHeader(http.StatusOK)
			}))
			defer server.Close()

			client := NewClient(5 * time.Second)
			_, err := client.Execute(context.Background(), Request{
				Method: http.MethodGet,
				URL:    server.URL,
				Auth:   tc.auth,
			})
			if err != nil {
				t.Fatalf("expected no error, got %v", err)
			}
			if len(receivedAuthValues) != 0 {
				t.Errorf("expected no Authorization header, got %v", receivedAuthValues)
			}
		})
	}
}

func TestExecute_AuthBasic(t *testing.T) {
	cases := []struct {
		name     string
		username string
		password string
	}{
		{
			name:     "username and password",
			username: "alice",
			password: "s3cr3t:password!",
		},
		{
			name:     "username with empty password",
			username: "api-key-only",
			password: "",
		},
		{
			name:     "empty username and password",
			username: "",
			password: "",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var gotUser, gotPass string
			var gotOK bool
			var rawHeader string

			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				gotUser, gotPass, gotOK = r.BasicAuth()
				rawHeader = r.Header.Get("Authorization")
				w.WriteHeader(http.StatusOK)
			}))
			defer server.Close()

			client := NewClient(5 * time.Second)
			_, err := client.Execute(context.Background(), Request{
				Method: http.MethodGet,
				URL:    server.URL,
				Auth: Auth{
					Type:     AuthTypeBasic,
					Username: tc.username,
					Password: tc.password,
				},
			})
			if err != nil {
				t.Fatalf("expected no error, got %v", err)
			}
			if !gotOK {
				t.Fatalf("expected valid Basic Auth header, got %q", rawHeader)
			}
			if gotUser != tc.username || gotPass != tc.password {
				t.Errorf("expected basic auth (%q, %q), got (%q, %q)", tc.username, tc.password, gotUser, gotPass)
			}
		})
	}
}

func TestExecute_AuthBearer(t *testing.T) {
	t.Run("sends trimmed bearer token", func(t *testing.T) {
		var receivedAuth string
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			receivedAuth = r.Header.Get("Authorization")
			w.WriteHeader(http.StatusOK)
		}))
		defer server.Close()

		client := NewClient(5 * time.Second)
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodGet,
			URL:    server.URL,
			Auth: Auth{
				Type:  AuthTypeBearer,
				Token: "  my-jwt-token.123  ",
			},
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if receivedAuth != "Bearer my-jwt-token.123" {
			t.Errorf("expected Authorization %q, got %q", "Bearer my-jwt-token.123", receivedAuth)
		}
	})

	t.Run("omits header when bearer token is empty or whitespace", func(t *testing.T) {
		var receivedAuthValues []string
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			receivedAuthValues = r.Header.Values("Authorization")
			w.WriteHeader(http.StatusOK)
		}))
		defer server.Close()

		client := NewClient(5 * time.Second)
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodGet,
			URL:    server.URL,
			Auth: Auth{
				Type:  AuthTypeBearer,
				Token: "   ",
			},
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if len(receivedAuthValues) != 0 {
			t.Errorf("expected no Authorization header for empty bearer token, got %v", receivedAuthValues)
		}
	})
}

func TestExecute_AuthPrecedence(t *testing.T) {
	t.Run("enabled manual Authorization header overrides Basic Auth (case-insensitive)", func(t *testing.T) {
		var receivedAuthValues []string
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			receivedAuthValues = r.Header.Values("Authorization")
			w.WriteHeader(http.StatusOK)
		}))
		defer server.Close()

		client := NewClient(5 * time.Second)
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodGet,
			URL:    server.URL,
			Headers: []KeyValue{
				{Key: "authorization", Value: "Custom manual-token", Enabled: true},
			},
			Auth: Auth{
				Type:     AuthTypeBasic,
				Username: "alice",
				Password: "secret",
			},
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if !reflect.DeepEqual(receivedAuthValues, []string{"Custom manual-token"}) {
			t.Errorf("expected manual Authorization header to win, got %v", receivedAuthValues)
		}
	})

	t.Run("enabled manual Authorization header overrides Bearer Auth", func(t *testing.T) {
		var receivedAuthValues []string
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			receivedAuthValues = r.Header.Values("Authorization")
			w.WriteHeader(http.StatusOK)
		}))
		defer server.Close()

		client := NewClient(5 * time.Second)
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodGet,
			URL:    server.URL,
			Headers: []KeyValue{
				{Key: "Authorization", Value: "Bearer manual-override", Enabled: true},
			},
			Auth: Auth{
				Type:  AuthTypeBearer,
				Token: "auth-tab-token",
			},
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if !reflect.DeepEqual(receivedAuthValues, []string{"Bearer manual-override"}) {
			t.Errorf("expected manual Authorization header to win, got %v", receivedAuthValues)
		}
	})

	t.Run("disabled manual Authorization header does not suppress Auth tab", func(t *testing.T) {
		var receivedAuthValues []string
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			receivedAuthValues = r.Header.Values("Authorization")
			w.WriteHeader(http.StatusOK)
		}))
		defer server.Close()

		client := NewClient(5 * time.Second)
		_, err := client.Execute(context.Background(), Request{
			Method: http.MethodGet,
			URL:    server.URL,
			Headers: []KeyValue{
				{Key: "Authorization", Value: "Bearer disabled-token", Enabled: false},
			},
			Auth: Auth{
				Type:  AuthTypeBearer,
				Token: "active-token",
			},
		})
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if !reflect.DeepEqual(receivedAuthValues, []string{"Bearer active-token"}) {
			t.Errorf("expected Auth tab Bearer header, got %v", receivedAuthValues)
		}
	})
}

func TestExecute_InvalidAuthConfig(t *testing.T) {
	client := NewClient(5 * time.Second)

	_, err := client.Execute(context.Background(), Request{
		Method: http.MethodGet,
		URL:    "https://example.com",
		Auth:   Auth{Type: "oauth2"},
	})
	if err == nil {
		t.Fatal("expected error for unsupported auth type, got nil")
	}
	if !strings.Contains(err.Error(), "unsupported auth type") {
		t.Errorf("expected unsupported auth type error, got %q", err.Error())
	}
}
