package httpclient

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// DefaultTimeout is the default timeout applied to outgoing HTTP requests.
const DefaultTimeout = 30 * time.Second

// Request represents an outgoing HTTP request.
type Request struct {
	URL string `json:"url"`
}

// Response represents the completed result of an HTTP request.
type Response struct {
	StatusCode int    `json:"statusCode"`
	StatusText string `json:"statusText"`
	Body       string `json:"body"`
	ElapsedMs  int64  `json:"elapsedMs"`
	SizeBytes  int64  `json:"sizeBytes"`
}

type requestError struct {
	msg string
	err error
}

func (e *requestError) Error() string { return e.msg }
func (e *requestError) Unwrap() error { return e.err }

// Client executes HTTP requests using net/http.
type Client struct {
	httpClient *http.Client
	timeout    time.Duration
}

// NewClient constructs a Client with the given timeout.
// If timeout <= 0, DefaultTimeout is used.
func NewClient(timeout time.Duration) *Client {
	if timeout <= 0 {
		timeout = DefaultTimeout
	}
	return &Client{
		httpClient: &http.Client{},
		timeout:    timeout,
	}
}

// Execute validates and executes a GET request, returning status, body, timing, and size metadata.
func (c *Client) Execute(ctx context.Context, req Request) (Response, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	parsedURL, err := validateURL(req.URL)
	if err != nil {
		return Response{}, err
	}

	reqCtx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()

	httpReq, err := http.NewRequestWithContext(reqCtx, http.MethodGet, parsedURL.String(), nil)
	if err != nil {
		return Response{}, fmt.Errorf("failed to create request: %w", err)
	}

	start := time.Now()
	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return Response{}, c.classifyError(ctx, reqCtx, err, "request failed")
	}
	defer resp.Body.Close()

	bodyBytes, err := io.ReadAll(resp.Body)
	elapsedMs := time.Since(start).Milliseconds()
	if err != nil {
		return Response{}, c.classifyError(ctx, reqCtx, err, "failed to read response body")
	}

	return Response{
		StatusCode: resp.StatusCode,
		StatusText: extractStatusText(resp.StatusCode, resp.Status),
		Body:       string(bodyBytes),
		ElapsedMs:  elapsedMs,
		SizeBytes:  int64(len(bodyBytes)),
	}, nil
}

func validateURL(raw string) (*url.URL, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, errors.New("request URL is required")
	}

	parsed, err := url.Parse(trimmed)
	if err != nil {
		return nil, fmt.Errorf("invalid URL: %w", err)
	}

	scheme := strings.ToLower(parsed.Scheme)
	if scheme == "" {
		return nil, errors.New("invalid URL: missing scheme (expected http:// or https://)")
	}
	if scheme != "http" && scheme != "https" {
		return nil, fmt.Errorf("invalid URL: unsupported scheme %q (expected http or https)", parsed.Scheme)
	}
	if parsed.Host == "" {
		return nil, errors.New("invalid URL: missing host")
	}

	return parsed, nil
}

func (c *Client) classifyError(parentCtx, reqCtx context.Context, err error, prefix string) error {
	if errors.Is(parentCtx.Err(), context.Canceled) || errors.Is(err, context.Canceled) {
		return &requestError{
			msg: "request canceled",
			err: context.Canceled,
		}
	}
	if errors.Is(reqCtx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) {
		return &requestError{
			msg: fmt.Sprintf("request timed out after %s", c.timeout),
			err: context.DeadlineExceeded,
		}
	}
	return fmt.Errorf("%s: %w", prefix, err)
}

func extractStatusText(statusCode int, fullStatus string) string {
	codePrefix := strconv.Itoa(statusCode)
	text := strings.TrimSpace(strings.TrimPrefix(fullStatus, codePrefix))
	if text != "" {
		return text
	}
	return http.StatusText(statusCode)
}
