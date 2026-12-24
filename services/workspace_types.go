package services

// SavedRequestSummary is the lightweight sidebar representation of a saved request.
type SavedRequestSummary struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Method    string `json:"method"`
	URL       string `json:"url"`
	CreatedAt string `json:"createdAt"`
	UpdatedAt string `json:"updatedAt"`
}

// SavedRequest is the full frontend-facing representation of a saved HTTP request.
type SavedRequest struct {
	ID        string     `json:"id"`
	Name      string     `json:"name"`
	Method    string     `json:"method"`
	URL       string     `json:"url"`
	Params    []KeyValue `json:"params"`
	Headers   []KeyValue `json:"headers"`
	Body      HTTPBody   `json:"body"`
	Auth      HTTPAuth   `json:"auth"`
	CreatedAt string     `json:"createdAt"`
	UpdatedAt string     `json:"updatedAt"`
}

// SaveRequestInput is the frontend-facing payload used to create or update a saved request.
type SaveRequestInput struct {
	Name    string     `json:"name"`
	Method  string     `json:"method"`
	URL     string     `json:"url"`
	Params  []KeyValue `json:"params"`
	Headers []KeyValue `json:"headers"`
	Body    HTTPBody   `json:"body"`
	Auth    HTTPAuth   `json:"auth"`
}

// FolderSummary is the lightweight recursive sidebar representation of a folder inside a collection.
type FolderSummary struct {
	ID           string                `json:"id"`
	Name         string                `json:"name"`
	RequestCount int                   `json:"requestCount"`
	Folders      []FolderSummary       `json:"folders"`
	Requests     []SavedRequestSummary `json:"requests"`
	CreatedAt    string                `json:"createdAt"`
	UpdatedAt    string                `json:"updatedAt"`
}

// CollectionSummary is the frontend-facing summary of a collection in the active workspace.
type CollectionSummary struct {
	ID           string                `json:"id"`
	Name         string                `json:"name"`
	Auth         HTTPAuth              `json:"auth"`
	RequestCount int                   `json:"requestCount"`
	FolderCount  int                   `json:"folderCount"`
	Folders      []FolderSummary       `json:"folders"`
	Requests     []SavedRequestSummary `json:"requests"`
	CreatedAt    string                `json:"createdAt"`
	UpdatedAt    string                `json:"updatedAt"`
}

// Environment is the frontend-facing representation of an environment in the active workspace.
type Environment struct {
	ID        string     `json:"id"`
	Name      string     `json:"name"`
	Variables []KeyValue `json:"variables"`
	CreatedAt string     `json:"createdAt"`
	UpdatedAt string     `json:"updatedAt"`
}

// EnvironmentInput is the frontend-facing payload used to update an environment.
type EnvironmentInput struct {
	Name      string     `json:"name"`
	Variables []KeyValue `json:"variables"`
}

// WorkspaceState is the frontend-facing status of the active workspace, its collections, and environments.
type WorkspaceState struct {
	Status              string              `json:"status"`
	Path                string              `json:"path"`
	MissingPath         string              `json:"missingPath"`
	Collections         []CollectionSummary `json:"collections"`
	Environments        []Environment       `json:"environments"`
	ActiveEnvironmentID string              `json:"activeEnvironmentId"`
}

// ExportResult summarizes a completed collection, environment, or bundle export.
type ExportResult struct {
	Type             string `json:"type"`
	Path             string `json:"path"`
	CollectionName   string `json:"collectionName"`
	EnvironmentName  string `json:"environmentName"`
	RequestCount     int    `json:"requestCount"`
	EnvironmentCount int    `json:"environmentCount"`
}

// ImportedCollection summarizes a collection created during an import operation.
type ImportedCollection struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	OriginalName string `json:"originalName"`
	Renamed      bool   `json:"renamed"`
	RequestCount int    `json:"requestCount"`
	FolderCount  int    `json:"folderCount"`
}

// ImportedEnvironment summarizes an environment created during an import operation.
type ImportedEnvironment struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	OriginalName  string `json:"originalName"`
	Renamed       bool   `json:"renamed"`
	VariableCount int    `json:"variableCount"`
}

// ImportResult summarizes a completed collection, environment, or bundle import.
type ImportResult struct {
	Type         string                `json:"type"`
	SourceFormat string                `json:"sourceFormat"`
	Path         string                `json:"path"`
	Collection   *ImportedCollection   `json:"collection,omitempty"`
	Environments []ImportedEnvironment `json:"environments"`
	Warnings     []string              `json:"warnings"`
}
