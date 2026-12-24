package storage

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func newTestStore(t *testing.T) (*Store, string) {
	t.Helper()
	configPath := filepath.Join(t.TempDir(), "config", "config.json")
	store, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore failed: %v", err)
	}
	return store, configPath
}

func TestStore_UnconfiguredWorkspace(t *testing.T) {
	store, _ := newTestStore(t)

	state, err := store.GetWorkspaceState()
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if state.Status != WorkspaceStatusUnconfigured {
		t.Errorf("expected status %q, got %q", WorkspaceStatusUnconfigured, state.Status)
	}
	if state.Path != "" || state.MissingPath != "" {
		t.Errorf("expected empty paths, got path=%q missingPath=%q", state.Path, state.MissingPath)
	}
	if len(state.Collections) != 0 {
		t.Errorf("expected 0 collections, got %d", len(state.Collections))
	}

	if _, err := store.CreateCollection("Users"); !errors.Is(err, ErrNoWorkspace) {
		t.Errorf("expected ErrNoWorkspace on CreateCollection, got %v", err)
	}
	if _, err := store.ListCollections(); !errors.Is(err, ErrNoWorkspace) {
		t.Errorf("expected ErrNoWorkspace on ListCollections, got %v", err)
	}
}

func TestStore_SelectWorkspaceAndReloadPersistence(t *testing.T) {
	store, configPath := newTestStore(t)
	wsDir := t.TempDir()

	state, err := store.SelectWorkspace(wsDir)
	if err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}
	if state.Status != WorkspaceStatusReady {
		t.Errorf("expected status %q, got %q", WorkspaceStatusReady, state.Status)
	}
	if state.Path != wsDir {
		t.Errorf("expected path %q, got %q", wsDir, state.Path)
	}
	if len(state.Collections) != 0 {
		t.Errorf("expected 0 collections in fresh workspace, got %d", len(state.Collections))
	}

	created, err := store.CreateCollection("  Auth API  ")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}
	if created.Name != "Auth API" {
		t.Errorf("expected trimmed name %q, got %q", "Auth API", created.Name)
	}
	if created.SchemaVersion != SchemaVersion {
		t.Errorf("expected schemaVersion %d, got %d", SchemaVersion, created.SchemaVersion)
	}
	if created.ID == "" {
		t.Fatal("expected non-empty collection ID")
	}

	// Verify file on disk is readable indented JSON with no leftover temp files.
	colPath := filepath.Join(wsDir, CollectionsDirName, created.ID+".json")
	rawBytes, err := os.ReadFile(colPath)
	if err != nil {
		t.Fatalf("expected collection file at %q: %v", colPath, err)
	}
	if !strings.Contains(string(rawBytes), "\n  \"name\": \"Auth API\"") {
		t.Errorf("expected indented readable JSON, got:\n%s", string(rawBytes))
	}
	entries, err := os.ReadDir(filepath.Join(wsDir, CollectionsDirName))
	if err != nil {
		t.Fatalf("ReadDir failed: %v", err)
	}
	if len(entries) != 1 {
		t.Errorf("expected exactly 1 file in collections dir (no leftover temp files), got %d", len(entries))
	}

	// Simulate app restart with a fresh Store instance pointing at the same config.json.
	reloadedStore, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore reload failed: %v", err)
	}
	reloadedState, err := reloadedStore.GetWorkspaceState()
	if err != nil {
		t.Fatalf("reloaded GetWorkspaceState failed: %v", err)
	}
	if reloadedState.Status != WorkspaceStatusReady {
		t.Errorf("expected status %q after reload, got %q", WorkspaceStatusReady, reloadedState.Status)
	}
	if reloadedState.Path != wsDir {
		t.Errorf("expected persisted workspace path %q, got %q", wsDir, reloadedState.Path)
	}
	if len(reloadedState.Collections) != 1 {
		t.Fatalf("expected 1 collection after reload, got %d", len(reloadedState.Collections))
	}
	if reloadedState.Collections[0].ID != created.ID || reloadedState.Collections[0].Name != "Auth API" {
		t.Errorf("unexpected reloaded collection: %+v", reloadedState.Collections[0])
	}
}

func TestStore_CollectionsCRUDAndSorting(t *testing.T) {
	store, configPath := newTestStore(t)
	wsDir := t.TempDir()

	t1 := time.Date(2026, 5, 1, 10, 0, 0, 0, time.UTC)
	t2 := time.Date(2026, 5, 1, 10, 5, 0, 0, time.UTC)
	now := t1
	store.now = func() time.Time { return now }

	if _, err := store.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	zeta, err := store.CreateCollection("Zeta")
	if err != nil {
		t.Fatalf("CreateCollection Zeta failed: %v", err)
	}
	alpha, err := store.CreateCollection("alpha")
	if err != nil {
		t.Fatalf("CreateCollection alpha failed: %v", err)
	}
	beta, err := store.CreateCollection("Beta")
	if err != nil {
		t.Fatalf("CreateCollection Beta failed: %v", err)
	}

	// Verify case-insensitive alphabetical ordering.
	list, err := store.ListCollections()
	if err != nil {
		t.Fatalf("ListCollections failed: %v", err)
	}
	if len(list) != 3 {
		t.Fatalf("expected 3 collections, got %d", len(list))
	}
	gotNames := []string{list[0].Name, list[1].Name, list[2].Name}
	wantNames := []string{"alpha", "Beta", "Zeta"}
	for i := range wantNames {
		if gotNames[i] != wantNames[i] {
			t.Errorf("index %d: expected %q, got %q (all=%v)", i, wantNames[i], gotNames[i], gotNames)
		}
	}

	// Seed a saved request entry into beta's JSON file to verify Rename preserves existing requests.
	betaPath := filepath.Join(wsDir, CollectionsDirName, beta.ID+".json")
	betaWithReq := beta
	betaWithReq.Requests = []SavedRequest{{ID: "req-1", Name: "List items", Method: "GET", URL: "https://api.example.com/items"}}
	if err := writeJSONAtomic(betaPath, betaWithReq); err != nil {
		t.Fatalf("failed to seed request in collection file: %v", err)
	}

	now = t2
	renamed, err := store.RenameCollection(beta.ID, "  Billing API  ")
	if err != nil {
		t.Fatalf("RenameCollection failed: %v", err)
	}
	if renamed.Name != "Billing API" {
		t.Errorf("expected renamed collection %q, got %q", "Billing API", renamed.Name)
	}
	if renamed.CreatedAt != t1.Format(time.RFC3339) {
		t.Errorf("expected CreatedAt preserved (%s), got %s", t1.Format(time.RFC3339), renamed.CreatedAt)
	}
	if renamed.UpdatedAt != t2.Format(time.RFC3339) {
		t.Errorf("expected UpdatedAt updated (%s), got %s", t2.Format(time.RFC3339), renamed.UpdatedAt)
	}
	if len(renamed.Requests) != 1 {
		t.Errorf("expected RenameCollection to preserve 1 request, got %d", len(renamed.Requests))
	}

	// Delete Zeta and confirm file removal + reload persistence.
	if err := store.DeleteCollection(zeta.ID); err != nil {
		t.Fatalf("DeleteCollection failed: %v", err)
	}
	if _, err := os.Stat(filepath.Join(wsDir, CollectionsDirName, zeta.ID+".json")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("expected deleted collection file to be removed, stat err=%v", err)
	}

	// Reload from disk and verify final state.
	reloaded, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore reload failed: %v", err)
	}
	finalList, err := reloaded.ListCollections()
	if err != nil {
		t.Fatalf("reloaded ListCollections failed: %v", err)
	}
	if len(finalList) != 2 {
		t.Fatalf("expected 2 collections after delete, got %d", len(finalList))
	}
	if finalList[0].ID != alpha.ID || finalList[1].ID != beta.ID || finalList[1].Name != "Billing API" {
		t.Errorf("unexpected final collections: %+v", finalList)
	}
}

func TestStore_SwitchWorkspace(t *testing.T) {
	store, configPath := newTestStore(t)
	ws1 := t.TempDir()
	ws2 := t.TempDir()

	if _, err := store.SelectWorkspace(ws1); err != nil {
		t.Fatalf("SelectWorkspace ws1 failed: %v", err)
	}
	if _, err := store.CreateCollection("WS1 Collection"); err != nil {
		t.Fatalf("CreateCollection in ws1 failed: %v", err)
	}

	state2, err := store.SelectWorkspace(ws2)
	if err != nil {
		t.Fatalf("SelectWorkspace ws2 failed: %v", err)
	}
	if state2.Path != ws2 || len(state2.Collections) != 0 {
		t.Errorf("expected empty ws2 state, got %+v", state2)
	}
	if _, err := store.CreateCollection("WS2 Collection"); err != nil {
		t.Fatalf("CreateCollection in ws2 failed: %v", err)
	}

	// Reload should open ws2.
	reloaded, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore reload failed: %v", err)
	}
	state, err := reloaded.GetWorkspaceState()
	if err != nil {
		t.Fatalf("GetWorkspaceState failed: %v", err)
	}
	if state.Path != ws2 || len(state.Collections) != 1 || state.Collections[0].Name != "WS2 Collection" {
		t.Errorf("expected reloaded ws2 with WS2 Collection, got %+v", state)
	}

	// Switch back to ws1 and confirm original collection is still intact.
	backState, err := reloaded.SelectWorkspace(ws1)
	if err != nil {
		t.Fatalf("SelectWorkspace back to ws1 failed: %v", err)
	}
	if len(backState.Collections) != 1 || backState.Collections[0].Name != "WS1 Collection" {
		t.Errorf("expected WS1 Collection intact, got %+v", backState.Collections)
	}
}

func TestStore_MissingWorkspaceFolder(t *testing.T) {
	store, configPath := newTestStore(t)
	parent := t.TempDir()
	wsDir := filepath.Join(parent, "my-workspace")
	if err := os.MkdirAll(wsDir, 0o755); err != nil {
		t.Fatalf("MkdirAll failed: %v", err)
	}

	if _, err := store.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}
	if _, err := store.CreateCollection("Temp"); err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	// Delete the workspace directory out from under the app.
	if err := os.RemoveAll(wsDir); err != nil {
		t.Fatalf("RemoveAll failed: %v", err)
	}

	reloaded, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore reload failed: %v", err)
	}
	state, err := reloaded.GetWorkspaceState()
	if err != nil {
		t.Fatalf("expected graceful missing workspace state, got error: %v", err)
	}
	if state.Status != WorkspaceStatusMissing {
		t.Errorf("expected status %q, got %q", WorkspaceStatusMissing, state.Status)
	}
	if state.MissingPath != wsDir {
		t.Errorf("expected missingPath %q, got %q", wsDir, state.MissingPath)
	}
	if state.Path != "" {
		t.Errorf("expected empty active path when missing, got %q", state.Path)
	}

	if _, err := reloaded.CreateCollection("Should Fail"); !errors.Is(err, ErrWorkspaceNotFound) {
		t.Errorf("expected ErrWorkspaceNotFound on CreateCollection, got %v", err)
	}
	if _, err := reloaded.ListCollections(); !errors.Is(err, ErrWorkspaceNotFound) {
		t.Errorf("expected ErrWorkspaceNotFound on ListCollections, got %v", err)
	}

	// Selecting a new valid folder recovers cleanly.
	newDir := t.TempDir()
	recovered, err := reloaded.SelectWorkspace(newDir)
	if err != nil {
		t.Fatalf("SelectWorkspace recovery failed: %v", err)
	}
	if recovered.Status != WorkspaceStatusReady || recovered.Path != newDir {
		t.Errorf("expected recovered ready state for %q, got %+v", newDir, recovered)
	}
}

func TestStore_ValidationErrors(t *testing.T) {
	store, _ := newTestStore(t)
	wsDir := t.TempDir()

	// Selecting missing directory or a regular file fails explicitly.
	if _, err := store.SelectWorkspace(filepath.Join(wsDir, "does-not-exist")); !errors.Is(err, ErrWorkspaceNotFound) {
		t.Errorf("expected ErrWorkspaceNotFound, got %v", err)
	}

	filePath := filepath.Join(wsDir, "not-a-dir.txt")
	if err := os.WriteFile(filePath, []byte("hello"), 0o600); err != nil {
		t.Fatalf("WriteFile failed: %v", err)
	}
	if _, err := store.SelectWorkspace(filePath); !errors.Is(err, ErrWorkspaceNotDir) {
		t.Errorf("expected ErrWorkspaceNotDir, got %v", err)
	}

	if _, err := store.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	if _, err := store.CreateCollection("   "); !errors.Is(err, ErrInvalidCollectionName) {
		t.Errorf("expected ErrInvalidCollectionName for blank name, got %v", err)
	}

	col, err := store.CreateCollection("Valid")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}

	if _, err := store.RenameCollection(col.ID, "   "); !errors.Is(err, ErrInvalidCollectionName) {
		t.Errorf("expected ErrInvalidCollectionName on rename, got %v", err)
	}
	if _, err := store.RenameCollection("../escape", "Bad"); !errors.Is(err, ErrInvalidCollectionID) {
		t.Errorf("expected ErrInvalidCollectionID for traversal id, got %v", err)
	}
	if _, err := store.RenameCollection("nonexistent-id", "New Name"); !errors.Is(err, ErrCollectionNotFound) {
		t.Errorf("expected ErrCollectionNotFound on rename, got %v", err)
	}
	if err := store.DeleteCollection("../escape"); !errors.Is(err, ErrInvalidCollectionID) {
		t.Errorf("expected ErrInvalidCollectionID on delete, got %v", err)
	}
	if err := store.DeleteCollection("nonexistent-id"); !errors.Is(err, ErrCollectionNotFound) {
		t.Errorf("expected ErrCollectionNotFound on delete, got %v", err)
	}
}

func TestWriteJSONAtomic_OverwritesCleanly(t *testing.T) {
	target := filepath.Join(t.TempDir(), "data.json")
	if err := writeJSONAtomic(target, map[string]string{"v": "1"}); err != nil {
		t.Fatalf("first writeJSONAtomic failed: %v", err)
	}
	if err := writeJSONAtomic(target, map[string]string{"v": "2"}); err != nil {
		t.Fatalf("second writeJSONAtomic failed: %v", err)
	}

	raw, err := os.ReadFile(target)
	if err != nil {
		t.Fatalf("ReadFile failed: %v", err)
	}
	var decoded map[string]string
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("Unmarshal failed: %v", err)
	}
	if decoded["v"] != "2" {
		t.Errorf("expected overwritten value %q, got %q", "2", decoded["v"])
	}
}

func TestStore_AutoSaveDefaultAndPersistence(t *testing.T) {
	store, configPath := newTestStore(t)

	// Missing config.json defaults to auto-save enabled.
	enabled, err := store.GetAutoSave()
	if err != nil {
		t.Fatalf("GetAutoSave failed: %v", err)
	}
	if !enabled {
		t.Errorf("expected default auto-save to be true, got false")
	}

	// Legacy config.json without autoSave key also defaults to true.
	wsDir := t.TempDir()
	legacyJSON := map[string]string{"workspacePath": wsDir}
	if err := writeJSONAtomic(configPath, legacyJSON); err != nil {
		t.Fatalf("failed to write legacy config: %v", err)
	}
	enabled, err = store.GetAutoSave()
	if err != nil {
		t.Fatalf("GetAutoSave on legacy config failed: %v", err)
	}
	if !enabled {
		t.Errorf("expected legacy config without autoSave key to default to true")
	}

	// Disabling auto-save persists across Store reloads and preserves workspacePath.
	updated, err := store.SetAutoSave(false)
	if err != nil {
		t.Fatalf("SetAutoSave(false) failed: %v", err)
	}
	if updated {
		t.Errorf("expected SetAutoSave(false) to return false")
	}

	reloaded, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore reload failed: %v", err)
	}
	enabled, err = reloaded.GetAutoSave()
	if err != nil {
		t.Fatalf("reloaded GetAutoSave failed: %v", err)
	}
	if enabled {
		t.Errorf("expected auto-save to remain false after reload")
	}
	wsState, err := reloaded.GetWorkspaceState()
	if err != nil {
		t.Fatalf("reloaded GetWorkspaceState failed: %v", err)
	}
	if wsState.Status != WorkspaceStatusReady || wsState.Path != wsDir {
		t.Errorf("expected SetAutoSave to preserve workspacePath %q, got %+v", wsDir, wsState)
	}

	// Selecting another workspace preserves autoSave=false.
	wsDir2 := t.TempDir()
	if _, err := reloaded.SelectWorkspace(wsDir2); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}
	enabled, err = reloaded.GetAutoSave()
	if err != nil {
		t.Fatalf("GetAutoSave after SelectWorkspace failed: %v", err)
	}
	if enabled {
		t.Errorf("expected SelectWorkspace to preserve autoSave=false")
	}

	// Re-enabling auto-save persists across reloads.
	updated, err = reloaded.SetAutoSave(true)
	if err != nil {
		t.Fatalf("SetAutoSave(true) failed: %v", err)
	}
	if !updated {
		t.Errorf("expected SetAutoSave(true) to return true")
	}
	reloadedAgain, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore second reload failed: %v", err)
	}
	enabled, err = reloadedAgain.GetAutoSave()
	if err != nil {
		t.Fatalf("second reload GetAutoSave failed: %v", err)
	}
	if !enabled {
		t.Errorf("expected auto-save to remain true after reload")
	}
}

func TestStore_SidebarWidthDefaultClampingAndPersistence(t *testing.T) {
	store, configPath := newTestStore(t)

	// Missing config.json defaults to DefaultSidebarWidth.
	width, err := store.GetSidebarWidth()
	if err != nil {
		t.Fatalf("GetSidebarWidth failed: %v", err)
	}
	if width != DefaultSidebarWidth {
		t.Errorf("expected default sidebar width %d, got %d", DefaultSidebarWidth, width)
	}

	// Legacy config.json without sidebarWidth also defaults to DefaultSidebarWidth.
	wsDir := t.TempDir()
	legacyJSON := map[string]any{"workspacePath": wsDir, "autoSave": false}
	if err := writeJSONAtomic(configPath, legacyJSON); err != nil {
		t.Fatalf("failed to write legacy config: %v", err)
	}
	width, err = store.GetSidebarWidth()
	if err != nil {
		t.Fatalf("GetSidebarWidth on legacy config failed: %v", err)
	}
	if width != DefaultSidebarWidth {
		t.Errorf("expected legacy config sidebar width %d, got %d", DefaultSidebarWidth, width)
	}

	// Setting a valid width persists across reloads and preserves other config fields.
	saved, err := store.SetSidebarWidth(360)
	if err != nil {
		t.Fatalf("SetSidebarWidth(360) failed: %v", err)
	}
	if saved != 360 {
		t.Errorf("expected saved width 360, got %d", saved)
	}

	reloaded, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore reload failed: %v", err)
	}
	width, err = reloaded.GetSidebarWidth()
	if err != nil {
		t.Fatalf("reloaded GetSidebarWidth failed: %v", err)
	}
	if width != 360 {
		t.Errorf("expected persisted sidebar width 360, got %d", width)
	}
	autoSave, err := reloaded.GetAutoSave()
	if err != nil {
		t.Fatalf("reloaded GetAutoSave failed: %v", err)
	}
	if autoSave {
		t.Errorf("expected SetSidebarWidth to preserve autoSave=false")
	}

	// Below-minimum and above-maximum widths are clamped.
	clampedMin, err := reloaded.SetSidebarWidth(50)
	if err != nil {
		t.Fatalf("SetSidebarWidth(50) failed: %v", err)
	}
	if clampedMin != MinSidebarWidth {
		t.Errorf("expected clamped min width %d, got %d", MinSidebarWidth, clampedMin)
	}

	clampedMax, err := reloaded.SetSidebarWidth(1200)
	if err != nil {
		t.Fatalf("SetSidebarWidth(1200) failed: %v", err)
	}
	if clampedMax != MaxSidebarWidth {
		t.Errorf("expected clamped max width %d, got %d", MaxSidebarWidth, clampedMax)
	}
}

func TestStore_ThemeDefaultNormalizationAndPersistence(t *testing.T) {
	store, configPath := newTestStore(t)

	// Missing config.json defaults to DefaultTheme ("dark").
	theme, err := store.GetTheme()
	if err != nil {
		t.Fatalf("GetTheme failed: %v", err)
	}
	if theme != DefaultTheme {
		t.Errorf("expected default theme %q, got %q", DefaultTheme, theme)
	}

	// Legacy config.json without theme key also defaults to DefaultTheme.
	wsDir := t.TempDir()
	legacyJSON := map[string]any{"workspacePath": wsDir, "autoSave": false, "sidebarWidth": 320}
	if err := writeJSONAtomic(configPath, legacyJSON); err != nil {
		t.Fatalf("failed to write legacy config: %v", err)
	}
	theme, err = store.GetTheme()
	if err != nil {
		t.Fatalf("GetTheme on legacy config failed: %v", err)
	}
	if theme != DefaultTheme {
		t.Errorf("expected legacy config theme %q, got %q", DefaultTheme, theme)
	}

	// Setting "light" (case/whitespace insensitive) persists across reloads and preserves other settings.
	saved, err := store.SetTheme("  LIGHT ")
	if err != nil {
		t.Fatalf("SetTheme failed: %v", err)
	}
	if saved != ThemeLight {
		t.Errorf("expected saved theme %q, got %q", ThemeLight, saved)
	}

	reloaded, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore reload failed: %v", err)
	}
	theme, err = reloaded.GetTheme()
	if err != nil {
		t.Fatalf("reloaded GetTheme failed: %v", err)
	}
	if theme != ThemeLight {
		t.Errorf("expected persisted theme %q, got %q", ThemeLight, theme)
	}
	autoSave, err := reloaded.GetAutoSave()
	if err != nil {
		t.Fatalf("reloaded GetAutoSave failed: %v", err)
	}
	if autoSave {
		t.Errorf("expected SetTheme to preserve autoSave=false")
	}
	width, err := reloaded.GetSidebarWidth()
	if err != nil {
		t.Fatalf("reloaded GetSidebarWidth failed: %v", err)
	}
	if width != 320 {
		t.Errorf("expected SetTheme to preserve sidebarWidth=320, got %d", width)
	}

	// Unrecognized values normalize back to DefaultTheme ("dark").
	normalized, err := reloaded.SetTheme("solarized")
	if err != nil {
		t.Fatalf("SetTheme(invalid) failed: %v", err)
	}
	if normalized != DefaultTheme {
		t.Errorf("expected invalid theme to normalize to %q, got %q", DefaultTheme, normalized)
	}
}

func TestStore_CollectionAuthCRUDAndLegacyLoading(t *testing.T) {
	store, configPath := newTestStore(t)
	wsDir := t.TempDir()
	if _, err := store.SelectWorkspace(wsDir); err != nil {
		t.Fatalf("SelectWorkspace failed: %v", err)
	}

	// Newly created collections default to AuthTypeNone.
	col, err := store.CreateCollection("Payments API")
	if err != nil {
		t.Fatalf("CreateCollection failed: %v", err)
	}
	if col.Auth.Type != AuthTypeNone {
		t.Fatalf("expected new collection auth type %q, got %+v", AuthTypeNone, col.Auth)
	}

	// Add a folder and request to ensure UpdateCollectionAuth preserves them.
	folder, err := store.CreateFolder(col.ID, "", "Charges")
	if err != nil {
		t.Fatalf("CreateFolder failed: %v", err)
	}
	req, err := store.CreateRequestInFolder(col.ID, folder.ID, RequestInput{
		Name:   "Create Charge",
		Method: "POST",
		URL:    "https://payments.test/charges",
		Auth:   RequestAuth{Type: AuthTypeInherit},
	})
	if err != nil {
		t.Fatalf("CreateRequestInFolder failed: %v", err)
	}
	if req.Auth.Type != AuthTypeInherit {
		t.Fatalf("expected saved request auth type %q, got %+v", AuthTypeInherit, req.Auth)
	}

	// Update to Bearer auth with a variable placeholder.
	updated, err := store.UpdateCollectionAuth(col.ID, RequestAuth{
		Type:  "  BEARER ",
		Token: "{{payments_token}}",
	})
	if err != nil {
		t.Fatalf("UpdateCollectionAuth bearer failed: %v", err)
	}
	if updated.Auth != (RequestAuth{Type: AuthTypeBearer, Token: "{{payments_token}}"}) {
		t.Errorf("unexpected updated bearer auth: %+v", updated.Auth)
	}
	if updated.TotalFolderCount() != 1 || updated.TotalRequestCount() != 1 {
		t.Errorf("UpdateCollectionAuth did not preserve folders/requests: %+v", updated)
	}

	// Update to Basic auth and verify persistence across Store reload.
	updated, err = store.UpdateCollectionAuth(col.ID, RequestAuth{
		Type:     AuthTypeBasic,
		Username: "{{user}}",
		Password: "{{pass}}",
	})
	if err != nil {
		t.Fatalf("UpdateCollectionAuth basic failed: %v", err)
	}
	if updated.Auth != (RequestAuth{Type: AuthTypeBasic, Username: "{{user}}", Password: "{{pass}}"}) {
		t.Errorf("unexpected updated basic auth: %+v", updated.Auth)
	}

	reloaded, err := NewStore(configPath)
	if err != nil {
		t.Fatalf("NewStore reload failed: %v", err)
	}
	gotAuth, err := reloaded.GetCollectionAuth(col.ID)
	if err != nil {
		t.Fatalf("GetCollectionAuth failed: %v", err)
	}
	if gotAuth != (RequestAuth{Type: AuthTypeBasic, Username: "{{user}}", Password: "{{pass}}"}) {
		t.Errorf("persisted collection auth mismatch: %+v", gotAuth)
	}

	// RenameCollection preserves collection auth.
	renamed, err := reloaded.RenameCollection(col.ID, "Billing API")
	if err != nil {
		t.Fatalf("RenameCollection failed: %v", err)
	}
	if renamed.Auth != (RequestAuth{Type: AuthTypeBasic, Username: "{{user}}", Password: "{{pass}}"}) {
		t.Errorf("RenameCollection lost collection auth: %+v", renamed.Auth)
	}

	// Empty auth type normalizes to AuthTypeNone.
	cleared, err := reloaded.UpdateCollectionAuth(col.ID, RequestAuth{})
	if err != nil {
		t.Fatalf("UpdateCollectionAuth empty failed: %v", err)
	}
	if cleared.Auth.Type != AuthTypeNone {
		t.Errorf("expected empty auth type to normalize to %q, got %+v", AuthTypeNone, cleared.Auth)
	}

	// Validation errors: collection cannot use "inherit" or unknown auth types, or invalid/missing IDs.
	if _, err := reloaded.UpdateCollectionAuth(col.ID, RequestAuth{Type: AuthTypeInherit}); !errors.Is(err, ErrInvalidAuthType) {
		t.Errorf("expected ErrInvalidAuthType for inherit, got %v", err)
	}
	if _, err := reloaded.UpdateCollectionAuth(col.ID, RequestAuth{Type: "oauth2"}); !errors.Is(err, ErrInvalidAuthType) {
		t.Errorf("expected ErrInvalidAuthType for oauth2, got %v", err)
	}
	if _, err := reloaded.UpdateCollectionAuth("../bad", RequestAuth{Type: AuthTypeNone}); !errors.Is(err, ErrInvalidCollectionID) {
		t.Errorf("expected ErrInvalidCollectionID, got %v", err)
	}
	if _, err := reloaded.UpdateCollectionAuth("missing-col", RequestAuth{Type: AuthTypeNone}); !errors.Is(err, ErrCollectionNotFound) {
		t.Errorf("expected ErrCollectionNotFound, got %v", err)
	}
	if _, err := reloaded.GetCollectionAuth("missing-col"); !errors.Is(err, ErrCollectionNotFound) {
		t.Errorf("expected ErrCollectionNotFound on GetCollectionAuth, got %v", err)
	}

	// Legacy collection JSON missing "auth" field loads cleanly with AuthTypeNone.
	legacyID := "legacy-no-auth-col"
	legacyPath := filepath.Join(wsDir, CollectionsDirName, legacyID+".json")
	legacyJSON := `{
		"schemaVersion": 1,
		"id": "legacy-no-auth-col",
		"name": "Legacy Collection",
		"requests": [
			{
				"id": "req-1",
				"name": "Ping",
				"method": "GET",
				"url": "https://legacy.test/ping"
			}
		],
		"createdAt": "2026-01-01T00:00:00Z",
		"updatedAt": "2026-01-01T00:00:00Z"
	}`
	if err := os.WriteFile(legacyPath, []byte(legacyJSON), 0o600); err != nil {
		t.Fatalf("WriteFile legacy collection failed: %v", err)
	}

	legacyAuth, err := reloaded.GetCollectionAuth(legacyID)
	if err != nil {
		t.Fatalf("GetCollectionAuth legacy failed: %v", err)
	}
	if legacyAuth.Type != AuthTypeNone {
		t.Errorf("expected legacy collection without auth field to default to %q, got %+v", AuthTypeNone, legacyAuth)
	}
}

func TestResolveDefaultConfigPath_MigratesLegacyConfig(t *testing.T) {
	baseDir := t.TempDir()
	wsDir := t.TempDir()

	// Fresh install: neither new nor legacy config exists.
	freshPath, err := resolveDefaultConfigPath(baseDir)
	if err != nil {
		t.Fatalf("resolveDefaultConfigPath fresh failed: %v", err)
	}
	expectedNewPath := filepath.Join(baseDir, ConfigDirName, ConfigFileName)
	if freshPath != expectedNewPath {
		t.Fatalf("expected %q, got %q", expectedNewPath, freshPath)
	}
	if _, err := os.Stat(freshPath); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected fresh config not to be created yet, got err=%v", err)
	}

	// Seed legacy RequestMonkey config.json.
	legacyPath := filepath.Join(baseDir, LegacyConfigDirName, ConfigFileName)
	legacyCfg := AppConfig{
		WorkspacePath:       wsDir,
		AutoSave:            false,
		ActiveEnvironmentID: "env-prod",
		SidebarWidth:        340,
		Theme:               ThemeLight,
	}
	if err := saveConfig(legacyPath, legacyCfg); err != nil {
		t.Fatalf("saveConfig legacy failed: %v", err)
	}

	// First launch of Rogue Monkey migrates legacy config.json into RogueMonkey/config.json.
	migratedPath, err := resolveDefaultConfigPath(baseDir)
	if err != nil {
		t.Fatalf("resolveDefaultConfigPath migrate failed: %v", err)
	}
	if migratedPath != expectedNewPath {
		t.Fatalf("expected %q, got %q", expectedNewPath, migratedPath)
	}

	migratedCfg, err := loadConfig(migratedPath)
	if err != nil {
		t.Fatalf("loadConfig migrated failed: %v", err)
	}
	if migratedCfg != legacyCfg {
		t.Errorf("expected migrated config %+v, got %+v", legacyCfg, migratedCfg)
	}

	// Legacy file remains intact as a backup.
	if _, err := os.Stat(legacyPath); err != nil {
		t.Errorf("expected legacy config to remain intact, got err=%v", err)
	}

	// Subsequent launches must not overwrite an existing RogueMonkey/config.json.
	updatedCfg := migratedCfg
	updatedCfg.Theme = ThemeDark
	updatedCfg.SidebarWidth = 260
	if err := saveConfig(migratedPath, updatedCfg); err != nil {
		t.Fatalf("saveConfig updated failed: %v", err)
	}

	if _, err := resolveDefaultConfigPath(baseDir); err != nil {
		t.Fatalf("resolveDefaultConfigPath second launch failed: %v", err)
	}
	reloadedCfg, err := loadConfig(migratedPath)
	if err != nil {
		t.Fatalf("loadConfig reloaded failed: %v", err)
	}
	if reloadedCfg.Theme != ThemeDark || reloadedCfg.SidebarWidth != 260 {
		t.Errorf("expected existing RogueMonkey config to be preserved, got %+v", reloadedCfg)
	}
}
