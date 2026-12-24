package storage

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

const (
	// ConfigDirName is the application directory created inside os.UserConfigDir().
	ConfigDirName = "RogueMonkey"
	// LegacyConfigDirName is the previous application config directory used before renaming to Rogue Monkey.
	LegacyConfigDirName = "RequestMonkey"
	// ConfigFileName is the minimal app configuration filename.
	ConfigFileName = "config.json"

	// DefaultSidebarWidth is the default width (in pixels) of the workspace sidebar.
	DefaultSidebarWidth = 288
	// MinSidebarWidth is the minimum allowed width (in pixels) of the workspace sidebar.
	MinSidebarWidth = 200
	// MaxSidebarWidth is the maximum allowed width (in pixels) of the workspace sidebar.
	MaxSidebarWidth = 480

	// ThemeDark is the softer charcoal dark UI theme.
	ThemeDark = "dark"
	// ThemeLight is the crisp light UI theme.
	ThemeLight = "light"
	// DefaultTheme is the fallback UI theme when unset or unrecognized.
	DefaultTheme = ThemeDark
)

// AppConfig stores minimal application-level preferences outside the workspace folder.
type AppConfig struct {
	WorkspacePath       string `json:"workspacePath"`
	AutoSave            bool   `json:"autoSave"`
	ActiveEnvironmentID string `json:"activeEnvironmentId"`
	SidebarWidth        int    `json:"sidebarWidth,omitempty"`
	Theme               string `json:"theme,omitempty"`
}

func defaultAppConfig() AppConfig {
	return AppConfig{
		AutoSave:     true,
		SidebarWidth: DefaultSidebarWidth,
		Theme:        DefaultTheme,
	}
}

// NormalizeTheme maps any theme string to a supported theme ("dark" or "light"),
// falling back to DefaultTheme when empty or unrecognized.
func NormalizeTheme(theme string) string {
	switch strings.ToLower(strings.TrimSpace(theme)) {
	case ThemeLight:
		return ThemeLight
	case ThemeDark:
		return ThemeDark
	default:
		return DefaultTheme
	}
}

// ClampSidebarWidth constrains a sidebar width in pixels to the supported [MinSidebarWidth, MaxSidebarWidth] range.
func ClampSidebarWidth(width int) int {
	if width < MinSidebarWidth {
		return MinSidebarWidth
	}
	if width > MaxSidebarWidth {
		return MaxSidebarWidth
	}
	return width
}

// DefaultConfigPath resolves the OS-appropriate config.json path via os.UserConfigDir(),
// automatically migrating a legacy RequestMonkey config.json on first launch if present.
func DefaultConfigPath() (string, error) {
	baseDir, err := os.UserConfigDir()
	if err != nil {
		return "", fmt.Errorf("failed to resolve user config directory: %w", err)
	}
	return resolveDefaultConfigPath(baseDir)
}

func resolveDefaultConfigPath(baseDir string) (string, error) {
	newPath := filepath.Join(baseDir, ConfigDirName, ConfigFileName)
	legacyPath := filepath.Join(baseDir, LegacyConfigDirName, ConfigFileName)
	if err := migrateLegacyConfigIfNeeded(newPath, legacyPath); err != nil {
		return "", err
	}
	return newPath, nil
}

// migrateLegacyConfigIfNeeded copies a legacy RequestMonkey config.json into configPath
// when configPath does not exist yet and legacyPath exists and parses cleanly.
// The legacy file is preserved untouched as a backup.
func migrateLegacyConfigIfNeeded(configPath, legacyPath string) error {
	if configPath == "" || legacyPath == "" || configPath == legacyPath {
		return nil
	}
	if _, err := os.Stat(configPath); err == nil {
		return nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("failed to inspect app config %q: %w", configPath, err)
	}

	if _, err := os.Stat(legacyPath); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return fmt.Errorf("failed to inspect legacy app config %q: %w", legacyPath, err)
	}

	cfg, err := loadConfig(legacyPath)
	if err != nil {
		// Do not block startup if the legacy file is corrupt; fall back to defaults.
		return nil
	}
	return saveConfig(configPath, cfg)
}

func loadConfig(path string) (AppConfig, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return defaultAppConfig(), nil
		}
		return AppConfig{}, fmt.Errorf("failed to read app config: %w", err)
	}

	cfg := defaultAppConfig()
	if err := json.Unmarshal(data, &cfg); err != nil {
		return AppConfig{}, fmt.Errorf("failed to parse app config %q: %w", path, err)
	}
	if cfg.SidebarWidth <= 0 {
		cfg.SidebarWidth = DefaultSidebarWidth
	} else {
		cfg.SidebarWidth = ClampSidebarWidth(cfg.SidebarWidth)
	}
	cfg.Theme = NormalizeTheme(cfg.Theme)
	return cfg, nil
}

func saveConfig(path string, cfg AppConfig) error {
	if err := writeJSONAtomic(path, cfg); err != nil {
		return fmt.Errorf("failed to save app config: %w", err)
	}
	return nil
}
