package storage

import "errors"

const (
	// SchemaVersion is the current on-disk JSON schema version for collections and environments.
	SchemaVersion = 1
	// ExportSchemaVersion is the current JSON schema version for RequestMonkey export files.
	ExportSchemaVersion = 1
	// CollectionsDirName is the subdirectory inside a workspace where collection JSON files live.
	CollectionsDirName = "collections"
	// EnvironmentsDirName is the subdirectory inside a workspace where environment JSON files live.
	EnvironmentsDirName = "environments"
)

// Export document types supported by RequestMonkey's native export format.
const (
	ExportTypeCollection  = "collection"
	ExportTypeEnvironment = "environment"
	ExportTypeBundle      = "bundle"
)

// Import source formats reported by ImportResult.
const (
	ImportFormatRequestMonkey      = "requestmonkey"
	ImportFormatPostmanV21         = "postman-v2.1"
	ImportFormatPostmanEnvironment = "postman-environment"
)

// Supported authentication types for collections and saved requests.
const (
	AuthTypeNone    = "none"
	AuthTypeBasic   = "basic"
	AuthTypeBearer  = "bearer"
	AuthTypeInherit = "inherit"
)

// Workspace availability statuses returned by GetWorkspaceState and SelectWorkspace.
const (
	WorkspaceStatusReady        = "ready"
	WorkspaceStatusUnconfigured = "unconfigured"
	WorkspaceStatusMissing      = "missing"
)

// Sentinel errors returned by Store operations.
var (
	ErrNoWorkspace              = errors.New("no workspace configured")
	ErrWorkspaceNotFound        = errors.New("workspace folder not found")
	ErrWorkspaceNotDir          = errors.New("workspace path is not a directory")
	ErrCollectionNotFound       = errors.New("collection not found")
	ErrInvalidCollectionName    = errors.New("collection name is required")
	ErrInvalidCollectionID      = errors.New("invalid collection id")
	ErrInvalidAuthType          = errors.New("invalid auth type")
	ErrRequestNotFound          = errors.New("request not found")
	ErrInvalidRequestName       = errors.New("request name is required")
	ErrInvalidRequestID         = errors.New("invalid request id")
	ErrFolderNotFound           = errors.New("folder not found")
	ErrInvalidFolderName        = errors.New("folder name is required")
	ErrInvalidFolderID          = errors.New("invalid folder id")
	ErrEnvironmentNotFound      = errors.New("environment not found")
	ErrInvalidEnvironmentName   = errors.New("environment name is required")
	ErrInvalidEnvironmentID     = errors.New("invalid environment id")
	ErrInvalidExportPath        = errors.New("export file path is required")
	ErrExportPathIsDirectory    = errors.New("export destination is a directory")
	ErrEmptyBundleEnvironments  = errors.New("at least one environment must be selected for a bundle export")
	ErrInvalidImportPath        = errors.New("import file path is required")
	ErrImportFileNotFound       = errors.New("import file not found")
	ErrImportPathIsDirectory    = errors.New("import path is a directory")
	ErrInvalidImportFormat      = errors.New("invalid JSON import file")
	ErrUnsupportedImportVersion = errors.New("unsupported import schema version")
	ErrUnsupportedImportType    = errors.New("unsupported import type")
)

// KeyValue represents a persisted key-value entry such as a query parameter,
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

// RequestBody represents the persisted request body configuration and payload.
type RequestBody struct {
	Mode            string           `json:"mode"`
	RawType         string           `json:"rawType"`
	Raw             string           `json:"raw"`
	FormFields      []KeyValue       `json:"formFields"`
	MultipartFields []MultipartField `json:"multipartFields"`
}

// RequestAuth represents the persisted request authentication configuration.
type RequestAuth struct {
	Type     string `json:"type"`
	Username string `json:"username"`
	Password string `json:"password"`
	Token    string `json:"token"`
}

// SavedRequest represents an HTTP request stored inside a collection JSON document.
type SavedRequest struct {
	ID        string      `json:"id"`
	Name      string      `json:"name"`
	Method    string      `json:"method"`
	URL       string      `json:"url"`
	Params    []KeyValue  `json:"params"`
	Headers   []KeyValue  `json:"headers"`
	Body      RequestBody `json:"body"`
	Auth      RequestAuth `json:"auth"`
	CreatedAt string      `json:"createdAt"`
	UpdatedAt string      `json:"updatedAt"`
}

// RequestInput contains the editable fields used when creating or updating a SavedRequest.
type RequestInput struct {
	Name    string      `json:"name"`
	Method  string      `json:"method"`
	URL     string      `json:"url"`
	Params  []KeyValue  `json:"params"`
	Headers []KeyValue  `json:"headers"`
	Body    RequestBody `json:"body"`
	Auth    RequestAuth `json:"auth"`
}

// Folder represents a nested folder stored inside a collection JSON document.
type Folder struct {
	ID        string         `json:"id"`
	Name      string         `json:"name"`
	Folders   []Folder       `json:"folders"`
	Requests  []SavedRequest `json:"requests"`
	CreatedAt string         `json:"createdAt"`
	UpdatedAt string         `json:"updatedAt"`
}

// TotalRequestCount returns the total number of saved requests in this folder and all nested subfolders.
func (f Folder) TotalRequestCount() int {
	total := len(f.Requests)
	for _, child := range f.Folders {
		total += child.TotalRequestCount()
	}
	return total
}

// TotalFolderCount returns the total number of nested subfolders inside this folder.
func (f Folder) TotalFolderCount() int {
	total := len(f.Folders)
	for _, child := range f.Folders {
		total += child.TotalFolderCount()
	}
	return total
}

// Collection represents a collection JSON document stored in <workspace>/collections/<id>.json.
type Collection struct {
	SchemaVersion int            `json:"schemaVersion"`
	ID            string         `json:"id"`
	Name          string         `json:"name"`
	Auth          RequestAuth    `json:"auth"`
	Folders       []Folder       `json:"folders"`
	Requests      []SavedRequest `json:"requests"`
	CreatedAt     string         `json:"createdAt"`
	UpdatedAt     string         `json:"updatedAt"`
}

// TotalRequestCount returns the total number of saved requests across the collection root and all nested folders.
func (c Collection) TotalRequestCount() int {
	total := len(c.Requests)
	for _, folder := range c.Folders {
		total += folder.TotalRequestCount()
	}
	return total
}

// TotalFolderCount returns the total number of folders in the collection (including nested subfolders).
func (c Collection) TotalFolderCount() int {
	total := len(c.Folders)
	for _, folder := range c.Folders {
		total += folder.TotalFolderCount()
	}
	return total
}

// Environment represents an environment JSON document stored in <workspace>/environments/<id>.json.
type Environment struct {
	SchemaVersion int        `json:"schemaVersion"`
	ID            string     `json:"id"`
	Name          string     `json:"name"`
	Variables     []KeyValue `json:"variables"`
	CreatedAt     string     `json:"createdAt"`
	UpdatedAt     string     `json:"updatedAt"`
}

// EnvironmentInput contains the editable fields used when updating an Environment.
type EnvironmentInput struct {
	Name      string     `json:"name"`
	Variables []KeyValue `json:"variables"`
}

// WorkspaceState describes the current workspace availability, collections, and environments.
type WorkspaceState struct {
	Status              string        `json:"status"`
	Path                string        `json:"path"`
	MissingPath         string        `json:"missingPath"`
	Collections         []Collection  `json:"collections"`
	Environments        []Environment `json:"environments"`
	ActiveEnvironmentID string        `json:"activeEnvironmentId"`
}
