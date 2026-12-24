package services

import "github.com/guilhermec94/request-monkey/internal/storage"

func toWorkspaceState(state storage.WorkspaceState) WorkspaceState {
	return WorkspaceState{
		Status:              state.Status,
		Path:                state.Path,
		MissingPath:         state.MissingPath,
		Collections:         toCollectionSummaries(state.Collections),
		Environments:        toEnvironments(state.Environments),
		ActiveEnvironmentID: state.ActiveEnvironmentID,
	}
}

func toEnvironments(items []storage.Environment) []Environment {
	result := make([]Environment, len(items))
	for i, item := range items {
		result[i] = toEnvironment(item)
	}
	return result
}

func toEnvironment(env storage.Environment) Environment {
	return Environment{
		ID:        env.ID,
		Name:      env.Name,
		Variables: fromStorageKeyValues(env.Variables),
		CreatedAt: env.CreatedAt,
		UpdatedAt: env.UpdatedAt,
	}
}

func toStorageEnvironmentInput(input EnvironmentInput) storage.EnvironmentInput {
	return storage.EnvironmentInput{
		Name:      input.Name,
		Variables: toStorageKeyValues(input.Variables),
	}
}

func toCollectionSummaries(items []storage.Collection) []CollectionSummary {
	result := make([]CollectionSummary, len(items))
	for i, item := range items {
		result[i] = toCollectionSummary(item)
	}
	return result
}

func toSavedRequestSummaries(items []storage.SavedRequest) []SavedRequestSummary {
	requests := make([]SavedRequestSummary, len(items))
	for i, req := range items {
		requests[i] = SavedRequestSummary{
			ID:        req.ID,
			Name:      req.Name,
			Method:    req.Method,
			URL:       req.URL,
			CreatedAt: req.CreatedAt,
			UpdatedAt: req.UpdatedAt,
		}
	}
	return requests
}

func toFolderSummaries(items []storage.Folder) []FolderSummary {
	folders := make([]FolderSummary, len(items))
	for i, folder := range items {
		folders[i] = toFolderSummary(folder)
	}
	return folders
}

func toFolderSummary(folder storage.Folder) FolderSummary {
	return FolderSummary{
		ID:           folder.ID,
		Name:         folder.Name,
		RequestCount: folder.TotalRequestCount(),
		Folders:      toFolderSummaries(folder.Folders),
		Requests:     toSavedRequestSummaries(folder.Requests),
		CreatedAt:    folder.CreatedAt,
		UpdatedAt:    folder.UpdatedAt,
	}
}

func toCollectionSummary(col storage.Collection) CollectionSummary {
	return CollectionSummary{
		ID:           col.ID,
		Name:         col.Name,
		Auth:         fromStorageAuth(col.Auth),
		RequestCount: col.TotalRequestCount(),
		FolderCount:  col.TotalFolderCount(),
		Folders:      toFolderSummaries(col.Folders),
		Requests:     toSavedRequestSummaries(col.Requests),
		CreatedAt:    col.CreatedAt,
		UpdatedAt:    col.UpdatedAt,
	}
}

func fromStorageAuth(auth storage.RequestAuth) HTTPAuth {
	return HTTPAuth{
		Type:     auth.Type,
		Username: auth.Username,
		Password: auth.Password,
		Token:    auth.Token,
	}
}

func toStorageAuth(auth HTTPAuth) storage.RequestAuth {
	return storage.RequestAuth{
		Type:     auth.Type,
		Username: auth.Username,
		Password: auth.Password,
		Token:    auth.Token,
	}
}

func toSavedRequest(req storage.SavedRequest) SavedRequest {
	return SavedRequest{
		ID:      req.ID,
		Name:    req.Name,
		Method:  req.Method,
		URL:     req.URL,
		Params:  fromStorageKeyValues(req.Params),
		Headers: fromStorageKeyValues(req.Headers),
		Body: HTTPBody{
			Mode:            req.Body.Mode,
			RawType:         req.Body.RawType,
			Raw:             req.Body.Raw,
			FormFields:      fromStorageKeyValues(req.Body.FormFields),
			MultipartFields: fromStorageMultipartFields(req.Body.MultipartFields),
		},
		Auth:      fromStorageAuth(req.Auth),
		CreatedAt: req.CreatedAt,
		UpdatedAt: req.UpdatedAt,
	}
}

func toStorageRequestInput(input SaveRequestInput) storage.RequestInput {
	return storage.RequestInput{
		Name:    input.Name,
		Method:  input.Method,
		URL:     input.URL,
		Params:  toStorageKeyValues(input.Params),
		Headers: toStorageKeyValues(input.Headers),
		Body: storage.RequestBody{
			Mode:            input.Body.Mode,
			RawType:         input.Body.RawType,
			Raw:             input.Body.Raw,
			FormFields:      toStorageKeyValues(input.Body.FormFields),
			MultipartFields: toStorageMultipartFields(input.Body.MultipartFields),
		},
		Auth: toStorageAuth(input.Auth),
	}
}

func fromStorageKeyValues(items []storage.KeyValue) []KeyValue {
	result := make([]KeyValue, len(items))
	for i, item := range items {
		result[i] = KeyValue{
			Key:     item.Key,
			Value:   item.Value,
			Enabled: item.Enabled,
		}
	}
	return result
}

func toStorageKeyValues(items []KeyValue) []storage.KeyValue {
	result := make([]storage.KeyValue, len(items))
	for i, item := range items {
		result[i] = storage.KeyValue{
			Key:     item.Key,
			Value:   item.Value,
			Enabled: item.Enabled,
		}
	}
	return result
}

func fromStorageMultipartFields(items []storage.MultipartField) []MultipartField {
	result := make([]MultipartField, len(items))
	for i, item := range items {
		result[i] = MultipartField{
			Key:     item.Key,
			Type:    item.Type,
			Value:   item.Value,
			Enabled: item.Enabled,
		}
	}
	return result
}

func toStorageMultipartFields(items []MultipartField) []storage.MultipartField {
	result := make([]storage.MultipartField, len(items))
	for i, item := range items {
		result[i] = storage.MultipartField{
			Key:     item.Key,
			Type:    item.Type,
			Value:   item.Value,
			Enabled: item.Enabled,
		}
	}
	return result
}

func toImportResult(res storage.ImportResult) ImportResult {
	var col *ImportedCollection
	if res.Collection != nil {
		col = &ImportedCollection{
			ID:           res.Collection.ID,
			Name:         res.Collection.Name,
			OriginalName: res.Collection.OriginalName,
			Renamed:      res.Collection.Renamed,
			RequestCount: res.Collection.RequestCount,
			FolderCount:  res.Collection.FolderCount,
		}
	}

	envs := make([]ImportedEnvironment, len(res.Environments))
	for i, env := range res.Environments {
		envs[i] = ImportedEnvironment{
			ID:            env.ID,
			Name:          env.Name,
			OriginalName:  env.OriginalName,
			Renamed:       env.Renamed,
			VariableCount: env.VariableCount,
		}
	}

	warnings := make([]string, len(res.Warnings))
	copy(warnings, res.Warnings)

	return ImportResult{
		Type:         res.Type,
		SourceFormat: res.SourceFormat,
		Path:         res.Path,
		Collection:   col,
		Environments: envs,
		Warnings:     warnings,
	}
}
