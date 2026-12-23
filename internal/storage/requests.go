package storage

import (
	"errors"
	"fmt"
	"os"
	"strings"
	"time"
)

// GetRequest loads a single saved request from a collection in the active workspace.
func (s *Store) GetRequest(collectionID, requestID string) (SavedRequest, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(collectionID, ErrInvalidCollectionID); err != nil {
		return SavedRequest{}, err
	}
	if err := validateID(requestID, ErrInvalidRequestID); err != nil {
		return SavedRequest{}, err
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return SavedRequest{}, err
	}

	col, _, err := loadCollectionLocked(wsPath, collectionID)
	if err != nil {
		return SavedRequest{}, err
	}

	idx := findRequestIndex(col.Requests, requestID)
	if idx < 0 {
		return SavedRequest{}, fmt.Errorf("%w: %s", ErrRequestNotFound, requestID)
	}

	return col.Requests[idx], nil
}

// CreateRequest appends a new saved request to a collection and writes the collection atomically.
func (s *Store) CreateRequest(collectionID string, input RequestInput) (SavedRequest, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(collectionID, ErrInvalidCollectionID); err != nil {
		return SavedRequest{}, err
	}

	normalized, err := normalizeRequestInput(input)
	if err != nil {
		return SavedRequest{}, err
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return SavedRequest{}, err
	}

	col, filePath, err := loadCollectionLocked(wsPath, collectionID)
	if err != nil {
		return SavedRequest{}, err
	}

	id, err := newUUID()
	if err != nil {
		return SavedRequest{}, err
	}

	timestamp := s.now().UTC().Format(time.RFC3339)
	created := SavedRequest{
		ID:        id,
		Name:      normalized.Name,
		Method:    normalized.Method,
		URL:       normalized.URL,
		Params:    normalized.Params,
		Headers:   normalized.Headers,
		Body:      normalized.Body,
		Auth:      normalized.Auth,
		CreatedAt: timestamp,
		UpdatedAt: timestamp,
	}

	col.Requests = append(col.Requests, created)
	col.UpdatedAt = timestamp

	if err := writeJSONAtomic(filePath, col); err != nil {
		return SavedRequest{}, fmt.Errorf("failed to create request: %w", err)
	}

	return created, nil
}

// UpdateRequest replaces the editable fields of an existing saved request while preserving its ID and CreatedAt.
func (s *Store) UpdateRequest(collectionID, requestID string, input RequestInput) (SavedRequest, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(collectionID, ErrInvalidCollectionID); err != nil {
		return SavedRequest{}, err
	}
	if err := validateID(requestID, ErrInvalidRequestID); err != nil {
		return SavedRequest{}, err
	}

	normalized, err := normalizeRequestInput(input)
	if err != nil {
		return SavedRequest{}, err
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return SavedRequest{}, err
	}

	col, filePath, err := loadCollectionLocked(wsPath, collectionID)
	if err != nil {
		return SavedRequest{}, err
	}

	idx := findRequestIndex(col.Requests, requestID)
	if idx < 0 {
		return SavedRequest{}, fmt.Errorf("%w: %s", ErrRequestNotFound, requestID)
	}

	timestamp := s.now().UTC().Format(time.RFC3339)
	existing := col.Requests[idx]
	updated := SavedRequest{
		ID:        existing.ID,
		Name:      normalized.Name,
		Method:    normalized.Method,
		URL:       normalized.URL,
		Params:    normalized.Params,
		Headers:   normalized.Headers,
		Body:      normalized.Body,
		Auth:      normalized.Auth,
		CreatedAt: existing.CreatedAt,
		UpdatedAt: timestamp,
	}
	if updated.CreatedAt == "" {
		updated.CreatedAt = timestamp
	}

	col.Requests[idx] = updated
	col.UpdatedAt = timestamp

	if err := writeJSONAtomic(filePath, col); err != nil {
		return SavedRequest{}, fmt.Errorf("failed to update request: %w", err)
	}

	return updated, nil
}

// RenameRequest updates only a saved request's name and timestamp while preserving all other fields.
func (s *Store) RenameRequest(collectionID, requestID, name string) (SavedRequest, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(collectionID, ErrInvalidCollectionID); err != nil {
		return SavedRequest{}, err
	}
	if err := validateID(requestID, ErrInvalidRequestID); err != nil {
		return SavedRequest{}, err
	}

	trimmedName := strings.TrimSpace(name)
	if trimmedName == "" {
		return SavedRequest{}, ErrInvalidRequestName
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return SavedRequest{}, err
	}

	col, filePath, err := loadCollectionLocked(wsPath, collectionID)
	if err != nil {
		return SavedRequest{}, err
	}

	idx := findRequestIndex(col.Requests, requestID)
	if idx < 0 {
		return SavedRequest{}, fmt.Errorf("%w: %s", ErrRequestNotFound, requestID)
	}

	timestamp := s.now().UTC().Format(time.RFC3339)
	col.Requests[idx].Name = trimmedName
	col.Requests[idx].UpdatedAt = timestamp
	col.UpdatedAt = timestamp

	if err := writeJSONAtomic(filePath, col); err != nil {
		return SavedRequest{}, fmt.Errorf("failed to rename request: %w", err)
	}

	return col.Requests[idx], nil
}

// DuplicateRequest clones an existing saved request inside the same collection with a new UUID.
// If newName is blank, the copy is named "<original name> (copy)".
func (s *Store) DuplicateRequest(collectionID, requestID, newName string) (SavedRequest, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(collectionID, ErrInvalidCollectionID); err != nil {
		return SavedRequest{}, err
	}
	if err := validateID(requestID, ErrInvalidRequestID); err != nil {
		return SavedRequest{}, err
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return SavedRequest{}, err
	}

	col, filePath, err := loadCollectionLocked(wsPath, collectionID)
	if err != nil {
		return SavedRequest{}, err
	}

	idx := findRequestIndex(col.Requests, requestID)
	if idx < 0 {
		return SavedRequest{}, fmt.Errorf("%w: %s", ErrRequestNotFound, requestID)
	}

	id, err := newUUID()
	if err != nil {
		return SavedRequest{}, err
	}

	src := normalizeSavedRequest(col.Requests[idx])
	copyName := strings.TrimSpace(newName)
	if copyName == "" {
		copyName = src.Name + " (copy)"
	}

	timestamp := s.now().UTC().Format(time.RFC3339)
	cloned := SavedRequest{
		ID:        id,
		Name:      copyName,
		Method:    src.Method,
		URL:       src.URL,
		Params:    normalizeKeyValues(src.Params),
		Headers:   normalizeKeyValues(src.Headers),
		Body:      normalizeRequestBody(src.Body),
		Auth:      normalizeRequestAuth(src.Auth),
		CreatedAt: timestamp,
		UpdatedAt: timestamp,
	}

	// Insert the duplicate immediately after the source request.
	updatedRequests := make([]SavedRequest, 0, len(col.Requests)+1)
	updatedRequests = append(updatedRequests, col.Requests[:idx+1]...)
	updatedRequests = append(updatedRequests, cloned)
	updatedRequests = append(updatedRequests, col.Requests[idx+1:]...)
	col.Requests = updatedRequests
	col.UpdatedAt = timestamp

	if err := writeJSONAtomic(filePath, col); err != nil {
		return SavedRequest{}, fmt.Errorf("failed to duplicate request: %w", err)
	}

	return cloned, nil
}

// DeleteRequest removes a saved request from a collection and writes the collection atomically.
func (s *Store) DeleteRequest(collectionID, requestID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(collectionID, ErrInvalidCollectionID); err != nil {
		return err
	}
	if err := validateID(requestID, ErrInvalidRequestID); err != nil {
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

	idx := findRequestIndex(col.Requests, requestID)
	if idx < 0 {
		return fmt.Errorf("%w: %s", ErrRequestNotFound, requestID)
	}

	col.Requests = append(col.Requests[:idx], col.Requests[idx+1:]...)
	col.UpdatedAt = s.now().UTC().Format(time.RFC3339)

	if err := writeJSONAtomic(filePath, col); err != nil {
		return fmt.Errorf("failed to delete request: %w", err)
	}

	return nil
}

func loadCollectionLocked(wsPath, collectionID string) (Collection, string, error) {
	filePath := collectionFilePath(wsPath, collectionID)
	col, err := readCollectionFile(filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return Collection{}, "", fmt.Errorf("%w: %s", ErrCollectionNotFound, collectionID)
		}
		return Collection{}, "", err
	}
	if col.SchemaVersion == 0 {
		col.SchemaVersion = SchemaVersion
	}
	if col.Requests == nil {
		col.Requests = make([]SavedRequest, 0)
	}
	return col, filePath, nil
}

func findRequestIndex(requests []SavedRequest, requestID string) int {
	for i := range requests {
		if requests[i].ID == requestID {
			return i
		}
	}
	return -1
}

func normalizeRequestInput(input RequestInput) (RequestInput, error) {
	trimmedName := strings.TrimSpace(input.Name)
	if trimmedName == "" {
		return RequestInput{}, ErrInvalidRequestName
	}

	return RequestInput{
		Name:    trimmedName,
		Method:  normalizeMethod(input.Method),
		URL:     input.URL,
		Params:  normalizeKeyValues(input.Params),
		Headers: normalizeKeyValues(input.Headers),
		Body:    normalizeRequestBody(input.Body),
		Auth:    normalizeRequestAuth(input.Auth),
	}, nil
}

func normalizeSavedRequest(req SavedRequest) SavedRequest {
	return SavedRequest{
		ID:        req.ID,
		Name:      req.Name,
		Method:    normalizeMethod(req.Method),
		URL:       req.URL,
		Params:    normalizeKeyValues(req.Params),
		Headers:   normalizeKeyValues(req.Headers),
		Body:      normalizeRequestBody(req.Body),
		Auth:      normalizeRequestAuth(req.Auth),
		CreatedAt: req.CreatedAt,
		UpdatedAt: req.UpdatedAt,
	}
}

func normalizeMethod(method string) string {
	trimmed := strings.ToUpper(strings.TrimSpace(method))
	if trimmed == "" {
		return "GET"
	}
	return trimmed
}

func normalizeKeyValues(items []KeyValue) []KeyValue {
	if len(items) == 0 {
		return make([]KeyValue, 0)
	}
	out := make([]KeyValue, len(items))
	copy(out, items)
	return out
}

func normalizeMultipartFields(items []MultipartField) []MultipartField {
	if len(items) == 0 {
		return make([]MultipartField, 0)
	}
	out := make([]MultipartField, len(items))
	for i, item := range items {
		fieldType := strings.TrimSpace(item.Type)
		if fieldType == "" {
			fieldType = "text"
		}
		out[i] = MultipartField{
			Key:     item.Key,
			Type:    fieldType,
			Value:   item.Value,
			Enabled: item.Enabled,
		}
	}
	return out
}

func normalizeRequestBody(body RequestBody) RequestBody {
	mode := strings.TrimSpace(body.Mode)
	if mode == "" {
		mode = "none"
	}
	rawType := strings.TrimSpace(body.RawType)
	if rawType == "" {
		rawType = "json"
	}
	return RequestBody{
		Mode:            mode,
		RawType:         rawType,
		Raw:             body.Raw,
		FormFields:      normalizeKeyValues(body.FormFields),
		MultipartFields: normalizeMultipartFields(body.MultipartFields),
	}
}

func normalizeRequestAuth(auth RequestAuth) RequestAuth {
	authType := strings.TrimSpace(auth.Type)
	if authType == "" {
		authType = "none"
	}
	return RequestAuth{
		Type:     authType,
		Username: auth.Username,
		Password: auth.Password,
		Token:    auth.Token,
	}
}
