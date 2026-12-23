package httpclient

import "time"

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
