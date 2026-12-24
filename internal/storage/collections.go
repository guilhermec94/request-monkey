package storage

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// ListCollections loads and returns all collections in the active workspace sorted by name.
func (s *Store) ListCollections() ([]Collection, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return nil, err
	}

	return s.listCollectionsLocked(wsPath)
}

// CreateCollection creates a new collection JSON file in the active workspace.
func (s *Store) CreateCollection(name string) (Collection, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	trimmedName := strings.TrimSpace(name)
	if trimmedName == "" {
		return Collection{}, ErrInvalidCollectionName
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return Collection{}, err
	}

	id, err := newUUID()
	if err != nil {
		return Collection{}, err
	}

	timestamp := s.now().UTC().Format(time.RFC3339)
	col := Collection{
		SchemaVersion: SchemaVersion,
		ID:            id,
		Name:          trimmedName,
		Auth:          RequestAuth{Type: AuthTypeNone},
		Folders:       make([]Folder, 0),
		Requests:      make([]SavedRequest, 0),
		CreatedAt:     timestamp,
		UpdatedAt:     timestamp,
	}

	filePath := collectionFilePath(wsPath, id)
	if err := writeJSONAtomic(filePath, col); err != nil {
		return Collection{}, fmt.Errorf("failed to create collection: %w", err)
	}

	return col, nil
}

// RenameCollection updates a collection's name and timestamp while preserving its requests.
func (s *Store) RenameCollection(id, name string) (Collection, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(id, ErrInvalidCollectionID); err != nil {
		return Collection{}, err
	}

	trimmedName := strings.TrimSpace(name)
	if trimmedName == "" {
		return Collection{}, ErrInvalidCollectionName
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return Collection{}, err
	}

	filePath := collectionFilePath(wsPath, id)
	col, err := readCollectionFile(filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return Collection{}, fmt.Errorf("%w: %s", ErrCollectionNotFound, id)
		}
		return Collection{}, err
	}

	if col.SchemaVersion == 0 {
		col.SchemaVersion = SchemaVersion
	}
	if col.Folders == nil {
		col.Folders = make([]Folder, 0)
	}
	if col.Requests == nil {
		col.Requests = make([]SavedRequest, 0)
	}
	col.Name = trimmedName
	col.UpdatedAt = s.now().UTC().Format(time.RFC3339)

	if err := writeJSONAtomic(filePath, col); err != nil {
		return Collection{}, fmt.Errorf("failed to rename collection: %w", err)
	}

	return col, nil
}

// DeleteCollection removes a collection JSON file from the active workspace.
func (s *Store) DeleteCollection(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(id, ErrInvalidCollectionID); err != nil {
		return err
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return err
	}

	filePath := collectionFilePath(wsPath, id)
	if err := os.Remove(filePath); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("%w: %s", ErrCollectionNotFound, id)
		}
		return fmt.Errorf("failed to delete collection: %w", err)
	}

	return nil
}

// GetCollectionAuth loads and returns a collection's persisted authentication configuration.
func (s *Store) GetCollectionAuth(collectionID string) (RequestAuth, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(collectionID, ErrInvalidCollectionID); err != nil {
		return RequestAuth{}, err
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return RequestAuth{}, err
	}

	col, _, err := loadCollectionLocked(wsPath, collectionID)
	if err != nil {
		return RequestAuth{}, err
	}

	return col.Auth, nil
}

// UpdateCollectionAuth updates a collection's authentication configuration and persists it atomically.
func (s *Store) UpdateCollectionAuth(collectionID string, auth RequestAuth) (Collection, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(collectionID, ErrInvalidCollectionID); err != nil {
		return Collection{}, err
	}

	normalizedAuth, err := validateAndNormalizeCollectionAuth(auth)
	if err != nil {
		return Collection{}, err
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return Collection{}, err
	}

	col, filePath, err := loadCollectionLocked(wsPath, collectionID)
	if err != nil {
		return Collection{}, err
	}

	col.Auth = normalizedAuth
	col.UpdatedAt = s.now().UTC().Format(time.RFC3339)

	if err := writeJSONAtomic(filePath, col); err != nil {
		return Collection{}, fmt.Errorf("failed to update collection auth: %w", err)
	}

	return col, nil
}

func validateAndNormalizeCollectionAuth(auth RequestAuth) (RequestAuth, error) {
	authType := strings.ToLower(strings.TrimSpace(auth.Type))
	switch authType {
	case "", AuthTypeNone:
		authType = AuthTypeNone
	case AuthTypeBasic, AuthTypeBearer:
		// Supported collection auth types.
	default:
		return RequestAuth{}, fmt.Errorf("%w: %q (expected \"none\", \"basic\", or \"bearer\")", ErrInvalidAuthType, auth.Type)
	}

	return RequestAuth{
		Type:     authType,
		Username: auth.Username,
		Password: auth.Password,
		Token:    auth.Token,
	}, nil
}

func normalizeCollectionAuth(auth RequestAuth) RequestAuth {
	normalized, err := validateAndNormalizeCollectionAuth(auth)
	if err != nil {
		return RequestAuth{Type: AuthTypeNone}
	}
	return normalized
}

func (s *Store) listCollectionsLocked(wsPath string) ([]Collection, error) {
	collectionsDir := filepath.Join(wsPath, CollectionsDirName)
	entries, err := os.ReadDir(collectionsDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return make([]Collection, 0), nil
		}
		return nil, fmt.Errorf("failed to list collections directory: %w", err)
	}

	collections := make([]Collection, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		if strings.HasPrefix(name, ".") || !strings.HasSuffix(strings.ToLower(name), ".json") {
			continue
		}

		col, err := readCollectionFile(filepath.Join(collectionsDir, name))
		if err != nil {
			return nil, err
		}
		collections = append(collections, col)
	}

	sort.Slice(collections, func(i, j int) bool {
		li := strings.ToLower(collections[i].Name)
		lj := strings.ToLower(collections[j].Name)
		if li != lj {
			return li < lj
		}
		if collections[i].Name != collections[j].Name {
			return collections[i].Name < collections[j].Name
		}
		return collections[i].ID < collections[j].ID
	})

	return collections, nil
}

func collectionFilePath(wsPath, id string) string {
	return filepath.Join(wsPath, CollectionsDirName, id+".json")
}

func readCollectionFile(path string) (Collection, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return Collection{}, err
	}

	var col Collection
	if err := json.Unmarshal(data, &col); err != nil {
		return Collection{}, fmt.Errorf("failed to parse collection file %q: %w", filepath.Base(path), err)
	}
	if err := validateID(col.ID, ErrInvalidCollectionID); err != nil {
		return Collection{}, fmt.Errorf("collection file %q has invalid id: %w", filepath.Base(path), err)
	}
	if err := validateLoadedFolders(col.Folders); err != nil {
		return Collection{}, fmt.Errorf("collection file %q has invalid folder id: %w", filepath.Base(path), err)
	}
	col.Auth = normalizeCollectionAuth(col.Auth)
	col.Folders = normalizeFolders(col.Folders)
	if col.Requests == nil {
		col.Requests = make([]SavedRequest, 0)
	} else {
		for i := range col.Requests {
			col.Requests[i] = normalizeSavedRequest(col.Requests[i])
		}
	}
	return col, nil
}
