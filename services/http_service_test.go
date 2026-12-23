package services

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/guilhermec94/request-monkey/internal/httpclient"
)

func TestHTTPService_SendRequest(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("pong"))
	}))
	defer server.Close()

	svc := NewHTTPService(httpclient.NewClient(5 * time.Second))
	resp, err := svc.SendRequest(context.Background(), HTTPRequest{URL: server.URL})
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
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
