package httpclient

import (
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
)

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
