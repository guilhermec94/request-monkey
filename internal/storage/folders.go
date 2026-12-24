package storage

import (
	"fmt"
	"strings"
	"time"
)

// CreateFolder creates a new folder inside a collection (at collection root when parentFolderID is empty,
// or nested inside the specified parent folder) and writes the collection atomically.
func (s *Store) CreateFolder(collectionID, parentFolderID, name string) (Folder, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(collectionID, ErrInvalidCollectionID); err != nil {
		return Folder{}, err
	}
	if parentFolderID != "" {
		if err := validateID(parentFolderID, ErrInvalidFolderID); err != nil {
			return Folder{}, err
		}
	}

	trimmedName := strings.TrimSpace(name)
	if trimmedName == "" {
		return Folder{}, ErrInvalidFolderName
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return Folder{}, err
	}

	col, filePath, err := loadCollectionLocked(wsPath, collectionID)
	if err != nil {
		return Folder{}, err
	}

	var targetFolders *[]Folder
	var parentFolder *Folder
	if parentFolderID == "" {
		targetFolders = &col.Folders
	} else {
		parentFolder = findFolderByID(col.Folders, parentFolderID)
		if parentFolder == nil {
			return Folder{}, fmt.Errorf("%w: %s", ErrFolderNotFound, parentFolderID)
		}
		targetFolders = &parentFolder.Folders
	}

	existingIDs := make(map[string]struct{})
	collectFolderIDs(col.Folders, existingIDs)

	id, err := generateUniqueID(existingIDs)
	if err != nil {
		return Folder{}, err
	}

	timestamp := s.now().UTC().Format(time.RFC3339)
	created := Folder{
		ID:        id,
		Name:      trimmedName,
		Folders:   make([]Folder, 0),
		Requests:  make([]SavedRequest, 0),
		CreatedAt: timestamp,
		UpdatedAt: timestamp,
	}

	*targetFolders = append(*targetFolders, created)
	if parentFolder != nil {
		parentFolder.UpdatedAt = timestamp
	}
	col.UpdatedAt = timestamp

	if err := writeJSONAtomic(filePath, col); err != nil {
		return Folder{}, fmt.Errorf("failed to create folder: %w", err)
	}

	return created, nil
}

// RenameFolder updates an existing folder's name and timestamp while preserving its nested folders and requests.
func (s *Store) RenameFolder(collectionID, folderID, name string) (Folder, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(collectionID, ErrInvalidCollectionID); err != nil {
		return Folder{}, err
	}
	if err := validateID(folderID, ErrInvalidFolderID); err != nil {
		return Folder{}, err
	}

	trimmedName := strings.TrimSpace(name)
	if trimmedName == "" {
		return Folder{}, ErrInvalidFolderName
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return Folder{}, err
	}

	col, filePath, err := loadCollectionLocked(wsPath, collectionID)
	if err != nil {
		return Folder{}, err
	}

	folder := findFolderByID(col.Folders, folderID)
	if folder == nil {
		return Folder{}, fmt.Errorf("%w: %s", ErrFolderNotFound, folderID)
	}

	timestamp := s.now().UTC().Format(time.RFC3339)
	folder.Name = trimmedName
	folder.UpdatedAt = timestamp
	col.UpdatedAt = timestamp

	if err := writeJSONAtomic(filePath, col); err != nil {
		return Folder{}, fmt.Errorf("failed to rename folder: %w", err)
	}

	return *folder, nil
}

// DeleteFolder removes a folder and all of its nested subfolders and saved requests from a collection.
func (s *Store) DeleteFolder(collectionID, folderID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(collectionID, ErrInvalidCollectionID); err != nil {
		return err
	}
	if err := validateID(folderID, ErrInvalidFolderID); err != nil {
		return err
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return err
	}

	col, filePath, err := loadCollectionLocked(wsPath, collectionID)
	if err != nil {
		return err
	}

	if !deleteFolderByID(&col.Folders, folderID) {
		return fmt.Errorf("%w: %s", ErrFolderNotFound, folderID)
	}

	col.UpdatedAt = s.now().UTC().Format(time.RFC3339)

	if err := writeJSONAtomic(filePath, col); err != nil {
		return fmt.Errorf("failed to delete folder: %w", err)
	}

	return nil
}

func normalizeFolders(folders []Folder) []Folder {
	if len(folders) == 0 {
		return make([]Folder, 0)
	}
	out := make([]Folder, len(folders))
	for i, f := range folders {
		requests := make([]SavedRequest, len(f.Requests))
		for j, req := range f.Requests {
			requests[j] = normalizeSavedRequest(req)
		}
		out[i] = Folder{
			ID:        f.ID,
			Name:      f.Name,
			Folders:   normalizeFolders(f.Folders),
			Requests:  requests,
			CreatedAt: f.CreatedAt,
			UpdatedAt: f.UpdatedAt,
		}
	}
	return out
}

func validateLoadedFolders(folders []Folder) error {
	for _, f := range folders {
		if err := validateID(f.ID, ErrInvalidFolderID); err != nil {
			return err
		}
		if err := validateLoadedFolders(f.Folders); err != nil {
			return err
		}
	}
	return nil
}

func findFolderByID(folders []Folder, folderID string) *Folder {
	for i := range folders {
		if folders[i].ID == folderID {
			return &folders[i]
		}
		if found := findFolderByID(folders[i].Folders, folderID); found != nil {
			return found
		}
	}
	return nil
}

func deleteFolderByID(folders *[]Folder, folderID string) bool {
	list := *folders
	for i := range list {
		if list[i].ID == folderID {
			*folders = append(list[:i], list[i+1:]...)
			return true
		}
		if deleteFolderByID(&list[i].Folders, folderID) {
			return true
		}
	}
	return false
}

func findRequestInCollection(col *Collection, requestID string) (*[]SavedRequest, int) {
	_, slice, idx := findRequestWithParentInCollection(col, requestID)
	return slice, idx
}

func findRequestWithParentInCollection(col *Collection, requestID string) (*Folder, *[]SavedRequest, int) {
	if idx := findRequestIndex(col.Requests, requestID); idx >= 0 {
		return nil, &col.Requests, idx
	}
	return findRequestWithParentInFolders(col.Folders, requestID)
}

func findRequestWithParentInFolders(folders []Folder, requestID string) (*Folder, *[]SavedRequest, int) {
	for i := range folders {
		if idx := findRequestIndex(folders[i].Requests, requestID); idx >= 0 {
			return &folders[i], &folders[i].Requests, idx
		}
		if parent, slice, idx := findRequestWithParentInFolders(folders[i].Folders, requestID); idx >= 0 {
			return parent, slice, idx
		}
	}
	return nil, nil, -1
}

func collectFolderIDs(folders []Folder, out map[string]struct{}) {
	for _, f := range folders {
		if f.ID != "" {
			out[f.ID] = struct{}{}
		}
		collectFolderIDs(f.Folders, out)
	}
}

func collectRequestIDs(col Collection, out map[string]struct{}) {
	for _, req := range col.Requests {
		if req.ID != "" {
			out[req.ID] = struct{}{}
		}
	}
	collectRequestIDsInFolders(col.Folders, out)
}

func collectRequestIDsInFolders(folders []Folder, out map[string]struct{}) {
	for _, f := range folders {
		for _, req := range f.Requests {
			if req.ID != "" {
				out[req.ID] = struct{}{}
			}
		}
		collectRequestIDsInFolders(f.Folders, out)
	}
}
