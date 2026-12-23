package httpclient

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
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
