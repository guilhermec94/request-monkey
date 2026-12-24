package services

import (
	"path/filepath"
	"strings"
	"sync"

	"github.com/guilhermec94/request-monkey/internal/storage"
)

// WorkspaceService is a thin Wails v3 service adapter over internal/storage.
type WorkspaceService struct {
	mu    sync.Mutex
	store *storage.Store
}

// NewWorkspaceService creates a WorkspaceService backed by the provided store.
// If store is nil, a default store using os.UserConfigDir() is initialized lazily on first use.
func NewWorkspaceService(store *storage.Store) *WorkspaceService {
	return &WorkspaceService{
		store: store,
	}
}

func (s *WorkspaceService) ensureStore() (*storage.Store, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.store != nil {
		return s.store, nil
	}

	store, err := storage.NewStore("")
	if err != nil {
		return nil, err
	}
	s.store = store
	return s.store, nil
}

// GetWorkspaceState returns the current workspace availability and loaded collections.
func (s *WorkspaceService) GetWorkspaceState() (WorkspaceState, error) {
	store, err := s.ensureStore()
	if err != nil {
		return WorkspaceState{}, err
	}

	state, err := store.GetWorkspaceState()
	if err != nil {
		return WorkspaceState{}, err
	}
	return toWorkspaceState(state), nil
}

// SelectWorkspace validates and persists a workspace folder path and returns its loaded state.
func (s *WorkspaceService) SelectWorkspace(path string) (WorkspaceState, error) {
	store, err := s.ensureStore()
	if err != nil {
		return WorkspaceState{}, err
	}

	state, err := store.SelectWorkspace(path)
	if err != nil {
		return WorkspaceState{}, err
	}
	return toWorkspaceState(state), nil
}

// GetAutoSave returns whether auto-save is enabled in the app configuration (default: true).
func (s *WorkspaceService) GetAutoSave() (bool, error) {
	store, err := s.ensureStore()
	if err != nil {
		return false, err
	}
	return store.GetAutoSave()
}

// SetAutoSave persists the auto-save preference and returns the updated setting.
func (s *WorkspaceService) SetAutoSave(enabled bool) (bool, error) {
	store, err := s.ensureStore()
	if err != nil {
		return false, err
	}
	return store.SetAutoSave(enabled)
}

// GetSidebarWidth returns the persisted sidebar width in pixels.
func (s *WorkspaceService) GetSidebarWidth() (int, error) {
	store, err := s.ensureStore()
	if err != nil {
		return 0, err
	}
	return store.GetSidebarWidth()
}

// SetSidebarWidth clamps and persists the sidebar width in pixels and returns the saved value.
func (s *WorkspaceService) SetSidebarWidth(width int) (int, error) {
	store, err := s.ensureStore()
	if err != nil {
		return 0, err
	}
	return store.SetSidebarWidth(width)
}

// GetTheme returns the persisted UI theme ("dark" or "light", default: "dark").
func (s *WorkspaceService) GetTheme() (string, error) {
	store, err := s.ensureStore()
	if err != nil {
		return "", err
	}
	return store.GetTheme()
}

// SetTheme normalizes and persists the UI theme preference and returns the saved value.
func (s *WorkspaceService) SetTheme(theme string) (string, error) {
	store, err := s.ensureStore()
	if err != nil {
		return "", err
	}
	return store.SetTheme(theme)
}

// ListCollections lists all collections in the active workspace.
func (s *WorkspaceService) ListCollections() ([]CollectionSummary, error) {
	store, err := s.ensureStore()
	if err != nil {
		return nil, err
	}

	collections, err := store.ListCollections()
	if err != nil {
		return nil, err
	}
	return toCollectionSummaries(collections), nil
}

// CreateCollection creates a new collection in the active workspace.
func (s *WorkspaceService) CreateCollection(name string) (CollectionSummary, error) {
	store, err := s.ensureStore()
	if err != nil {
		return CollectionSummary{}, err
	}

	col, err := store.CreateCollection(name)
	if err != nil {
		return CollectionSummary{}, err
	}
	return toCollectionSummary(col), nil
}

// RenameCollection renames an existing collection in the active workspace.
func (s *WorkspaceService) RenameCollection(id string, name string) (CollectionSummary, error) {
	store, err := s.ensureStore()
	if err != nil {
		return CollectionSummary{}, err
	}

	col, err := store.RenameCollection(id, name)
	if err != nil {
		return CollectionSummary{}, err
	}
	return toCollectionSummary(col), nil
}

// DeleteCollection removes a collection from the active workspace.
func (s *WorkspaceService) DeleteCollection(id string) error {
	store, err := s.ensureStore()
	if err != nil {
		return err
	}

	return store.DeleteCollection(id)
}

// UpdateCollectionAuth updates the authentication configuration for a collection in the active workspace.
func (s *WorkspaceService) UpdateCollectionAuth(collectionID string, auth HTTPAuth) (CollectionSummary, error) {
	store, err := s.ensureStore()
	if err != nil {
		return CollectionSummary{}, err
	}

	col, err := store.UpdateCollectionAuth(collectionID, toStorageAuth(auth))
	if err != nil {
		return CollectionSummary{}, err
	}
	return toCollectionSummary(col), nil
}

// CreateFolder creates a new folder inside a collection (at root when parentFolderID is empty, or nested inside parentFolderID).
func (s *WorkspaceService) CreateFolder(collectionID string, parentFolderID string, name string) (FolderSummary, error) {
	store, err := s.ensureStore()
	if err != nil {
		return FolderSummary{}, err
	}

	folder, err := store.CreateFolder(collectionID, parentFolderID, name)
	if err != nil {
		return FolderSummary{}, err
	}
	return toFolderSummary(folder), nil
}

// RenameFolder renames an existing folder inside a collection.
func (s *WorkspaceService) RenameFolder(collectionID string, folderID string, name string) (FolderSummary, error) {
	store, err := s.ensureStore()
	if err != nil {
		return FolderSummary{}, err
	}

	folder, err := store.RenameFolder(collectionID, folderID, name)
	if err != nil {
		return FolderSummary{}, err
	}
	return toFolderSummary(folder), nil
}

// DeleteFolder removes a folder and its nested subfolders and requests from a collection.
func (s *WorkspaceService) DeleteFolder(collectionID string, folderID string) error {
	store, err := s.ensureStore()
	if err != nil {
		return err
	}

	return store.DeleteFolder(collectionID, folderID)
}

// GetRequest loads a saved request from a collection in the active workspace.
func (s *WorkspaceService) GetRequest(collectionID string, requestID string) (SavedRequest, error) {
	store, err := s.ensureStore()
	if err != nil {
		return SavedRequest{}, err
	}

	req, err := store.GetRequest(collectionID, requestID)
	if err != nil {
		return SavedRequest{}, err
	}
	return toSavedRequest(req), nil
}

// CreateRequest creates a new saved request at the root of a collection.
func (s *WorkspaceService) CreateRequest(collectionID string, input SaveRequestInput) (SavedRequest, error) {
	store, err := s.ensureStore()
	if err != nil {
		return SavedRequest{}, err
	}

	req, err := store.CreateRequest(collectionID, toStorageRequestInput(input))
	if err != nil {
		return SavedRequest{}, err
	}
	return toSavedRequest(req), nil
}

// CreateRequestInFolder creates a new saved request at collection root (when folderID is empty) or inside a nested folder.
func (s *WorkspaceService) CreateRequestInFolder(collectionID string, folderID string, input SaveRequestInput) (SavedRequest, error) {
	store, err := s.ensureStore()
	if err != nil {
		return SavedRequest{}, err
	}

	req, err := store.CreateRequestInFolder(collectionID, folderID, toStorageRequestInput(input))
	if err != nil {
		return SavedRequest{}, err
	}
	return toSavedRequest(req), nil
}

// UpdateRequest updates an existing saved request inside a collection.
func (s *WorkspaceService) UpdateRequest(collectionID string, requestID string, input SaveRequestInput) (SavedRequest, error) {
	store, err := s.ensureStore()
	if err != nil {
		return SavedRequest{}, err
	}

	req, err := store.UpdateRequest(collectionID, requestID, toStorageRequestInput(input))
	if err != nil {
		return SavedRequest{}, err
	}
	return toSavedRequest(req), nil
}

// RenameRequest renames an existing saved request inside a collection.
func (s *WorkspaceService) RenameRequest(collectionID string, requestID string, name string) (SavedRequest, error) {
	store, err := s.ensureStore()
	if err != nil {
		return SavedRequest{}, err
	}

	req, err := store.RenameRequest(collectionID, requestID, name)
	if err != nil {
		return SavedRequest{}, err
	}
	return toSavedRequest(req), nil
}

// DuplicateRequest duplicates an existing saved request inside the same collection.
func (s *WorkspaceService) DuplicateRequest(collectionID string, requestID string, newName string) (SavedRequest, error) {
	store, err := s.ensureStore()
	if err != nil {
		return SavedRequest{}, err
	}

	req, err := store.DuplicateRequest(collectionID, requestID, newName)
	if err != nil {
		return SavedRequest{}, err
	}
	return toSavedRequest(req), nil
}

// MoveRequest moves an existing saved request between collection root (when targetFolderID is empty)
// and any nested folder within the same collection.
func (s *WorkspaceService) MoveRequest(collectionID string, requestID string, targetFolderID string) (SavedRequest, error) {
	store, err := s.ensureStore()
	if err != nil {
		return SavedRequest{}, err
	}

	req, err := store.MoveRequest(collectionID, requestID, targetFolderID)
	if err != nil {
		return SavedRequest{}, err
	}
	return toSavedRequest(req), nil
}

// DeleteRequest removes a saved request from a collection.
func (s *WorkspaceService) DeleteRequest(collectionID string, requestID string) error {
	store, err := s.ensureStore()
	if err != nil {
		return err
	}

	return store.DeleteRequest(collectionID, requestID)
}

// ListEnvironments lists all environments in the active workspace.
func (s *WorkspaceService) ListEnvironments() ([]Environment, error) {
	store, err := s.ensureStore()
	if err != nil {
		return nil, err
	}

	environments, err := store.ListEnvironments()
	if err != nil {
		return nil, err
	}
	return toEnvironments(environments), nil
}

// GetEnvironment loads a single environment from the active workspace.
func (s *WorkspaceService) GetEnvironment(id string) (Environment, error) {
	store, err := s.ensureStore()
	if err != nil {
		return Environment{}, err
	}

	env, err := store.GetEnvironment(id)
	if err != nil {
		return Environment{}, err
	}
	return toEnvironment(env), nil
}

// CreateEnvironment creates a new environment in the active workspace.
func (s *WorkspaceService) CreateEnvironment(name string) (Environment, error) {
	store, err := s.ensureStore()
	if err != nil {
		return Environment{}, err
	}

	env, err := store.CreateEnvironment(name)
	if err != nil {
		return Environment{}, err
	}
	return toEnvironment(env), nil
}

// RenameEnvironment renames an existing environment in the active workspace.
func (s *WorkspaceService) RenameEnvironment(id string, name string) (Environment, error) {
	store, err := s.ensureStore()
	if err != nil {
		return Environment{}, err
	}

	env, err := store.RenameEnvironment(id, name)
	if err != nil {
		return Environment{}, err
	}
	return toEnvironment(env), nil
}

// UpdateEnvironment updates an existing environment's name and variables.
func (s *WorkspaceService) UpdateEnvironment(id string, input EnvironmentInput) (Environment, error) {
	store, err := s.ensureStore()
	if err != nil {
		return Environment{}, err
	}

	env, err := store.UpdateEnvironment(id, toStorageEnvironmentInput(input))
	if err != nil {
		return Environment{}, err
	}
	return toEnvironment(env), nil
}

// DeleteEnvironment removes an environment from the active workspace.
func (s *WorkspaceService) DeleteEnvironment(id string) error {
	store, err := s.ensureStore()
	if err != nil {
		return err
	}

	return store.DeleteEnvironment(id)
}

// SetActiveEnvironment persists the active environment ID (or "" for None) and returns it.
func (s *WorkspaceService) SetActiveEnvironment(id string) (string, error) {
	store, err := s.ensureStore()
	if err != nil {
		return "", err
	}

	return store.SetActiveEnvironment(id)
}

// ExportCollection exports a single collection from the active workspace to destPath.
func (s *WorkspaceService) ExportCollection(collectionID string, destPath string) (ExportResult, error) {
	store, err := s.ensureStore()
	if err != nil {
		return ExportResult{}, err
	}

	doc, err := store.ExportCollection(collectionID, destPath)
	if err != nil {
		return ExportResult{}, err
	}

	return ExportResult{
		Type:           doc.Type,
		Path:           filepath.Clean(strings.TrimSpace(destPath)),
		CollectionName: doc.Collection.Name,
		RequestCount:   doc.Collection.TotalRequestCount(),
	}, nil
}

// ExportEnvironment exports a single environment from the active workspace to destPath.
func (s *WorkspaceService) ExportEnvironment(environmentID string, destPath string) (ExportResult, error) {
	store, err := s.ensureStore()
	if err != nil {
		return ExportResult{}, err
	}

	doc, err := store.ExportEnvironment(environmentID, destPath)
	if err != nil {
		return ExportResult{}, err
	}

	return ExportResult{
		Type:             doc.Type,
		Path:             filepath.Clean(strings.TrimSpace(destPath)),
		EnvironmentName:  doc.Environment.Name,
		EnvironmentCount: 1,
	}, nil
}

// ExportBundle exports a collection together with selected environments from the active workspace to destPath.
func (s *WorkspaceService) ExportBundle(collectionID string, environmentIDs []string, destPath string) (ExportResult, error) {
	store, err := s.ensureStore()
	if err != nil {
		return ExportResult{}, err
	}

	doc, err := store.ExportBundle(collectionID, environmentIDs, destPath)
	if err != nil {
		return ExportResult{}, err
	}

	return ExportResult{
		Type:             doc.Type,
		Path:             filepath.Clean(strings.TrimSpace(destPath)),
		CollectionName:   doc.Collection.Name,
		RequestCount:     doc.Collection.TotalRequestCount(),
		EnvironmentCount: len(doc.Environments),
	}, nil
}

// ImportFile validates and imports a RequestMonkey JSON export file (collection, environment, or bundle),
// a Postman Collection v2.1 JSON file, or a Postman Environment JSON file into the active workspace
// without overwriting existing items.
func (s *WorkspaceService) ImportFile(srcPath string) (ImportResult, error) {
	store, err := s.ensureStore()
	if err != nil {
		return ImportResult{}, err
	}

	res, err := store.ImportFile(srcPath)
	if err != nil {
		return ImportResult{}, err
	}
	return toImportResult(res), nil
}

func (s *WorkspaceService) collectionAuth(collectionID string) (storage.RequestAuth, error) {
	store, err := s.ensureStore()
	if err != nil {
		return storage.RequestAuth{}, err
	}

	return store.GetCollectionAuth(collectionID)
}

func (s *WorkspaceService) activeEnvironmentVariables() (map[string]string, error) {
	store, err := s.ensureStore()
	if err != nil {
		return nil, err
	}

	env, ok, err := store.GetActiveEnvironment()
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, nil
	}

	vars := make(map[string]string)
	for _, item := range env.Variables {
		if !item.Enabled {
			continue
		}
		key := strings.TrimSpace(item.Key)
		if key == "" {
			continue
		}
		vars[key] = item.Value
	}
	return vars, nil
}
