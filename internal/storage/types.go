package storage

import (
	"encoding/json"
	"errors"
)

const (
	// SchemaVersion is the current on-disk JSON schema version for collections.
	SchemaVersion = 1
	// CollectionsDirName is the subdirectory inside a workspace where collection JSON files live.
	CollectionsDirName = "collections"
)

// Workspace availability statuses returned by GetWorkspaceState and SelectWorkspace.
const (
	WorkspaceStatusReady        = "ready"
	WorkspaceStatusUnconfigured = "unconfigured"
	WorkspaceStatusMissing      = "missing"
)

// Sentinel errors returned by Store operations.
var (
	ErrNoWorkspace           = errors.New("no workspace configured")
	ErrWorkspaceNotFound     = errors.New("workspace folder not found")
	ErrWorkspaceNotDir       = errors.New("workspace path is not a directory")
	ErrCollectionNotFound    = errors.New("collection not found")
	ErrInvalidCollectionName = errors.New("collection name is required")
	ErrInvalidCollectionID   = errors.New("invalid collection id")
)

// Collection represents a collection JSON document stored in <workspace>/collections/<id>.json.
type Collection struct {
	SchemaVersion int               `json:"schemaVersion"`
	ID            string            `json:"id"`
	Name          string            `json:"name"`
	Requests      []json.RawMessage `json:"requests"`
	CreatedAt     string            `json:"createdAt"`
	UpdatedAt     string            `json:"updatedAt"`
}

// WorkspaceState describes the current workspace availability and its loaded collections.
type WorkspaceState struct {
	Status      string       `json:"status"`
	Path        string       `json:"path"`
	MissingPath string       `json:"missingPath"`
	Collections []Collection `json:"collections"`
}
