package services

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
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
