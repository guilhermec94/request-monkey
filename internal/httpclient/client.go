package httpclient

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

// DefaultTimeout is the default timeout applied to outgoing HTTP requests.
const DefaultTimeout = 30 * time.Second

// Supported request body modes.
const (
	BodyModeNone           = "none"
	BodyModeRaw            = "raw"
	BodyModeFormURLEncoded = "x-www-form-urlencoded"
	BodyModeMultipart      = "multipart/form-data"
)

// Supported raw request body formats.
const (
	RawTypeJSON = "json"
	RawTypeText = "text"
	RawTypeXML  = "xml"
)

// Supported multipart form field types.
const (
	MultipartFieldTypeText = "text"
	MultipartFieldTypeFile = "file"
)

// Supported authentication types.
const (
	AuthTypeNone   = "none"
	AuthTypeBasic  = "basic"
	AuthTypeBearer = "bearer"
)

// Auth represents the request authentication configuration.
type Auth struct {
	Type     string `json:"type"`
	Username string `json:"username"`
	Password string `json:"password"`
	Token    string `json:"token"`
}

// KeyValue represents a configurable key-value entry such as a query parameter,
// request header, or URL-encoded form field.
type KeyValue struct {
	Key     string `json:"key"`
	Value   string `json:"value"`
	Enabled bool   `json:"enabled"`
}

// MultipartField represents a single text or file entry in a multipart/form-data body.
// For file entries, Value stores the local file path.
type MultipartField struct {
	Key     string `json:"key"`
	Type    string `json:"type"`
	Value   string `json:"value"`
	Enabled bool   `json:"enabled"`
}

// Body represents the request body configuration and payload.
type Body struct {
	Mode            string           `json:"mode"`
	RawType         string           `json:"rawType"`
	Raw             string           `json:"raw"`
	FormFields      []KeyValue       `json:"formFields"`
	MultipartFields []MultipartField `json:"multipartFields"`
}

// Header represents a single response header name/value pair.
type Header struct {
	Key   string `json:"key"`
	Value string `json:"value"`
}

// Request represents an outgoing HTTP request.
type Request struct {
	Method      string     `json:"method"`
	URL         string     `json:"url"`
	QueryParams []KeyValue `json:"queryParams"`
	Headers     []KeyValue `json:"headers"`
	Body        Body       `json:"body"`
	Auth        Auth       `json:"auth"`
}

// Response represents the completed result of an HTTP request.
type Response struct {
	StatusCode int      `json:"statusCode"`
	StatusText string   `json:"statusText"`
	Headers    []Header `json:"headers"`
	Body       string   `json:"body"`
	ElapsedMs  int64    `json:"elapsedMs"`
	SizeBytes  int64    `json:"sizeBytes"`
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
	defer resp.Body.Close()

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

func validateMethod(raw string) (string, error) {
	method := strings.ToUpper(strings.TrimSpace(raw))
	if method == "" {
		return http.MethodGet, nil
	}

	switch method {
	case http.MethodGet,
		http.MethodPost,
		http.MethodPut,
		http.MethodPatch,
		http.MethodDelete,
		http.MethodHead,
		http.MethodOptions:
		return method, nil
	default:
		return "", fmt.Errorf("unsupported HTTP method %q", raw)
	}
}

func applyQueryParams(parsedURL *url.URL, params []KeyValue) error {
	hasEnabled := false
	for _, p := range params {
		if p.Enabled && strings.TrimSpace(p.Key) != "" {
			hasEnabled = true
			break
		}
	}
	if !hasEnabled {
		return nil
	}

	query, err := url.ParseQuery(parsedURL.RawQuery)
	if err != nil {
		return fmt.Errorf("invalid URL query string: %w", err)
	}

	for _, p := range params {
		if !p.Enabled {
			continue
		}
		key := strings.TrimSpace(p.Key)
		if key == "" {
			continue
		}
		query.Add(key, p.Value)
	}

	parsedURL.RawQuery = query.Encode()
	return nil
}

func applyHeaders(httpReq *http.Request, headers []KeyValue) {
	for _, h := range headers {
		if !h.Enabled {
			continue
		}
		key := strings.TrimSpace(h.Key)
		if key == "" {
			continue
		}
		if strings.EqualFold(key, "Host") {
			httpReq.Host = h.Value
			continue
		}
		httpReq.Header.Add(key, h.Value)
	}
}

func validateAuth(auth Auth) error {
	authType := strings.ToLower(strings.TrimSpace(auth.Type))
	switch authType {
	case "", AuthTypeNone, AuthTypeBasic, AuthTypeBearer:
		return nil
	default:
		return fmt.Errorf("unsupported auth type %q", auth.Type)
	}
}

func applyAuth(httpReq *http.Request, auth Auth) {
	if len(httpReq.Header.Values("Authorization")) > 0 {
		return
	}

	authType := strings.ToLower(strings.TrimSpace(auth.Type))
	switch authType {
	case "", AuthTypeNone:
		return
	case AuthTypeBasic:
		httpReq.SetBasicAuth(auth.Username, auth.Password)
	case AuthTypeBearer:
		token := strings.TrimSpace(auth.Token)
		if token == "" {
			return
		}
		httpReq.Header.Set("Authorization", "Bearer "+token)
	}
}

func prepareBody(body Body) (io.Reader, string, error) {
	mode := strings.ToLower(strings.TrimSpace(body.Mode))
	switch mode {
	case "", BodyModeNone:
		return nil, "", nil
	case BodyModeRaw:
		contentType, err := rawContentType(body.RawType)
		if err != nil {
			return nil, "", err
		}
		return strings.NewReader(body.Raw), contentType, nil
	case BodyModeFormURLEncoded:
		values := url.Values{}
		for _, field := range body.FormFields {
			if !field.Enabled {
				continue
			}
			key := strings.TrimSpace(field.Key)
			if key == "" {
				continue
			}
			values.Add(key, field.Value)
		}
		return strings.NewReader(values.Encode()), "application/x-www-form-urlencoded", nil
	case BodyModeMultipart:
		return prepareMultipartBody(body.MultipartFields)
	default:
		return nil, "", fmt.Errorf("unsupported body mode %q", body.Mode)
	}
}

func prepareMultipartBody(fields []MultipartField) (io.Reader, string, error) {
	var buf bytes.Buffer
	writer := multipart.NewWriter(&buf)

	for _, field := range fields {
		if !field.Enabled {
			continue
		}
		key := strings.TrimSpace(field.Key)
		if key == "" {
			continue
		}

		fieldType := strings.ToLower(strings.TrimSpace(field.Type))
		switch fieldType {
		case "", MultipartFieldTypeText:
			if err := writer.WriteField(key, field.Value); err != nil {
				_ = writer.Close()
				return nil, "", fmt.Errorf("multipart field %q: failed to write text field: %w", key, err)
			}
		case MultipartFieldTypeFile:
			if err := writeMultipartFile(writer, key, field.Value); err != nil {
				_ = writer.Close()
				return nil, "", err
			}
		default:
			_ = writer.Close()
			return nil, "", fmt.Errorf("multipart field %q: unsupported field type %q", key, field.Type)
		}
	}

	if err := writer.Close(); err != nil {
		return nil, "", fmt.Errorf("failed to finalize multipart body: %w", err)
	}

	return bytes.NewReader(buf.Bytes()), writer.FormDataContentType(), nil
}

func writeMultipartFile(writer *multipart.Writer, key, rawPath string) error {
	filePath := strings.TrimSpace(rawPath)
	if filePath == "" {
		return fmt.Errorf("multipart file field %q: no file selected", key)
	}

	f, err := os.Open(filePath)
	if err != nil {
		return fmt.Errorf("multipart file field %q: failed to open file %q: %w", key, filePath, err)
	}
	defer f.Close()

	info, err := f.Stat()
	if err != nil {
		return fmt.Errorf("multipart file field %q: failed to inspect file %q: %w", key, filePath, err)
	}
	if info.IsDir() {
		return fmt.Errorf("multipart file field %q: %q is a directory, expected a file", key, filePath)
	}

	part, err := writer.CreateFormFile(key, filepath.Base(filePath))
	if err != nil {
		return fmt.Errorf("multipart file field %q: failed to create form file %q: %w", key, filePath, err)
	}

	if _, err := io.Copy(part, f); err != nil {
		return fmt.Errorf("multipart file field %q: failed to read file %q: %w", key, filePath, err)
	}

	return nil
}

func rawContentType(rawType string) (string, error) {
	normalized := strings.ToLower(strings.TrimSpace(rawType))
	switch normalized {
	case "", RawTypeText:
		return "text/plain", nil
	case RawTypeJSON:
		return "application/json", nil
	case RawTypeXML:
		return "application/xml", nil
	default:
		return "", fmt.Errorf("unsupported raw body type %q", rawType)
	}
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
