package storage

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// ExportDocument is the versioned RequestMonkey-native JSON payload for collection,
// environment, and bundle exports.
type ExportDocument struct {
	SchemaVersion int           `json:"schemaVersion"`
	Type          string        `json:"type"`
	ExportedAt    string        `json:"exportedAt"`
	Collection    *Collection   `json:"collection,omitempty"`
	Environment   *Environment  `json:"environment,omitempty"`
	Environments  []Environment `json:"environments,omitempty"`
}

// BuildCollectionExport constructs an ExportDocument for a single collection in the active workspace.
func (s *Store) BuildCollectionExport(collectionID string) (ExportDocument, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(collectionID, ErrInvalidCollectionID); err != nil {
		return ExportDocument{}, err
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return ExportDocument{}, err
	}

	col, _, err := loadCollectionLocked(wsPath, collectionID)
	if err != nil {
		return ExportDocument{}, err
	}

	return ExportDocument{
		SchemaVersion: ExportSchemaVersion,
		Type:          ExportTypeCollection,
		ExportedAt:    s.now().UTC().Format(time.RFC3339),
		Collection:    &col,
	}, nil
}

// BuildEnvironmentExport constructs an ExportDocument for a single environment in the active workspace.
func (s *Store) BuildEnvironmentExport(environmentID string) (ExportDocument, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(environmentID, ErrInvalidEnvironmentID); err != nil {
		return ExportDocument{}, err
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return ExportDocument{}, err
	}

	env, _, err := loadEnvironmentLocked(wsPath, environmentID)
	if err != nil {
		return ExportDocument{}, err
	}

	return ExportDocument{
		SchemaVersion: ExportSchemaVersion,
		Type:          ExportTypeEnvironment,
		ExportedAt:    s.now().UTC().Format(time.RFC3339),
		Environment:   &env,
	}, nil
}

// BuildBundleExport constructs an ExportDocument containing a collection and one or more selected environments.
// Duplicate environment IDs are deduplicated while preserving their first-seen order.
func (s *Store) BuildBundleExport(collectionID string, environmentIDs []string) (ExportDocument, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(collectionID, ErrInvalidCollectionID); err != nil {
		return ExportDocument{}, err
	}
	if len(environmentIDs) == 0 {
		return ExportDocument{}, ErrEmptyBundleEnvironments
	}

	uniqueEnvIDs := make([]string, 0, len(environmentIDs))
	seen := make(map[string]struct{}, len(environmentIDs))
	for _, envID := range environmentIDs {
		if err := validateID(envID, ErrInvalidEnvironmentID); err != nil {
			return ExportDocument{}, err
		}
		if _, exists := seen[envID]; exists {
			continue
		}
		seen[envID] = struct{}{}
		uniqueEnvIDs = append(uniqueEnvIDs, envID)
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return ExportDocument{}, err
	}

	col, _, err := loadCollectionLocked(wsPath, collectionID)
	if err != nil {
		return ExportDocument{}, err
	}

	envs := make([]Environment, 0, len(uniqueEnvIDs))
	for _, envID := range uniqueEnvIDs {
		env, _, err := loadEnvironmentLocked(wsPath, envID)
		if err != nil {
			return ExportDocument{}, err
		}
		envs = append(envs, env)
	}

	return ExportDocument{
		SchemaVersion: ExportSchemaVersion,
		Type:          ExportTypeBundle,
		ExportedAt:    s.now().UTC().Format(time.RFC3339),
		Collection:    &col,
		Environments:  envs,
	}, nil
}

// ExportCollection writes a single collection export document atomically to destPath.
func (s *Store) ExportCollection(collectionID, destPath string) (ExportDocument, error) {
	cleanPath, err := validateExportDestPath(destPath)
	if err != nil {
		return ExportDocument{}, err
	}

	doc, err := s.BuildCollectionExport(collectionID)
	if err != nil {
		return ExportDocument{}, err
	}

	if err := writeJSONAtomic(cleanPath, doc); err != nil {
		return ExportDocument{}, fmt.Errorf("failed to export collection: %w", err)
	}

	return doc, nil
}

// ExportEnvironment writes a single environment export document atomically to destPath.
func (s *Store) ExportEnvironment(environmentID, destPath string) (ExportDocument, error) {
	cleanPath, err := validateExportDestPath(destPath)
	if err != nil {
		return ExportDocument{}, err
	}

	doc, err := s.BuildEnvironmentExport(environmentID)
	if err != nil {
		return ExportDocument{}, err
	}

	if err := writeJSONAtomic(cleanPath, doc); err != nil {
		return ExportDocument{}, fmt.Errorf("failed to export environment: %w", err)
	}

	return doc, nil
}

// ExportBundle writes a bundle export document (collection + selected environments) atomically to destPath.
func (s *Store) ExportBundle(collectionID string, environmentIDs []string, destPath string) (ExportDocument, error) {
	cleanPath, err := validateExportDestPath(destPath)
	if err != nil {
		return ExportDocument{}, err
	}

	doc, err := s.BuildBundleExport(collectionID, environmentIDs)
	if err != nil {
		return ExportDocument{}, err
	}

	if err := writeJSONAtomic(cleanPath, doc); err != nil {
		return ExportDocument{}, fmt.Errorf("failed to export bundle: %w", err)
	}

	return doc, nil
}

func validateExportDestPath(destPath string) (string, error) {
	trimmed := strings.TrimSpace(destPath)
	if trimmed == "" {
		return "", ErrInvalidExportPath
	}

	cleanPath := filepath.Clean(trimmed)
	info, err := os.Stat(cleanPath)
	if err == nil {
		if info.IsDir() {
			return "", fmt.Errorf("%w: %s", ErrExportPathIsDirectory, cleanPath)
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return "", fmt.Errorf("failed to inspect export destination %q: %w", cleanPath, err)
	}

	return cleanPath, nil
}
