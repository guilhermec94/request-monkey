package services

import (
	"context"
	"sync"

	"github.com/guilhermec94/request-monkey/internal/httpclient"
)

// HTTPService is a thin Wails v3 service adapter over internal/httpclient.
type HTTPService struct {
	client *httpclient.Client

	mu           sync.Mutex
	activeID     uint64
	activeCancel context.CancelFunc
}

// NewHTTPService creates an HTTPService backed by the provided client.
// If client is nil, a default client using httpclient.DefaultTimeout is created.
func NewHTTPService(client *httpclient.Client) *HTTPService {
	if client == nil {
		client = httpclient.NewClient(httpclient.DefaultTimeout)
	}
	return &HTTPService{
		client: client,
	}
}

// SendRequest executes an HTTP request and returns its response metadata, headers, and body.
func (s *HTTPService) SendRequest(ctx context.Context, req HTTPRequest) (HTTPResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	reqCtx, cancel := context.WithCancel(ctx)

	s.mu.Lock()
	if s.activeCancel != nil {
		s.activeCancel()
	}
	s.activeID++
	callID := s.activeID
	s.activeCancel = cancel
	s.mu.Unlock()

	defer func() {
		cancel()
		s.mu.Lock()
		if s.activeID == callID {
			s.activeCancel = nil
		}
		s.mu.Unlock()
	}()

	resp, err := s.client.Execute(reqCtx, toClientRequest(req))
	if err != nil {
		return HTTPResponse{}, err
	}

	return toHTTPResponse(resp), nil
}

// CancelRequest aborts the currently in-flight HTTP request, if any.
// Returns true if an active request was canceled.
func (s *HTTPService) CancelRequest() bool {
	s.mu.Lock()
	cancel := s.activeCancel
	s.activeCancel = nil
	s.mu.Unlock()

	if cancel == nil {
		return false
	}
	cancel()
	return true
}
