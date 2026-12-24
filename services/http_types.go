package services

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
	Method       string     `json:"method"`
	URL          string     `json:"url"`
	Params       []KeyValue `json:"params"`
	Headers      []KeyValue `json:"headers"`
	Body         HTTPBody   `json:"body"`
	Auth         HTTPAuth   `json:"auth"`
	CollectionID string     `json:"collectionId,omitempty"`
}

// HTTPResponse is the frontend-facing result of an HTTP request.
type HTTPResponse struct {
	StatusCode          int          `json:"statusCode"`
	StatusText          string       `json:"statusText"`
	Headers             []HTTPHeader `json:"headers"`
	Body                string       `json:"body"`
	ElapsedMs           int64        `json:"elapsedMs"`
	SizeBytes           int64        `json:"sizeBytes"`
	UnresolvedVariables []string     `json:"unresolvedVariables"`
}
