package httpclient

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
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
