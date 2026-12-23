package services

import (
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
