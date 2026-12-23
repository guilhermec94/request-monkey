package httpclient

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
)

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

// Execute validates and executes an HTTP request, returning status, headers, body, timing, and size metadata.
func (c *Client) Execute(ctx context.Context, req Request) (Response, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	method, err := validateMethod(req.Method)
	if err != nil {
		return Response{}, err
	}

	parsedURL, err := validateURL(req.URL)
	if err != nil {
		return Response{}, err
	}

	if err := applyQueryParams(parsedURL, req.QueryParams); err != nil {
		return Response{}, err
	}

	bodyReader, defaultContentType, err := prepareBody(req.Body)
	if err != nil {
		return Response{}, err
	}

	if err := validateAuth(req.Auth); err != nil {
		return Response{}, err
	}

	reqCtx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()

	httpReq, err := http.NewRequestWithContext(reqCtx, method, parsedURL.String(), bodyReader)
	if err != nil {
		return Response{}, fmt.Errorf("failed to create request: %w", err)
	}

	applyHeaders(httpReq, req.Headers)
	if defaultContentType != "" && len(httpReq.Header.Values("Content-Type")) == 0 {
		httpReq.Header.Set("Content-Type", defaultContentType)
	}
	applyAuth(httpReq, req.Auth)

	start := time.Now()
	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return Response{}, c.classifyError(ctx, reqCtx, err, "request failed")
	}
	defer func() {
		_ = resp.Body.Close()
	}()

	bodyBytes, err := io.ReadAll(resp.Body)
	elapsedMs := time.Since(start).Milliseconds()
	if err != nil {
		return Response{}, c.classifyError(ctx, reqCtx, err, "failed to read response body")
	}

	return Response{
		StatusCode: resp.StatusCode,
		StatusText: extractStatusText(resp.StatusCode, resp.Status),
		Headers:    extractHeaders(resp.Header),
		Body:       string(bodyBytes),
		ElapsedMs:  elapsedMs,
		SizeBytes:  int64(len(bodyBytes)),
	}, nil
}

func extractHeaders(header http.Header) []Header {
	if len(header) == 0 {
		return make([]Header, 0)
	}

	keys := make([]string, 0, len(header))
	total := 0
	for k, vals := range header {
		keys = append(keys, k)
		total += len(vals)
	}

	sort.Slice(keys, func(i, j int) bool {
		li := strings.ToLower(keys[i])
		lj := strings.ToLower(keys[j])
		if li != lj {
			return li < lj
		}
		return keys[i] < keys[j]
	})

	result := make([]Header, 0, total)
	for _, k := range keys {
		for _, v := range header[k] {
			result = append(result, Header{
				Key:   k,
				Value: v,
			})
		}
	}
	return result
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
