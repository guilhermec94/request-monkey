package services

import (
	"context"
	"sync"

	"github.com/guilhermec94/request-monkey/internal/httpclient"
)

// KeyValue is a frontend-facing key-value entry for query params or request headers.
type KeyValue struct {
	Key     string `json:"key"`
	Value   string `json:"value"`
	Enabled bool   `json:"enabled"`
}

// HTTPHeader is a frontend-facing response header entry.
type HTTPHeader struct {
	Key   string `json:"key"`
	Value string `json:"value"`
}

// MultipartField is a frontend-facing multipart/form-data text or file entry.
// For file entries, Value stores the local file path.
type MultipartField struct {
	Key     string `json:"key"`
	Type    string `json:"type"`
	Value   string `json:"value"`
	Enabled bool   `json:"enabled"`
}

// HTTPBody is the frontend-facing request body configuration.
type HTTPBody struct {
	Mode            string           `json:"mode"`
	RawType         string           `json:"rawType"`
	Raw             string           `json:"raw"`
	FormFields      []KeyValue       `json:"formFields"`
	MultipartFields []MultipartField `json:"multipartFields"`
}

// HTTPAuth is the frontend-facing request authentication configuration.
type HTTPAuth struct {
	Type     string `json:"type"`
	Username string `json:"username"`
	Password string `json:"password"`
	Token    string `json:"token"`
}

// HTTPRequest is the frontend-facing payload for executing an HTTP request.
type HTTPRequest struct {
	Method  string     `json:"method"`
	URL     string     `json:"url"`
	Params  []KeyValue `json:"params"`
	Headers []KeyValue `json:"headers"`
	Body    HTTPBody   `json:"body"`
	Auth    HTTPAuth   `json:"auth"`
}

// HTTPResponse is the frontend-facing result of an HTTP request.
type HTTPResponse struct {
	StatusCode int          `json:"statusCode"`
	StatusText string       `json:"statusText"`
	Headers    []HTTPHeader `json:"headers"`
	Body       string       `json:"body"`
	ElapsedMs  int64        `json:"elapsedMs"`
	SizeBytes  int64        `json:"sizeBytes"`
}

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

	resp, err := s.client.Execute(reqCtx, httpclient.Request{
		Method:      req.Method,
		URL:         req.URL,
		QueryParams: toClientKeyValues(req.Params),
		Headers:     toClientKeyValues(req.Headers),
		Body: httpclient.Body{
			Mode:            req.Body.Mode,
			RawType:         req.Body.RawType,
			Raw:             req.Body.Raw,
			FormFields:      toClientKeyValues(req.Body.FormFields),
			MultipartFields: toClientMultipartFields(req.Body.MultipartFields),
		},
		Auth: httpclient.Auth{
			Type:     req.Auth.Type,
			Username: req.Auth.Username,
			Password: req.Auth.Password,
			Token:    req.Auth.Token,
		},
	})
	if err != nil {
		return HTTPResponse{}, err
	}

	headers := make([]HTTPHeader, len(resp.Headers))
	for i, h := range resp.Headers {
		headers[i] = HTTPHeader{
			Key:   h.Key,
			Value: h.Value,
		}
	}

	return HTTPResponse{
		StatusCode: resp.StatusCode,
		StatusText: resp.StatusText,
		Headers:    headers,
		Body:       resp.Body,
		ElapsedMs:  resp.ElapsedMs,
		SizeBytes:  resp.SizeBytes,
	}, nil
}

func toClientKeyValues(items []KeyValue) []httpclient.KeyValue {
	if len(items) == 0 {
		return nil
	}
	result := make([]httpclient.KeyValue, len(items))
	for i, item := range items {
		result[i] = httpclient.KeyValue{
			Key:     item.Key,
			Value:   item.Value,
			Enabled: item.Enabled,
		}
	}
	return result
}

func toClientMultipartFields(items []MultipartField) []httpclient.MultipartField {
	if len(items) == 0 {
		return nil
	}
	result := make([]httpclient.MultipartField, len(items))
	for i, item := range items {
		result[i] = httpclient.MultipartField{
			Key:     item.Key,
			Type:    item.Type,
			Value:   item.Value,
			Enabled: item.Enabled,
		}
	}
	return result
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
