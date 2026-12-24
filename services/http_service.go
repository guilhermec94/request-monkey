package services

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"

	"github.com/guilhermec94/request-monkey/internal/httpclient"
	"github.com/guilhermec94/request-monkey/internal/storage"
)

// HTTPService is a thin Wails v3 service adapter over internal/httpclient.
type HTTPService struct {
	client    *httpclient.Client
	workspace *WorkspaceService

	mu           sync.Mutex
	activeID     uint64
	activeCancel context.CancelFunc
}

// NewHTTPService creates an HTTPService backed by the provided client.
// If client is nil, a default client using httpclient.DefaultTimeout is created.
func NewHTTPService(client *httpclient.Client) *HTTPService {
	return NewHTTPServiceWithWorkspace(client, nil)
}

// NewHTTPServiceWithWorkspace creates an HTTPService backed by the provided client
// and WorkspaceService for resolving active environment variables before sending.
func NewHTTPServiceWithWorkspace(client *httpclient.Client, workspace *WorkspaceService) *HTTPService {
	if client == nil {
		client = httpclient.NewClient(httpclient.DefaultTimeout)
	}
	return &HTTPService{
		client:    client,
		workspace: workspace,
	}
}

// SendRequest resolves active environment variables and executes an HTTP request,
// returning its response metadata, headers, body, and any unresolved placeholders.
func (s *HTTPService) SendRequest(ctx context.Context, req HTTPRequest) (HTTPResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	var vars map[string]string
	if s.workspace != nil {
		var err error
		vars, err = s.workspace.activeEnvironmentVariables()
		if err != nil {
			return HTTPResponse{}, err
		}
	}

	clientReq := toClientRequest(req)
	if strings.EqualFold(strings.TrimSpace(clientReq.Auth.Type), storage.AuthTypeInherit) {
		if s.workspace == nil {
			return HTTPResponse{}, errors.New("cannot inherit collection authentication: workspace service is unavailable")
		}
		collectionID := strings.TrimSpace(req.CollectionID)
		if collectionID == "" {
			return HTTPResponse{}, errors.New("cannot inherit authentication: request does not belong to a collection")
		}
		colAuth, err := s.workspace.collectionAuth(collectionID)
		if err != nil {
			return HTTPResponse{}, fmt.Errorf("failed to resolve collection authentication: %w", err)
		}
		clientReq.Auth = httpclient.Auth{
			Type:     colAuth.Type,
			Username: colAuth.Username,
			Password: colAuth.Password,
			Token:    colAuth.Token,
		}
	}

	interpolatedReq, unresolved := httpclient.InterpolateRequest(clientReq, vars)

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

	resp, err := s.client.Execute(reqCtx, interpolatedReq)
	if err != nil {
		if len(unresolved) > 0 && !errors.Is(err, context.Canceled) {
			return HTTPResponse{}, fmt.Errorf("%w (unresolved variables: %s)", err, strings.Join(unresolved, ", "))
		}
		return HTTPResponse{}, err
	}

	return toHTTPResponse(resp, unresolved), nil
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
