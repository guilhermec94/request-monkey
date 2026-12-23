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

// ListEnvironments loads and returns all environments in the active workspace sorted by name.
func (s *Store) ListEnvironments() ([]Environment, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return nil, err
	}

	return s.listEnvironmentsLocked(wsPath)
}

// GetEnvironment loads a single environment JSON file from the active workspace.
func (s *Store) GetEnvironment(id string) (Environment, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(id, ErrInvalidEnvironmentID); err != nil {
		return Environment{}, err
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return Environment{}, err
	}

	env, _, err := loadEnvironmentLocked(wsPath, id)
	if err != nil {
		return Environment{}, err
	}

	return env, nil
}

// CreateEnvironment creates a new environment JSON file in the active workspace.
func (s *Store) CreateEnvironment(name string) (Environment, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	trimmedName := strings.TrimSpace(name)
	if trimmedName == "" {
		return Environment{}, ErrInvalidEnvironmentName
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return Environment{}, err
	}

	id, err := newUUID()
	if err != nil {
		return Environment{}, err
	}

	timestamp := s.now().UTC().Format(time.RFC3339)
	env := Environment{
		SchemaVersion: SchemaVersion,
		ID:            id,
		Name:          trimmedName,
		Variables:     make([]KeyValue, 0),
		CreatedAt:     timestamp,
		UpdatedAt:     timestamp,
	}

	filePath := environmentFilePath(wsPath, id)
	if err := writeJSONAtomic(filePath, env); err != nil {
		return Environment{}, fmt.Errorf("failed to create environment: %w", err)
	}

	return env, nil
}

// RenameEnvironment updates an environment's name and timestamp while preserving its variables.
func (s *Store) RenameEnvironment(id, name string) (Environment, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(id, ErrInvalidEnvironmentID); err != nil {
		return Environment{}, err
	}

	trimmedName := strings.TrimSpace(name)
	if trimmedName == "" {
		return Environment{}, ErrInvalidEnvironmentName
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return Environment{}, err
	}

	env, filePath, err := loadEnvironmentLocked(wsPath, id)
	if err != nil {
		return Environment{}, err
	}

	env.Name = trimmedName
	env.UpdatedAt = s.now().UTC().Format(time.RFC3339)

	if err := writeJSONAtomic(filePath, env); err != nil {
		return Environment{}, fmt.Errorf("failed to rename environment: %w", err)
	}

	return env, nil
}

// UpdateEnvironment replaces an environment's name and variables while preserving its ID and CreatedAt.
func (s *Store) UpdateEnvironment(id string, input EnvironmentInput) (Environment, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(id, ErrInvalidEnvironmentID); err != nil {
		return Environment{}, err
	}

	trimmedName := strings.TrimSpace(input.Name)
	if trimmedName == "" {
		return Environment{}, ErrInvalidEnvironmentName
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return Environment{}, err
	}

	existing, filePath, err := loadEnvironmentLocked(wsPath, id)
	if err != nil {
		return Environment{}, err
	}

	timestamp := s.now().UTC().Format(time.RFC3339)
	updated := Environment{
		SchemaVersion: existing.SchemaVersion,
		ID:            existing.ID,
		Name:          trimmedName,
		Variables:     normalizeKeyValues(input.Variables),
		CreatedAt:     existing.CreatedAt,
		UpdatedAt:     timestamp,
	}
	if updated.SchemaVersion == 0 {
		updated.SchemaVersion = SchemaVersion
	}
	if updated.CreatedAt == "" {
		updated.CreatedAt = timestamp
	}

	if err := writeJSONAtomic(filePath, updated); err != nil {
		return Environment{}, fmt.Errorf("failed to update environment: %w", err)
	}

	return updated, nil
}

// DeleteEnvironment removes an environment JSON file from the active workspace.
// If the deleted environment was active, the active environment resets to None ("").
func (s *Store) DeleteEnvironment(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := validateID(id, ErrInvalidEnvironmentID); err != nil {
		return err
	}

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return err
	}

	filePath := environmentFilePath(wsPath, id)
	if err := os.Remove(filePath); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("%w: %s", ErrEnvironmentNotFound, id)
		}
		return fmt.Errorf("failed to delete environment: %w", err)
	}

	cfg, err := loadConfig(s.configPath)
	if err != nil {
		return err
	}
	if cfg.ActiveEnvironmentID == id {
		cfg.ActiveEnvironmentID = ""
		if err := saveConfig(s.configPath, cfg); err != nil {
			return err
		}
	}

	return nil
}

// GetActiveEnvironmentID returns the active environment ID for the current workspace,
// falling back to "" (None) if no environment is selected or the persisted one no longer exists.
func (s *Store) GetActiveEnvironmentID() (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	env, ok, err := s.getActiveEnvironmentLocked()
	if err != nil || !ok {
		return "", err
	}
	return env.ID, nil
}

// GetActiveEnvironment loads and returns the active environment for the current workspace.
// Returns (Environment{}, false, nil) when no environment is active, the workspace is not ready,
// or the persisted environment no longer exists (in which case config.json is cleaned up).
func (s *Store) GetActiveEnvironment() (Environment, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	return s.getActiveEnvironmentLocked()
}

func (s *Store) getActiveEnvironmentLocked() (Environment, bool, error) {
	cfg, err := loadConfig(s.configPath)
	if err != nil {
		return Environment{}, false, err
	}

	if strings.TrimSpace(cfg.ActiveEnvironmentID) == "" {
		return Environment{}, false, nil
	}

	wsPath := strings.TrimSpace(cfg.WorkspacePath)
	if wsPath == "" {
		return Environment{}, false, nil
	}
	if err := validateWorkspaceDir(wsPath); err != nil {
		if errors.Is(err, ErrWorkspaceNotFound) || errors.Is(err, ErrWorkspaceNotDir) {
			return Environment{}, false, nil
		}
		return Environment{}, false, err
	}

	environments, err := s.listEnvironmentsLocked(wsPath)
	if err != nil {
		return Environment{}, false, err
	}

	resolved := resolveActiveEnvironmentID(cfg.ActiveEnvironmentID, environments)
	if cfg.ActiveEnvironmentID != resolved {
		cfg.ActiveEnvironmentID = resolved
		if err := saveConfig(s.configPath, cfg); err != nil {
			return Environment{}, false, err
		}
	}
	if resolved == "" {
		return Environment{}, false, nil
	}

	for i := range environments {
		if environments[i].ID == resolved {
			return environments[i], true, nil
		}
	}
	return Environment{}, false, nil
}

// SetActiveEnvironment persists the active environment ID in the app configuration.
// Passing an empty string clears the active environment (sets it to None).
func (s *Store) SetActiveEnvironment(id string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	trimmed := strings.TrimSpace(id)
	if trimmed != "" {
		if err := validateID(trimmed, ErrInvalidEnvironmentID); err != nil {
			return "", err
		}
		wsPath, err := s.activeWorkspaceLocked()
		if err != nil {
			return "", err
		}
		if _, _, err := loadEnvironmentLocked(wsPath, trimmed); err != nil {
			return "", err
		}
	}

	cfg, err := loadConfig(s.configPath)
	if err != nil {
		return "", err
	}
	cfg.ActiveEnvironmentID = trimmed
	if err := saveConfig(s.configPath, cfg); err != nil {
		return "", err
	}
	return cfg.ActiveEnvironmentID, nil
}

func (s *Store) listEnvironmentsLocked(wsPath string) ([]Environment, error) {
	environmentsDir := filepath.Join(wsPath, EnvironmentsDirName)
	entries, err := os.ReadDir(environmentsDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return make([]Environment, 0), nil
		}
		return nil, fmt.Errorf("failed to list environments directory: %w", err)
	}

	environments := make([]Environment, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		if strings.HasPrefix(name, ".") || !strings.HasSuffix(strings.ToLower(name), ".json") {
			continue
		}

		env, err := readEnvironmentFile(filepath.Join(environmentsDir, name))
		if err != nil {
			return nil, err
		}
		environments = append(environments, env)
	}

	sort.Slice(environments, func(i, j int) bool {
		li := strings.ToLower(environments[i].Name)
		lj := strings.ToLower(environments[j].Name)
		if li != lj {
			return li < lj
		}
		if environments[i].Name != environments[j].Name {
			return environments[i].Name < environments[j].Name
		}
		return environments[i].ID < environments[j].ID
	})

	return environments, nil
}

func loadEnvironmentLocked(wsPath, id string) (Environment, string, error) {
	filePath := environmentFilePath(wsPath, id)
	env, err := readEnvironmentFile(filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return Environment{}, "", fmt.Errorf("%w: %s", ErrEnvironmentNotFound, id)
		}
		return Environment{}, "", err
	}
	if env.SchemaVersion == 0 {
		env.SchemaVersion = SchemaVersion
	}
	if env.Variables == nil {
		env.Variables = make([]KeyValue, 0)
	}
	return env, filePath, nil
}

func environmentFilePath(wsPath, id string) string {
	return filepath.Join(wsPath, EnvironmentsDirName, id+".json")
}

func readEnvironmentFile(path string) (Environment, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return Environment{}, err
	}

	var env Environment
	if err := json.Unmarshal(data, &env); err != nil {
		return Environment{}, fmt.Errorf("failed to parse environment file %q: %w", filepath.Base(path), err)
	}
	if err := validateID(env.ID, ErrInvalidEnvironmentID); err != nil {
		return Environment{}, fmt.Errorf("environment file %q has invalid id: %w", filepath.Base(path), err)
	}
	env.Variables = normalizeKeyValues(env.Variables)
	return env, nil
}

func resolveActiveEnvironmentID(id string, environments []Environment) string {
	trimmed := strings.TrimSpace(id)
	if trimmed == "" {
		return ""
	}
	for i := range environments {
		if environments[i].ID == trimmed {
			return trimmed
		}
	}
	return ""
}
