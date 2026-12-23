package services

import "github.com/guilhermec94/request-monkey/internal/httpclient"

func toClientRequest(req HTTPRequest) httpclient.Request {
	return httpclient.Request{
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
	}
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

func toHTTPResponse(resp httpclient.Response, unresolved []string) HTTPResponse {
	headers := make([]HTTPHeader, len(resp.Headers))
	for i, h := range resp.Headers {
		headers[i] = HTTPHeader{
			Key:   h.Key,
			Value: h.Value,
		}
	}

	unresolvedCopy := make([]string, len(unresolved))
	copy(unresolvedCopy, unresolved)

	return HTTPResponse{
		StatusCode:          resp.StatusCode,
		StatusText:          resp.StatusText,
		Headers:             headers,
		Body:                resp.Body,
		ElapsedMs:           resp.ElapsedMs,
		SizeBytes:           resp.SizeBytes,
		UnresolvedVariables: unresolvedCopy,
	}
}
