package services

import "github.com/guilhermec94/request-monkey/internal/storage"

// CollectionSummary is the frontend-facing summary of a collection in the active workspace.
type CollectionSummary struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	RequestCount int    `json:"requestCount"`
	CreatedAt    string `json:"createdAt"`
	UpdatedAt    string `json:"updatedAt"`
}

// WorkspaceState is the frontend-facing status of the active workspace and its collections.
type WorkspaceState struct {
	Status      string              `json:"status"`
	Path        string              `json:"path"`
	MissingPath string              `json:"missingPath"`
	Collections []CollectionSummary `json:"collections"`
}

func toWorkspaceState(state storage.WorkspaceState) WorkspaceState {
	return WorkspaceState{
		Status:      state.Status,
		Path:        state.Path,
		MissingPath: state.MissingPath,
		Collections: toCollectionSummaries(state.Collections),
	}
}

func toCollectionSummaries(items []storage.Collection) []CollectionSummary {
	result := make([]CollectionSummary, len(items))
	for i, item := range items {
		result[i] = toCollectionSummary(item)
	}
	return result
}

func toCollectionSummary(col storage.Collection) CollectionSummary {
	return CollectionSummary{
		ID:           col.ID,
		Name:         col.Name,
		RequestCount: len(col.Requests),
		CreatedAt:    col.CreatedAt,
		UpdatedAt:    col.UpdatedAt,
	}
}
