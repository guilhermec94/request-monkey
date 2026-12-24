package storage

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Store manages the app's workspace configuration and collection JSON files on disk.
type Store struct {
	mu         sync.Mutex
	configPath string
	now        func() time.Time
}

// NewStore creates a Store backed by the given configPath.
// If configPath is empty, DefaultConfigPath() is used.
func NewStore(configPath string) (*Store, error) {
	if strings.TrimSpace(configPath) == "" {
		resolved, err := DefaultConfigPath()
		if err != nil {
			return nil, err
		}
		configPath = resolved
	}

	return &Store{
		configPath: configPath,
		now:        func() time.Time { return time.Now().UTC() },
	}, nil
}

// GetWorkspaceState reads the persisted workspace configuration, verifies that the folder
// still exists, and loads all collections and environments when ready.
func (s *Store) GetWorkspaceState() (WorkspaceState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	cfg, err := loadConfig(s.configPath)
	if err != nil {
		return WorkspaceState{}, err
	}

	wsPath := strings.TrimSpace(cfg.WorkspacePath)
	if wsPath == "" {
		return WorkspaceState{
			Status:       WorkspaceStatusUnconfigured,
			Collections:  make([]Collection, 0),
			Environments: make([]Environment, 0),
		}, nil
	}

	if err := validateWorkspaceDir(wsPath); err != nil {
		if errors.Is(err, ErrWorkspaceNotFound) || errors.Is(err, ErrWorkspaceNotDir) {
			return WorkspaceState{
				Status:       WorkspaceStatusMissing,
				MissingPath:  wsPath,
				Collections:  make([]Collection, 0),
				Environments: make([]Environment, 0),
			}, nil
		}
		return WorkspaceState{}, err
	}

	collections, err := s.listCollectionsLocked(wsPath)
	if err != nil {
		return WorkspaceState{}, err
	}

	environments, err := s.listEnvironmentsLocked(wsPath)
	if err != nil {
		return WorkspaceState{}, err
	}

	activeEnvID := resolveActiveEnvironmentID(cfg.ActiveEnvironmentID, environments)
	if cfg.ActiveEnvironmentID != activeEnvID {
		cfg.ActiveEnvironmentID = activeEnvID
		if err := saveConfig(s.configPath, cfg); err != nil {
			return WorkspaceState{}, err
		}
	}

	return WorkspaceState{
		Status:              WorkspaceStatusReady,
		Path:                wsPath,
		Collections:         collections,
		Environments:        environments,
		ActiveEnvironmentID: activeEnvID,
	}, nil
}

// SelectWorkspace validates that dirPath is an existing directory, persists it as the active
// workspace in the app config, and returns the loaded WorkspaceState.
func (s *Store) SelectWorkspace(dirPath string) (WorkspaceState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	trimmed := strings.TrimSpace(dirPath)
	if trimmed == "" {
		return WorkspaceState{}, errors.New("workspace folder path is required")
	}

	absPath, err := filepath.Abs(trimmed)
	if err != nil {
		return WorkspaceState{}, fmt.Errorf("invalid workspace path %q: %w", trimmed, err)
	}
	absPath = filepath.Clean(absPath)

	if err := validateWorkspaceDir(absPath); err != nil {
		return WorkspaceState{}, err
	}

	collections, err := s.listCollectionsLocked(absPath)
	if err != nil {
		return WorkspaceState{}, err
	}

	environments, err := s.listEnvironmentsLocked(absPath)
	if err != nil {
		return WorkspaceState{}, err
	}

	cfg, err := loadConfig(s.configPath)
	if err != nil {
		return WorkspaceState{}, err
	}
	cfg.WorkspacePath = absPath
	cfg.ActiveEnvironmentID = resolveActiveEnvironmentID(cfg.ActiveEnvironmentID, environments)
	if err := saveConfig(s.configPath, cfg); err != nil {
		return WorkspaceState{}, err
	}

	return WorkspaceState{
		Status:              WorkspaceStatusReady,
		Path:                absPath,
		Collections:         collections,
		Environments:        environments,
		ActiveEnvironmentID: cfg.ActiveEnvironmentID,
	}, nil
}

// GetAutoSave returns whether auto-save is enabled in the app configuration (default: true).
func (s *Store) GetAutoSave() (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	cfg, err := loadConfig(s.configPath)
	if err != nil {
		return false, err
	}
	return cfg.AutoSave, nil
}

// SetAutoSave persists the auto-save preference in the app configuration.
func (s *Store) SetAutoSave(enabled bool) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	cfg, err := loadConfig(s.configPath)
	if err != nil {
		return false, err
	}
	cfg.AutoSave = enabled
	if err := saveConfig(s.configPath, cfg); err != nil {
		return false, err
	}
	return cfg.AutoSave, nil
}

// GetSidebarWidth returns the persisted sidebar width in pixels (default: DefaultSidebarWidth).
func (s *Store) GetSidebarWidth() (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	cfg, err := loadConfig(s.configPath)
	if err != nil {
		return 0, err
	}
	return cfg.SidebarWidth, nil
}

// SetSidebarWidth clamps and persists the sidebar width in pixels in the app configuration.
func (s *Store) SetSidebarWidth(width int) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	cfg, err := loadConfig(s.configPath)
	if err != nil {
		return 0, err
	}
	cfg.SidebarWidth = ClampSidebarWidth(width)
	if err := saveConfig(s.configPath, cfg); err != nil {
		return 0, err
	}
	return cfg.SidebarWidth, nil
}

// GetTheme returns the persisted UI theme ("dark" or "light", default: DefaultTheme).
func (s *Store) GetTheme() (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	cfg, err := loadConfig(s.configPath)
	if err != nil {
		return "", err
	}
	return NormalizeTheme(cfg.Theme), nil
}

// SetTheme normalizes and persists the UI theme preference in the app configuration.
func (s *Store) SetTheme(theme string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	cfg, err := loadConfig(s.configPath)
	if err != nil {
		return "", err
	}
	cfg.Theme = NormalizeTheme(theme)
	if err := saveConfig(s.configPath, cfg); err != nil {
		return "", err
	}
	return cfg.Theme, nil
}

func (s *Store) activeWorkspaceLocked() (string, error) {
	cfg, err := loadConfig(s.configPath)
	if err != nil {
		return "", err
	}

	wsPath := strings.TrimSpace(cfg.WorkspacePath)
	if wsPath == "" {
		return "", ErrNoWorkspace
	}

	if err := validateWorkspaceDir(wsPath); err != nil {
		return "", err
	}

	return wsPath, nil
}

func validateWorkspaceDir(path string) error {
	info, err := os.Stat(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("%w: %s", ErrWorkspaceNotFound, path)
		}
		return fmt.Errorf("failed to inspect workspace folder %q: %w", path, err)
	}
	if !info.IsDir() {
		return fmt.Errorf("%w: %s", ErrWorkspaceNotDir, path)
	}
	return nil
}
