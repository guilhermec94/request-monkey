package storage

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// ImportedCollection summarizes a collection created during an import operation.
type ImportedCollection struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	OriginalName string `json:"originalName"`
	Renamed      bool   `json:"renamed"`
	RequestCount int    `json:"requestCount"`
	FolderCount  int    `json:"folderCount"`
}

// ImportedEnvironment summarizes an environment created during an import operation.
type ImportedEnvironment struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	OriginalName  string `json:"originalName"`
	Renamed       bool   `json:"renamed"`
	VariableCount int    `json:"variableCount"`
}

// ImportResult summarizes a completed collection, environment, or bundle import.
type ImportResult struct {
	Type         string                `json:"type"`
	SourceFormat string                `json:"sourceFormat"`
	Path         string                `json:"path"`
	Collection   *ImportedCollection   `json:"collection,omitempty"`
	Environments []ImportedEnvironment `json:"environments"`
	Warnings     []string              `json:"warnings"`
}

// ImportFile reads, validates, and imports a RequestMonkey JSON export file (collection,
// environment, or bundle), a Postman Collection v2.1 JSON file, or a Postman Environment
// JSON file into the active workspace without overwriting existing items.
func (s *Store) ImportFile(srcPath string) (ImportResult, error) {
	cleanPath, err := validateImportSourcePath(srcPath)
	if err != nil {
		return ImportResult{}, err
	}

	data, err := os.ReadFile(cleanPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return ImportResult{}, fmt.Errorf("%w: %s", ErrImportFileNotFound, cleanPath)
		}
		return ImportResult{}, fmt.Errorf("failed to read import file %q: %w", cleanPath, err)
	}

	doc, sourceFormat, warnings, err := parseAndValidateImportDocument(data)
	if err != nil {
		return ImportResult{}, err
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	wsPath, err := s.activeWorkspaceLocked()
	if err != nil {
		return ImportResult{}, err
	}

	existingCollections, err := s.listCollectionsLocked(wsPath)
	if err != nil {
		return ImportResult{}, err
	}

	existingEnvironments, err := s.listEnvironmentsLocked(wsPath)
	if err != nil {
		return ImportResult{}, err
	}

	existingColNames := make(map[string]struct{}, len(existingCollections))
	existingColIDs := make(map[string]struct{}, len(existingCollections))
	for _, col := range existingCollections {
		existingColNames[normalizeNameKey(col.Name)] = struct{}{}
		existingColIDs[col.ID] = struct{}{}
	}

	existingEnvNames := make(map[string]struct{}, len(existingEnvironments))
	existingEnvIDs := make(map[string]struct{}, len(existingEnvironments))
	for _, env := range existingEnvironments {
		existingEnvNames[normalizeNameKey(env.Name)] = struct{}{}
		existingEnvIDs[env.ID] = struct{}{}
	}

	timestamp := s.now().UTC().Format(time.RFC3339)

	type plannedWrite struct {
		path    string
		payload any
	}

	if warnings == nil {
		warnings = make([]string, 0)
	}

	writes := make([]plannedWrite, 0, 1+len(doc.Environments))
	result := ImportResult{
		Type:         doc.Type,
		SourceFormat: sourceFormat,
		Path:         cleanPath,
		Environments: make([]ImportedEnvironment, 0),
		Warnings:     warnings,
	}

	if doc.Type == ExportTypeCollection || doc.Type == ExportTypeBundle {
		col, summary, err := prepareImportedCollection(*doc.Collection, existingColNames, existingColIDs, timestamp)
		if err != nil {
			return ImportResult{}, err
		}
		writes = append(writes, plannedWrite{
			path:    collectionFilePath(wsPath, col.ID),
			payload: col,
		})
		result.Collection = &summary
	}

	var envsToImport []Environment
	switch doc.Type {
	case ExportTypeEnvironment:
		envsToImport = []Environment{*doc.Environment}
	case ExportTypeBundle:
		envsToImport = doc.Environments
	}

	for _, rawEnv := range envsToImport {
		env, summary, err := prepareImportedEnvironment(rawEnv, existingEnvNames, existingEnvIDs, timestamp)
		if err != nil {
			return ImportResult{}, err
		}
		writes = append(writes, plannedWrite{
			path:    environmentFilePath(wsPath, env.ID),
			payload: env,
		})
		result.Environments = append(result.Environments, summary)
	}

	writtenPaths := make([]string, 0, len(writes))
	for _, w := range writes {
		if err := writeJSONAtomic(w.path, w.payload); err != nil {
			for _, createdPath := range writtenPaths {
				_ = os.Remove(createdPath)
			}
			return ImportResult{}, fmt.Errorf("failed to save imported data: %w", err)
		}
		writtenPaths = append(writtenPaths, w.path)
	}

	return result, nil
}

func validateImportSourcePath(srcPath string) (string, error) {
	trimmed := strings.TrimSpace(srcPath)
	if trimmed == "" {
		return "", ErrInvalidImportPath
	}

	cleanPath := filepath.Clean(trimmed)
	info, err := os.Stat(cleanPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", fmt.Errorf("%w: %s", ErrImportFileNotFound, cleanPath)
		}
		return "", fmt.Errorf("failed to inspect import file %q: %w", cleanPath, err)
	}
	if info.IsDir() {
		return "", fmt.Errorf("%w: %s", ErrImportPathIsDirectory, cleanPath)
	}

	return cleanPath, nil
}

func parseAndValidateImportDocument(data []byte) (ExportDocument, string, []string, error) {
	trimmed := bytes.TrimSpace(bytes.TrimPrefix(data, []byte{0xEF, 0xBB, 0xBF}))
	if len(trimmed) == 0 {
		return ExportDocument{}, "", nil, fmt.Errorf("%w: file is empty", ErrInvalidImportFormat)
	}
	if trimmed[0] != '{' {
		return ExportDocument{}, "", nil, fmt.Errorf("%w: expected a JSON object", ErrInvalidImportFormat)
	}

	var topLevel map[string]json.RawMessage
	if err := json.Unmarshal(trimmed, &topLevel); err != nil {
		return ExportDocument{}, "", nil, fmt.Errorf("%w: %v", ErrInvalidImportFormat, err)
	}

	// Detect Postman Collection or Environment format when there is no RequestMonkey schemaVersion.
	if _, hasSchemaVersion := topLevel["schemaVersion"]; !hasSchemaVersion {
		if _, hasInfo := topLevel["info"]; hasInfo {
			col, env, warnings, err := parseAndConvertPostmanCollection(trimmed)
			if err != nil {
				return ExportDocument{}, "", nil, err
			}
			doc := ExportDocument{
				SchemaVersion: ExportSchemaVersion,
				Type:          ExportTypeCollection,
				Collection:    &col,
			}
			if env != nil {
				doc.Type = ExportTypeBundle
				doc.Environments = []Environment{*env}
			}
			return doc, ImportFormatPostmanV21, warnings, nil
		}
		if isPostmanCollectionV1(topLevel) {
			return ExportDocument{}, "", nil, fmt.Errorf("%w: Postman Collection v1 is not supported (only Postman Collection v2.1 is supported)", ErrUnsupportedImportVersion)
		}
		if isPostmanEnvironment(topLevel) {
			env, warnings, err := parseAndConvertPostmanEnvironment(trimmed)
			if err != nil {
				return ExportDocument{}, "", nil, err
			}
			doc := ExportDocument{
				SchemaVersion: ExportSchemaVersion,
				Type:          ExportTypeEnvironment,
				Environment:   &env,
			}
			return doc, ImportFormatPostmanEnvironment, warnings, nil
		}
	}

	var doc ExportDocument
	if err := json.Unmarshal(trimmed, &doc); err != nil {
		return ExportDocument{}, "", nil, fmt.Errorf("%w: %v", ErrInvalidImportFormat, err)
	}

	if doc.SchemaVersion == 0 {
		return ExportDocument{}, "", nil, fmt.Errorf("%w: missing schemaVersion (expected %d)", ErrUnsupportedImportVersion, ExportSchemaVersion)
	}
	if doc.SchemaVersion != ExportSchemaVersion {
		return ExportDocument{}, "", nil, fmt.Errorf("%w: schemaVersion %d is not supported (supported: %d)", ErrUnsupportedImportVersion, doc.SchemaVersion, ExportSchemaVersion)
	}

	doc.Type = strings.TrimSpace(doc.Type)
	switch doc.Type {
	case ExportTypeCollection:
		if doc.Collection == nil {
			return ExportDocument{}, "", nil, fmt.Errorf("%w: collection export is missing \"collection\" data", ErrInvalidImportFormat)
		}
		if err := validateImportedCollection(*doc.Collection); err != nil {
			return ExportDocument{}, "", nil, err
		}
	case ExportTypeEnvironment:
		if doc.Environment == nil {
			return ExportDocument{}, "", nil, fmt.Errorf("%w: environment export is missing \"environment\" data", ErrInvalidImportFormat)
		}
		if err := validateImportedEnvironment(*doc.Environment, -1); err != nil {
			return ExportDocument{}, "", nil, err
		}
	case ExportTypeBundle:
		if doc.Collection == nil {
			return ExportDocument{}, "", nil, fmt.Errorf("%w: bundle export is missing \"collection\" data", ErrInvalidImportFormat)
		}
		if err := validateImportedCollection(*doc.Collection); err != nil {
			return ExportDocument{}, "", nil, err
		}
		if len(doc.Environments) == 0 {
			return ExportDocument{}, "", nil, fmt.Errorf("%w: bundle export must include at least one environment", ErrInvalidImportFormat)
		}
		for i, env := range doc.Environments {
			if err := validateImportedEnvironment(env, i); err != nil {
				return ExportDocument{}, "", nil, err
			}
		}
	case "":
		return ExportDocument{}, "", nil, fmt.Errorf("%w: missing \"type\" field (expected \"collection\", \"environment\", or \"bundle\")", ErrUnsupportedImportType)
	default:
		return ExportDocument{}, "", nil, fmt.Errorf("%w: %q (expected \"collection\", \"environment\", or \"bundle\")", ErrUnsupportedImportType, doc.Type)
	}

	return doc, ImportFormatRequestMonkey, make([]string, 0), nil
}

func validateImportedCollection(col Collection) error {
	if col.SchemaVersion != 0 && col.SchemaVersion != SchemaVersion {
		return fmt.Errorf("%w: collection schemaVersion %d is not supported (supported: %d)", ErrUnsupportedImportVersion, col.SchemaVersion, SchemaVersion)
	}
	colName := strings.TrimSpace(col.Name)
	if colName == "" {
		return fmt.Errorf("%w: collection name is required", ErrInvalidImportFormat)
	}
	if _, err := validateAndNormalizeCollectionAuth(col.Auth); err != nil {
		return fmt.Errorf("%w: collection %q has %v", ErrInvalidImportFormat, colName, err)
	}
	for i, req := range col.Requests {
		if strings.TrimSpace(req.Name) == "" {
			return fmt.Errorf("%w: request #%d in collection %q is missing a name", ErrInvalidImportFormat, i+1, colName)
		}
	}
	if err := validateImportedFolders(col.Folders, colName, nil); err != nil {
		return err
	}
	return nil
}

func validateImportedFolders(folders []Folder, colName string, parentPath []string) error {
	for i, folder := range folders {
		folderName := strings.TrimSpace(folder.Name)
		if folderName == "" {
			if len(parentPath) > 0 {
				return fmt.Errorf("%w: folder #%d in %q is missing a name", ErrInvalidImportFormat, i+1, strings.Join(parentPath, " / "))
			}
			return fmt.Errorf("%w: folder #%d in collection %q is missing a name", ErrInvalidImportFormat, i+1, colName)
		}

		currentPath := append(append([]string(nil), parentPath...), folderName)
		pathLabel := strings.Join(currentPath, " / ")
		for j, req := range folder.Requests {
			if strings.TrimSpace(req.Name) == "" {
				return fmt.Errorf("%w: request #%d in folder %q is missing a name", ErrInvalidImportFormat, j+1, pathLabel)
			}
		}

		if err := validateImportedFolders(folder.Folders, colName, currentPath); err != nil {
			return err
		}
	}
	return nil
}

func validateImportedEnvironment(env Environment, index int) error {
	if env.SchemaVersion != 0 && env.SchemaVersion != SchemaVersion {
		return fmt.Errorf("%w: environment schemaVersion %d is not supported (supported: %d)", ErrUnsupportedImportVersion, env.SchemaVersion, SchemaVersion)
	}
	if strings.TrimSpace(env.Name) == "" {
		if index >= 0 {
			return fmt.Errorf("%w: environment #%d in bundle is missing a name", ErrInvalidImportFormat, index+1)
		}
		return fmt.Errorf("%w: environment name is required", ErrInvalidImportFormat)
	}
	return nil
}

func prepareImportedCollection(
	raw Collection,
	existingNames map[string]struct{},
	existingIDs map[string]struct{},
	timestamp string,
) (Collection, ImportedCollection, error) {
	colID, err := generateUniqueID(existingIDs)
	if err != nil {
		return Collection{}, ImportedCollection{}, err
	}

	originalName := strings.TrimSpace(raw.Name)
	resolvedName, renamed := resolveUniqueImportName(originalName, existingNames)

	folderIDs := make(map[string]struct{})
	requestIDs := make(map[string]struct{}, raw.TotalRequestCount())

	folders, err := prepareImportedFolders(raw.Folders, folderIDs, requestIDs, timestamp)
	if err != nil {
		return Collection{}, ImportedCollection{}, err
	}

	requests, err := prepareImportedRequests(raw.Requests, requestIDs, timestamp)
	if err != nil {
		return Collection{}, ImportedCollection{}, err
	}

	col := Collection{
		SchemaVersion: SchemaVersion,
		ID:            colID,
		Name:          resolvedName,
		Auth:          normalizeCollectionAuth(raw.Auth),
		Folders:       folders,
		Requests:      requests,
		CreatedAt:     timestamp,
		UpdatedAt:     timestamp,
	}

	summary := ImportedCollection{
		ID:           col.ID,
		Name:         col.Name,
		OriginalName: originalName,
		Renamed:      renamed,
		RequestCount: col.TotalRequestCount(),
		FolderCount:  col.TotalFolderCount(),
	}

	return col, summary, nil
}

func prepareImportedFolders(
	rawFolders []Folder,
	folderIDs map[string]struct{},
	requestIDs map[string]struct{},
	timestamp string,
) ([]Folder, error) {
	if len(rawFolders) == 0 {
		return make([]Folder, 0), nil
	}

	folders := make([]Folder, len(rawFolders))
	for i, rawFolder := range rawFolders {
		folderID, err := generateUniqueID(folderIDs)
		if err != nil {
			return nil, err
		}

		nestedFolders, err := prepareImportedFolders(rawFolder.Folders, folderIDs, requestIDs, timestamp)
		if err != nil {
			return nil, err
		}

		requests, err := prepareImportedRequests(rawFolder.Requests, requestIDs, timestamp)
		if err != nil {
			return nil, err
		}

		folders[i] = Folder{
			ID:        folderID,
			Name:      strings.TrimSpace(rawFolder.Name),
			Folders:   nestedFolders,
			Requests:  requests,
			CreatedAt: timestamp,
			UpdatedAt: timestamp,
		}
	}

	return folders, nil
}

func prepareImportedRequests(
	rawRequests []SavedRequest,
	requestIDs map[string]struct{},
	timestamp string,
) ([]SavedRequest, error) {
	if len(rawRequests) == 0 {
		return make([]SavedRequest, 0), nil
	}

	requests := make([]SavedRequest, len(rawRequests))
	for i, rawReq := range rawRequests {
		reqID, err := generateUniqueID(requestIDs)
		if err != nil {
			return nil, err
		}
		normalized := normalizeSavedRequest(rawReq)
		normalized.ID = reqID
		normalized.Name = strings.TrimSpace(rawReq.Name)
		normalized.CreatedAt = timestamp
		normalized.UpdatedAt = timestamp
		requests[i] = normalized
	}

	return requests, nil
}

func prepareImportedEnvironment(
	raw Environment,
	existingNames map[string]struct{},
	existingIDs map[string]struct{},
	timestamp string,
) (Environment, ImportedEnvironment, error) {
	envID, err := generateUniqueID(existingIDs)
	if err != nil {
		return Environment{}, ImportedEnvironment{}, err
	}

	originalName := strings.TrimSpace(raw.Name)
	resolvedName, renamed := resolveUniqueImportName(originalName, existingNames)

	vars := normalizeKeyValues(raw.Variables)
	env := Environment{
		SchemaVersion: SchemaVersion,
		ID:            envID,
		Name:          resolvedName,
		Variables:     vars,
		CreatedAt:     timestamp,
		UpdatedAt:     timestamp,
	}

	summary := ImportedEnvironment{
		ID:            env.ID,
		Name:          env.Name,
		OriginalName:  originalName,
		Renamed:       renamed,
		VariableCount: len(env.Variables),
	}

	return env, summary, nil
}

func generateUniqueID(existing map[string]struct{}) (string, error) {
	for attempts := 0; attempts < 10; attempts++ {
		id, err := newUUID()
		if err != nil {
			return "", err
		}
		if _, exists := existing[id]; !exists {
			existing[id] = struct{}{}
			return id, nil
		}
	}
	return "", errors.New("failed to generate unique id")
}

func resolveUniqueImportName(baseName string, existingNames map[string]struct{}) (string, bool) {
	trimmed := strings.TrimSpace(baseName)
	key := normalizeNameKey(trimmed)
	if _, exists := existingNames[key]; !exists {
		existingNames[key] = struct{}{}
		return trimmed, false
	}

	candidate := trimmed + " (imported)"
	candidateKey := normalizeNameKey(candidate)
	if _, exists := existingNames[candidateKey]; !exists {
		existingNames[candidateKey] = struct{}{}
		return candidate, true
	}

	for n := 2; ; n++ {
		candidate = fmt.Sprintf("%s (imported %d)", trimmed, n)
		candidateKey = normalizeNameKey(candidate)
		if _, exists := existingNames[candidateKey]; !exists {
			existingNames[candidateKey] = struct{}{}
			return candidate, true
		}
	}
}

func normalizeNameKey(name string) string {
	return strings.ToLower(strings.TrimSpace(name))
}
