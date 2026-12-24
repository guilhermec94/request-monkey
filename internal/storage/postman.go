package storage

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
)

type postmanCollection struct {
	Info     *postmanInfo      `json:"info"`
	Item     json.RawMessage   `json:"item"`
	Event    []postmanEvent    `json:"event"`
	Variable []postmanVariable `json:"variable"`
	Auth     *postmanAuth      `json:"auth"`
}

type postmanVariable struct {
	Key      string          `json:"key"`
	Value    json.RawMessage `json:"value"`
	Disabled bool            `json:"disabled"`
}

type postmanEnvironment struct {
	Name                 string          `json:"name"`
	Values               json.RawMessage `json:"values"`
	PostmanVariableScope json.RawMessage `json:"_postman_variable_scope"`
}

type postmanEnvironmentValue struct {
	Key     string          `json:"key"`
	Value   json.RawMessage `json:"value"`
	Type    string          `json:"type"`
	Enabled *bool           `json:"enabled"`
}

type postmanInfo struct {
	Name   string `json:"name"`
	Schema string `json:"schema"`
}

type postmanItem struct {
	Name     string            `json:"name"`
	Item     json.RawMessage   `json:"item"`
	Request  json.RawMessage   `json:"request"`
	Response []json.RawMessage `json:"response"`
	Event    []postmanEvent    `json:"event"`
	Auth     *postmanAuth      `json:"auth"`
}

type postmanEvent struct {
	Listen string         `json:"listen"`
	Script *postmanScript `json:"script"`
}

type postmanScript struct {
	Exec json.RawMessage `json:"exec"`
	Src  json.RawMessage `json:"src"`
}

type postmanAuth struct {
	Type   string          `json:"type"`
	Basic  json.RawMessage `json:"basic"`
	Bearer json.RawMessage `json:"bearer"`
}

type postmanAuthAttribute struct {
	Key   string `json:"key"`
	Value any    `json:"value"`
}

type postmanRequest struct {
	Method string          `json:"method"`
	URL    json.RawMessage `json:"url"`
	Header json.RawMessage `json:"header"`
	Body   *postmanBody    `json:"body"`
	Auth   *postmanAuth    `json:"auth"`
}

type postmanURL struct {
	Raw      string              `json:"raw"`
	Protocol string              `json:"protocol"`
	Host     json.RawMessage     `json:"host"`
	Port     json.RawMessage     `json:"port"`
	Path     json.RawMessage     `json:"path"`
	Query    []postmanQueryParam `json:"query"`
	Hash     string              `json:"hash"`
	Variable []json.RawMessage   `json:"variable"`
}

type postmanQueryParam struct {
	Key      string `json:"key"`
	Value    string `json:"value"`
	Disabled bool   `json:"disabled"`
}

type postmanHeader struct {
	Key      string `json:"key"`
	Value    string `json:"value"`
	Disabled bool   `json:"disabled"`
}

type postmanBody struct {
	Mode       string                 `json:"mode"`
	Raw        string                 `json:"raw"`
	URLEncoded []postmanFormParam     `json:"urlencoded"`
	FormData   []postmanFormDataParam `json:"formdata"`
	Options    *postmanBodyOptions    `json:"options"`
	Disabled   bool                   `json:"disabled"`
}

type postmanBodyOptions struct {
	Raw *postmanRawBodyOptions `json:"raw"`
}

type postmanRawBodyOptions struct {
	Language string `json:"language"`
}

type postmanFormParam struct {
	Key      string `json:"key"`
	Value    string `json:"value"`
	Disabled bool   `json:"disabled"`
}

type postmanFormDataParam struct {
	Key      string          `json:"key"`
	Value    string          `json:"value"`
	Src      json.RawMessage `json:"src"`
	Type     string          `json:"type"`
	Disabled bool            `json:"disabled"`
}

type postmanWarningCollector struct {
	collectionWarnings []string
	folderAuth         []string
	folderScripts      []string
	requestScripts     []string
	requestAuth        []string
	graphqlBodies      []string
	binaryFileBodies   []string
	otherBodies        []string
	examplesRequests   []string
	examplesCount      int
	urlPathVars        []string
	unsupportedMethods []string
	skippedItems       []string
}

func (w *postmanWarningCollector) build() []string {
	out := make([]string, 0, len(w.collectionWarnings)+8)
	out = append(out, w.collectionWarnings...)

	if len(w.folderAuth) > 0 {
		out = append(out, formatGroupedWarning("Folder-level auth was skipped in", "folder", "folders", w.folderAuth))
	}
	if len(w.folderScripts) > 0 {
		out = append(out, formatGroupedWarning("Folder-level scripts were skipped in", "folder", "folders", w.folderScripts))
	}
	if len(w.requestScripts) > 0 {
		out = append(out, formatGroupedWarning("Pre-request/test scripts were skipped in", "request", "requests", w.requestScripts))
	}
	if len(w.requestAuth) > 0 {
		out = append(out, formatGroupedWarning("Unsupported auth was skipped in", "request", "requests", w.requestAuth))
	}
	if len(w.graphqlBodies) > 0 {
		out = append(out, formatGroupedWarning("GraphQL body was skipped in", "request", "requests", w.graphqlBodies))
	}
	if len(w.binaryFileBodies) > 0 {
		out = append(out, formatGroupedWarning("Binary file body was skipped in", "request", "requests", w.binaryFileBodies))
	}
	if len(w.otherBodies) > 0 {
		out = append(out, formatGroupedWarning("Unsupported body mode was skipped in", "request", "requests", w.otherBodies))
	}
	if len(w.examplesRequests) > 0 {
		exampleWord := "examples"
		if w.examplesCount == 1 {
			exampleWord = "example"
		}
		prefix := fmt.Sprintf("Saved %s (%d) were skipped in", exampleWord, w.examplesCount)
		if w.examplesCount == 1 {
			prefix = "Saved example (1) was skipped in"
		}
		out = append(out, formatGroupedWarning(prefix, "request", "requests", w.examplesRequests))
	}
	if len(w.urlPathVars) > 0 {
		out = append(out, formatGroupedWarning("URL path variables were skipped in", "request", "requests", w.urlPathVars))
	}
	if len(w.unsupportedMethods) > 0 {
		out = append(out, formatGroupedWarning("Unsupported HTTP method defaulted to GET in", "request", "requests", w.unsupportedMethods))
	}
	if len(w.skippedItems) > 0 {
		out = append(out, formatGroupedWarning("Malformed items were skipped:", "item", "items", w.skippedItems))
	}

	return out
}

func formatGroupedWarning(prefix, singular, plural string, items []string) string {
	const maxPreview = 5
	noun := plural
	if len(items) == 1 {
		noun = singular
	}

	shown := items
	extra := 0
	if len(items) > maxPreview {
		shown = items[:maxPreview]
		extra = len(items) - maxPreview
	}

	list := strings.Join(shown, ", ")
	if extra > 0 {
		list = fmt.Sprintf("%s, and %d more", list, extra)
	}

	if strings.HasSuffix(prefix, ":") {
		return fmt.Sprintf("%s %d %s (%s).", prefix, len(items), noun, list)
	}
	return fmt.Sprintf("%s %d %s: %s.", prefix, len(items), noun, list)
}

func isPostmanCollectionV1(topLevel map[string]json.RawMessage) bool {
	if _, hasVersion := topLevel["schemaVersion"]; hasVersion {
		return false
	}
	if _, hasType := topLevel["type"]; hasType {
		return false
	}
	_, hasOrder := topLevel["order"]
	_, hasRequests := topLevel["requests"]
	return hasOrder && hasRequests
}

func isPostmanEnvironment(topLevel map[string]json.RawMessage) bool {
	if _, hasVersion := topLevel["schemaVersion"]; hasVersion {
		return false
	}
	if _, hasScope := topLevel["_postman_variable_scope"]; hasScope {
		return true
	}
	if _, hasType := topLevel["type"]; hasType {
		return false
	}
	_, hasValues := topLevel["values"]
	return hasValues
}

func parseAndConvertPostmanEnvironment(data []byte) (Environment, []string, error) {
	var raw postmanEnvironment
	if err := json.Unmarshal(data, &raw); err != nil {
		return Environment{}, nil, fmt.Errorf("%w: %v", ErrInvalidImportFormat, err)
	}

	if hasRawValue(raw.PostmanVariableScope) {
		var scope string
		if err := json.Unmarshal(raw.PostmanVariableScope, &scope); err != nil {
			return Environment{}, nil, fmt.Errorf("%w: Postman \"_postman_variable_scope\" must be a string", ErrInvalidImportFormat)
		}
		scope = strings.TrimSpace(scope)
		if !strings.EqualFold(scope, "environment") {
			return Environment{}, nil, fmt.Errorf("%w: Postman variable scope %q is not supported (only \"environment\" is supported)", ErrUnsupportedImportType, scope)
		}
	}

	envName := strings.TrimSpace(raw.Name)
	if envName == "" {
		return Environment{}, nil, fmt.Errorf("%w: Postman environment name is required", ErrInvalidImportFormat)
	}

	vars := make([]KeyValue, 0)
	secretVars := make([]string, 0)

	trimmedValues := bytes.TrimSpace(raw.Values)
	if len(trimmedValues) > 0 && !bytes.Equal(trimmedValues, []byte("null")) {
		if trimmedValues[0] != '[' {
			return Environment{}, nil, fmt.Errorf("%w: Postman environment \"values\" must be an array", ErrInvalidImportFormat)
		}

		var rawEntries []json.RawMessage
		if err := json.Unmarshal(trimmedValues, &rawEntries); err != nil {
			return Environment{}, nil, fmt.Errorf("%w: Postman environment \"values\" must be an array: %v", ErrInvalidImportFormat, err)
		}

		vars = make([]KeyValue, 0, len(rawEntries))
		for i, entryRaw := range rawEntries {
			entryTrimmed := bytes.TrimSpace(entryRaw)
			if len(entryTrimmed) == 0 || entryTrimmed[0] != '{' {
				return Environment{}, nil, fmt.Errorf("%w: Postman environment variable #%d must be a JSON object", ErrInvalidImportFormat, i+1)
			}

			var v postmanEnvironmentValue
			if err := json.Unmarshal(entryTrimmed, &v); err != nil {
				return Environment{}, nil, fmt.Errorf("%w: invalid Postman environment variable #%d: %v", ErrInvalidImportFormat, i+1, err)
			}

			key := strings.TrimSpace(v.Key)
			val := decodePostmanVariableValue(v.Value)
			if key == "" && val == "" {
				continue
			}

			enabled := true
			if v.Enabled != nil {
				enabled = *v.Enabled
			}

			vars = append(vars, KeyValue{
				Key:     key,
				Value:   val,
				Enabled: enabled,
			})

			if strings.EqualFold(strings.TrimSpace(v.Type), "secret") {
				label := key
				if label == "" {
					label = fmt.Sprintf("#%d", i+1)
				}
				secretVars = append(secretVars, label)
			}
		}
	}

	warnings := make([]string, 0, 1)
	if len(secretVars) > 0 {
		warnings = append(warnings, formatGroupedWarning(
			"Postman secret values were imported as plain text in",
			"variable",
			"variables",
			secretVars,
		))
	}

	env := Environment{
		SchemaVersion: SchemaVersion,
		Name:          envName,
		Variables:     vars,
	}

	return env, warnings, nil
}

func isPostmanV21Schema(schemaURL string) bool {
	lower := strings.ToLower(strings.TrimSpace(schemaURL))
	if lower == "" {
		return false
	}
	if !strings.Contains(lower, "getpostman.com/") && !strings.Contains(lower, "postman.com/") {
		return false
	}
	if !strings.Contains(lower, "/collection/") {
		return false
	}
	return strings.Contains(lower, "/v2.1.0/") || strings.Contains(lower, "/v2.1/")
}

func parseAndConvertPostmanCollection(data []byte) (Collection, *Environment, []string, error) {
	var raw postmanCollection
	if err := json.Unmarshal(data, &raw); err != nil {
		return Collection{}, nil, nil, fmt.Errorf("%w: %v", ErrInvalidImportFormat, err)
	}

	if raw.Info == nil {
		return Collection{}, nil, nil, fmt.Errorf("%w: Postman collection is missing \"info\" object", ErrInvalidImportFormat)
	}

	schema := strings.TrimSpace(raw.Info.Schema)
	if schema == "" {
		return Collection{}, nil, nil, fmt.Errorf("%w: missing Postman collection schema (only Postman Collection v2.1 is supported)", ErrUnsupportedImportVersion)
	}
	if !isPostmanV21Schema(schema) {
		return Collection{}, nil, nil, fmt.Errorf("%w: Postman schema %q is not supported (only Postman Collection v2.1 is supported)", ErrUnsupportedImportVersion, schema)
	}

	colName := strings.TrimSpace(raw.Info.Name)
	if colName == "" {
		return Collection{}, nil, nil, fmt.Errorf("%w: Postman collection name is required", ErrInvalidImportFormat)
	}

	items, err := decodePostmanItems(raw.Item)
	if err != nil {
		return Collection{}, nil, nil, err
	}

	warnings := &postmanWarningCollector{}

	collectionAuth := resolvePostmanParentAuth(raw.Auth, RequestAuth{Type: AuthTypeNone}, func(unsupportedType string) {
		warnings.collectionWarnings = append(warnings.collectionWarnings,
			fmt.Sprintf("Collection-level auth (%s) was skipped.", unsupportedType))
	})

	var env *Environment
	if vars := convertPostmanVariables(raw.Variable); len(vars) > 0 {
		env = &Environment{
			SchemaVersion: SchemaVersion,
			Name:          colName,
			Variables:     vars,
		}
	}

	if listens := activePostmanScriptListens(raw.Event); len(listens) > 0 {
		warnings.collectionWarnings = append(warnings.collectionWarnings,
			fmt.Sprintf("Collection-level scripts (%s) were skipped.", strings.Join(listens, ", ")))
	}

	folders, requests := convertPostmanItemTree(items, nil, nil, warnings)

	col := Collection{
		SchemaVersion: SchemaVersion,
		Name:          colName,
		Auth:          normalizeCollectionAuth(collectionAuth),
		Folders:       folders,
		Requests:      requests,
	}

	return col, env, warnings.build(), nil
}

func convertPostmanVariables(rawVars []postmanVariable) []KeyValue {
	if len(rawVars) == 0 {
		return nil
	}
	vars := make([]KeyValue, 0, len(rawVars))
	for _, v := range rawVars {
		key := strings.TrimSpace(v.Key)
		val := decodePostmanVariableValue(v.Value)
		if key == "" && val == "" {
			continue
		}
		vars = append(vars, KeyValue{
			Key:     key,
			Value:   val,
			Enabled: !v.Disabled,
		})
	}
	return vars
}

func decodePostmanVariableValue(raw json.RawMessage) string {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return ""
	}
	var s string
	if err := json.Unmarshal(trimmed, &s); err == nil {
		return s
	}
	if trimmed[0] == '{' || trimmed[0] == '[' {
		var compact bytes.Buffer
		if err := json.Compact(&compact, trimmed); err == nil {
			return compact.String()
		}
		return string(trimmed)
	}
	dec := json.NewDecoder(bytes.NewReader(trimmed))
	dec.UseNumber()
	var val any
	if err := dec.Decode(&val); err == nil && val != nil {
		return fmt.Sprint(val)
	}
	return ""
}

func decodePostmanItems(raw json.RawMessage) ([]postmanItem, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return nil, nil
	}
	var items []postmanItem
	if err := json.Unmarshal(trimmed, &items); err != nil {
		return nil, fmt.Errorf("%w: Postman \"item\" must be an array: %v", ErrInvalidImportFormat, err)
	}
	return items, nil
}

func convertPostmanItemTree(
	items []postmanItem,
	folderPath []string,
	folderAuthOverride *RequestAuth,
	warnings *postmanWarningCollector,
) ([]Folder, []SavedRequest) {
	folders := make([]Folder, 0)
	requests := make([]SavedRequest, 0)

	for idx, item := range items {
		itemName := strings.TrimSpace(item.Name)
		hasNestedItems := hasRawValue(item.Item)
		hasRequest := hasRawValue(item.Request)

		if hasNestedItems {
			folderName := itemName
			if folderName == "" {
				folderName = fmt.Sprintf("Folder %d", idx+1)
			}
			nextPath := append(append([]string(nil), folderPath...), folderName)
			displayFolder := strings.Join(nextPath, " / ")

			childFolderAuth := folderAuthOverride
			if item.Auth != nil && strings.TrimSpace(item.Auth.Type) != "" {
				parentFallback := RequestAuth{Type: AuthTypeNone}
				if folderAuthOverride != nil {
					parentFallback = *folderAuthOverride
				}
				resolved := resolvePostmanParentAuth(item.Auth, parentFallback, func(unsupportedType string) {
					warnings.folderAuth = append(warnings.folderAuth, fmt.Sprintf("%s (%s)", displayFolder, unsupportedType))
				})
				childFolderAuth = &resolved
			}
			if len(activePostmanScriptListens(item.Event)) > 0 {
				warnings.folderScripts = append(warnings.folderScripts, displayFolder)
			}

			children, err := decodePostmanItems(item.Item)
			if err != nil {
				warnings.skippedItems = append(warnings.skippedItems, displayFolder)
			} else {
				childFolders, childRequests := convertPostmanItemTree(children, nextPath, childFolderAuth, warnings)
				folders = append(folders, Folder{
					Name:     folderName,
					Folders:  childFolders,
					Requests: childRequests,
				})
			}

			if !hasRequest {
				continue
			}
		}

		if !hasRequest {
			label := itemName
			if label == "" {
				label = fmt.Sprintf("#%d", idx+1)
			}
			if len(folderPath) > 0 {
				label = strings.Join(append(append([]string(nil), folderPath...), label), " / ")
			}
			warnings.skippedItems = append(warnings.skippedItems, label)
			continue
		}

		reqName := itemName
		if reqName == "" {
			reqName = "Untitled Request"
		}
		warningLabel := reqName
		if len(folderPath) > 0 {
			warningLabel = strings.Join(append(append([]string(nil), folderPath...), reqName), " / ")
		}

		savedReq, ok := convertPostmanRequestItem(reqName, warningLabel, item, folderAuthOverride, warnings)
		if !ok {
			warnings.skippedItems = append(warnings.skippedItems, warningLabel)
			continue
		}
		requests = append(requests, savedReq)
	}

	return folders, requests
}

func convertPostmanRequestItem(
	name string,
	warningLabel string,
	item postmanItem,
	folderAuthOverride *RequestAuth,
	warnings *postmanWarningCollector,
) (SavedRequest, bool) {
	if len(activePostmanScriptListens(item.Event)) > 0 {
		warnings.requestScripts = append(warnings.requestScripts, warningLabel)
	}
	if len(item.Response) > 0 {
		warnings.examplesRequests = append(warnings.examplesRequests, warningLabel)
		warnings.examplesCount += len(item.Response)
	}

	rawReq := bytes.TrimSpace(item.Request)
	if len(rawReq) == 0 || bytes.Equal(rawReq, []byte("null")) {
		return SavedRequest{}, false
	}

	inheritedAuth := RequestAuth{Type: AuthTypeInherit}
	if folderAuthOverride != nil {
		inheritedAuth = normalizeRequestAuth(*folderAuthOverride)
	}

	// Postman v2.1 allows "request" to be a plain URL string (implies GET).
	if rawReq[0] == '"' {
		var urlStr string
		if err := json.Unmarshal(rawReq, &urlStr); err != nil {
			return SavedRequest{}, false
		}
		return SavedRequest{
			Name:    name,
			Method:  http.MethodGet,
			URL:     strings.TrimSpace(urlStr),
			Params:  make([]KeyValue, 0),
			Headers: make([]KeyValue, 0),
			Body:    RequestBody{Mode: "none", RawType: "json", FormFields: make([]KeyValue, 0), MultipartFields: make([]MultipartField, 0)},
			Auth:    inheritedAuth,
		}, true
	}

	var req postmanRequest
	if err := json.Unmarshal(rawReq, &req); err != nil {
		return SavedRequest{}, false
	}

	method := convertPostmanMethod(req.Method, warningLabel, warnings)
	urlStr, params := convertPostmanURL(req.URL, warningLabel, warnings)
	headers := convertPostmanHeaders(req.Header)
	body := convertPostmanBody(req.Body, headers, warningLabel, warnings)
	auth := convertPostmanAuth(req.Auth, inheritedAuth, warningLabel, warnings)

	return SavedRequest{
		Name:    name,
		Method:  method,
		URL:     urlStr,
		Params:  params,
		Headers: headers,
		Body:    body,
		Auth:    auth,
	}, true
}

func convertPostmanMethod(rawMethod, requestName string, warnings *postmanWarningCollector) string {
	method := strings.ToUpper(strings.TrimSpace(rawMethod))
	if method == "" {
		return http.MethodGet
	}
	switch method {
	case http.MethodGet,
		http.MethodPost,
		http.MethodPut,
		http.MethodPatch,
		http.MethodDelete,
		http.MethodHead,
		http.MethodOptions:
		return method
	default:
		warnings.unsupportedMethods = append(warnings.unsupportedMethods, fmt.Sprintf("%s (%s)", requestName, method))
		return http.MethodGet
	}
}

func convertPostmanURL(raw json.RawMessage, requestName string, warnings *postmanWarningCollector) (string, []KeyValue) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return "", make([]KeyValue, 0)
	}

	if trimmed[0] == '"' {
		var urlStr string
		if err := json.Unmarshal(trimmed, &urlStr); err == nil {
			return strings.TrimSpace(urlStr), make([]KeyValue, 0)
		}
		return "", make([]KeyValue, 0)
	}

	var parsed postmanURL
	if err := json.Unmarshal(trimmed, &parsed); err != nil {
		return "", make([]KeyValue, 0)
	}

	if len(parsed.Variable) > 0 {
		warnings.urlPathVars = append(warnings.urlPathVars, requestName)
	}

	params := make([]KeyValue, 0, len(parsed.Query))
	for _, q := range parsed.Query {
		params = append(params, KeyValue{
			Key:     q.Key,
			Value:   q.Value,
			Enabled: !q.Disabled,
		})
	}

	baseURL := strings.TrimSpace(parsed.Raw)
	if baseURL != "" {
		if len(params) > 0 {
			baseURL = stripQueryFromRawURL(baseURL)
		}
		return baseURL, params
	}

	return buildURLFromPostmanParts(parsed), params
}

func stripQueryFromRawURL(rawURL string) string {
	qIdx := strings.IndexByte(rawURL, '?')
	if qIdx < 0 {
		return rawURL
	}
	hashIdx := strings.IndexByte(rawURL[qIdx:], '#')
	if hashIdx < 0 {
		return rawURL[:qIdx]
	}
	return rawURL[:qIdx] + rawURL[qIdx+hashIdx:]
}

func buildURLFromPostmanParts(u postmanURL) string {
	var b strings.Builder

	protocol := strings.TrimSpace(u.Protocol)
	host := decodePostmanJoinedField(u.Host, ".")
	port := decodePostmanScalarString(u.Port)
	pathPart := decodePostmanPath(u.Path)

	if protocol != "" {
		b.WriteString(strings.TrimSuffix(protocol, "://"))
		b.WriteString("://")
	}
	if host != "" {
		b.WriteString(host)
	}
	if port != "" {
		b.WriteByte(':')
		b.WriteString(port)
	}
	if pathPart != "" {
		if !strings.HasPrefix(pathPart, "/") && b.Len() > 0 {
			b.WriteByte('/')
		}
		b.WriteString(pathPart)
	}
	if hash := strings.TrimSpace(u.Hash); hash != "" {
		if !strings.HasPrefix(hash, "#") {
			b.WriteByte('#')
		}
		b.WriteString(hash)
	}

	return b.String()
}

func decodePostmanJoinedField(raw json.RawMessage, sep string) string {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return ""
	}
	if trimmed[0] == '"' {
		var s string
		if err := json.Unmarshal(trimmed, &s); err == nil {
			return strings.TrimSpace(s)
		}
		return ""
	}
	var parts []string
	if err := json.Unmarshal(trimmed, &parts); err == nil {
		return strings.Join(parts, sep)
	}
	return ""
}

func decodePostmanPath(raw json.RawMessage) string {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return ""
	}
	if trimmed[0] == '"' {
		var s string
		if err := json.Unmarshal(trimmed, &s); err == nil {
			return strings.TrimSpace(s)
		}
		return ""
	}
	var items []json.RawMessage
	if err := json.Unmarshal(trimmed, &items); err != nil {
		return ""
	}
	segments := make([]string, 0, len(items))
	for _, seg := range items {
		segTrimmed := bytes.TrimSpace(seg)
		if len(segTrimmed) == 0 {
			continue
		}
		if segTrimmed[0] == '"' {
			var s string
			if err := json.Unmarshal(segTrimmed, &s); err == nil {
				segments = append(segments, s)
			}
			continue
		}
		var obj struct {
			Value string `json:"value"`
		}
		if err := json.Unmarshal(segTrimmed, &obj); err == nil {
			segments = append(segments, obj.Value)
		}
	}
	return strings.Join(segments, "/")
}

func decodePostmanScalarString(raw json.RawMessage) string {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return ""
	}
	var s string
	if err := json.Unmarshal(trimmed, &s); err == nil {
		return strings.TrimSpace(s)
	}
	var val any
	if err := json.Unmarshal(trimmed, &val); err == nil && val != nil {
		return strings.TrimSpace(fmt.Sprint(val))
	}
	return ""
}

func convertPostmanHeaders(raw json.RawMessage) []KeyValue {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return make([]KeyValue, 0)
	}

	if trimmed[0] == '"' {
		var rawStr string
		if err := json.Unmarshal(trimmed, &rawStr); err != nil {
			return make([]KeyValue, 0)
		}
		out := make([]KeyValue, 0)
		for _, line := range strings.Split(rawStr, "\n") {
			line = strings.TrimSpace(line)
			if line == "" {
				continue
			}
			k, v, ok := strings.Cut(line, ":")
			if !ok {
				continue
			}
			out = append(out, KeyValue{
				Key:     strings.TrimSpace(k),
				Value:   strings.TrimSpace(v),
				Enabled: true,
			})
		}
		return out
	}

	var headers []postmanHeader
	if err := json.Unmarshal(trimmed, &headers); err != nil {
		return make([]KeyValue, 0)
	}

	out := make([]KeyValue, 0, len(headers))
	for _, h := range headers {
		out = append(out, KeyValue{
			Key:     h.Key,
			Value:   h.Value,
			Enabled: !h.Disabled,
		})
	}
	return out
}

func convertPostmanBody(body *postmanBody, headers []KeyValue, requestName string, warnings *postmanWarningCollector) RequestBody {
	empty := RequestBody{
		Mode:            "none",
		RawType:         "json",
		Raw:             "",
		FormFields:      make([]KeyValue, 0),
		MultipartFields: make([]MultipartField, 0),
	}
	if body == nil || body.Disabled {
		return empty
	}

	mode := strings.ToLower(strings.TrimSpace(body.Mode))
	switch mode {
	case "", "none":
		return empty
	case "raw":
		return RequestBody{
			Mode:            "raw",
			RawType:         detectPostmanRawType(body, headers),
			Raw:             body.Raw,
			FormFields:      make([]KeyValue, 0),
			MultipartFields: make([]MultipartField, 0),
		}
	case "urlencoded":
		fields := make([]KeyValue, 0, len(body.URLEncoded))
		for _, f := range body.URLEncoded {
			fields = append(fields, KeyValue{
				Key:     f.Key,
				Value:   f.Value,
				Enabled: !f.Disabled,
			})
		}
		return RequestBody{
			Mode:            "x-www-form-urlencoded",
			RawType:         "json",
			FormFields:      fields,
			MultipartFields: make([]MultipartField, 0),
		}
	case "formdata":
		fields := make([]MultipartField, 0, len(body.FormData))
		for _, f := range body.FormData {
			fieldType := strings.ToLower(strings.TrimSpace(f.Type))
			if fieldType == "file" {
				paths := decodePostmanFileSources(f.Src)
				if len(paths) == 0 {
					fields = append(fields, MultipartField{
						Key:     f.Key,
						Type:    "file",
						Value:   "",
						Enabled: !f.Disabled,
					})
				} else {
					for _, p := range paths {
						fields = append(fields, MultipartField{
							Key:     f.Key,
							Type:    "file",
							Value:   p,
							Enabled: !f.Disabled,
						})
					}
				}
				continue
			}
			fields = append(fields, MultipartField{
				Key:     f.Key,
				Type:    "text",
				Value:   f.Value,
				Enabled: !f.Disabled,
			})
		}
		return RequestBody{
			Mode:            "multipart/form-data",
			RawType:         "json",
			FormFields:      make([]KeyValue, 0),
			MultipartFields: fields,
		}
	case "graphql":
		warnings.graphqlBodies = append(warnings.graphqlBodies, requestName)
		return empty
	case "file":
		warnings.binaryFileBodies = append(warnings.binaryFileBodies, requestName)
		return empty
	default:
		warnings.otherBodies = append(warnings.otherBodies, fmt.Sprintf("%s (%s)", requestName, mode))
		return empty
	}
}

func detectPostmanRawType(body *postmanBody, headers []KeyValue) string {
	if body.Options != nil && body.Options.Raw != nil {
		switch strings.ToLower(strings.TrimSpace(body.Options.Raw.Language)) {
		case "json":
			return "json"
		case "xml":
			return "xml"
		case "text", "html", "javascript":
			return "text"
		}
	}

	for _, h := range headers {
		if !h.Enabled || !strings.EqualFold(strings.TrimSpace(h.Key), "Content-Type") {
			continue
		}
		ct := strings.ToLower(h.Value)
		if strings.Contains(ct, "json") {
			return "json"
		}
		if strings.Contains(ct, "xml") {
			return "xml"
		}
		if strings.Contains(ct, "text/") {
			return "text"
		}
	}

	return "text"
}

func decodePostmanFileSources(raw json.RawMessage) []string {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return nil
	}
	if trimmed[0] == '"' {
		var s string
		if err := json.Unmarshal(trimmed, &s); err == nil && s != "" {
			return []string{s}
		}
		return nil
	}
	var list []string
	if err := json.Unmarshal(trimmed, &list); err == nil {
		out := make([]string, 0, len(list))
		for _, s := range list {
			if s != "" {
				out = append(out, s)
			}
		}
		return out
	}
	return nil
}

func resolvePostmanParentAuth(auth *postmanAuth, inherited RequestAuth, onUnsupported func(string)) RequestAuth {
	if auth == nil {
		return normalizeRequestAuth(inherited)
	}

	authType := strings.ToLower(strings.TrimSpace(auth.Type))
	switch authType {
	case "":
		return normalizeRequestAuth(inherited)
	case "noauth":
		return RequestAuth{Type: "none"}
	case "basic":
		attrs := decodePostmanAuthAttributes(auth.Basic)
		return RequestAuth{
			Type:     "basic",
			Username: attrs["username"],
			Password: attrs["password"],
		}
	case "bearer":
		attrs := decodePostmanAuthAttributes(auth.Bearer)
		return RequestAuth{
			Type:  "bearer",
			Token: attrs["token"],
		}
	default:
		if onUnsupported != nil {
			onUnsupported(authType)
		}
		return RequestAuth{Type: "none"}
	}
}

func convertPostmanAuth(auth *postmanAuth, inherited RequestAuth, requestName string, warnings *postmanWarningCollector) RequestAuth {
	return resolvePostmanParentAuth(auth, inherited, func(unsupportedType string) {
		warnings.requestAuth = append(warnings.requestAuth, fmt.Sprintf("%s (%s)", requestName, unsupportedType))
	})
}

func decodePostmanAuthAttributes(raw json.RawMessage) map[string]string {
	out := make(map[string]string)
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return out
	}

	// Standard Postman v2.1 format: [{"key": "token", "value": "...", "type": "string"}]
	if trimmed[0] == '[' {
		var attrs []postmanAuthAttribute
		if err := json.Unmarshal(trimmed, &attrs); err == nil {
			for _, attr := range attrs {
				key := strings.ToLower(strings.TrimSpace(attr.Key))
				if key == "" || attr.Value == nil {
					continue
				}
				if strVal, ok := attr.Value.(string); ok {
					out[key] = strVal
				} else {
					out[key] = fmt.Sprint(attr.Value)
				}
			}
		}
		return out
	}

	// Graceful fallback if an exporter emits an object map (e.g. {"username": "...", "password": "..."}).
	if trimmed[0] == '{' {
		var obj map[string]any
		if err := json.Unmarshal(trimmed, &obj); err == nil {
			for k, v := range obj {
				key := strings.ToLower(strings.TrimSpace(k))
				if key == "" || v == nil {
					continue
				}
				if strVal, ok := v.(string); ok {
					out[key] = strVal
				} else {
					out[key] = fmt.Sprint(v)
				}
			}
		}
	}

	return out
}

func activePostmanScriptListens(events []postmanEvent) []string {
	seen := make(map[string]struct{})
	out := make([]string, 0, len(events))
	for _, ev := range events {
		if !postmanScriptHasContent(ev.Script) {
			continue
		}
		listen := strings.TrimSpace(ev.Listen)
		if listen == "" {
			listen = "script"
		}
		if _, exists := seen[listen]; !exists {
			seen[listen] = struct{}{}
			out = append(out, listen)
		}
	}
	return out
}

func postmanScriptHasContent(script *postmanScript) bool {
	if script == nil {
		return false
	}

	execTrimmed := bytes.TrimSpace(script.Exec)
	if len(execTrimmed) > 0 && !bytes.Equal(execTrimmed, []byte("null")) {
		switch execTrimmed[0] {
		case '"':
			var s string
			if err := json.Unmarshal(execTrimmed, &s); err == nil && strings.TrimSpace(s) != "" {
				return true
			}
		case '[':
			var lines []string
			if err := json.Unmarshal(execTrimmed, &lines); err == nil {
				for _, line := range lines {
					if strings.TrimSpace(line) != "" {
						return true
					}
				}
			}
		}
	}

	srcTrimmed := bytes.TrimSpace(script.Src)
	if len(srcTrimmed) > 0 && !bytes.Equal(srcTrimmed, []byte("null")) {
		switch srcTrimmed[0] {
		case '"':
			var s string
			if err := json.Unmarshal(srcTrimmed, &s); err == nil && strings.TrimSpace(s) != "" {
				return true
			}
		case '{':
			var obj struct {
				Raw string `json:"raw"`
			}
			if err := json.Unmarshal(srcTrimmed, &obj); err == nil && strings.TrimSpace(obj.Raw) != "" {
				return true
			}
		}
	}

	return false
}

func hasRawValue(raw json.RawMessage) bool {
	trimmed := bytes.TrimSpace(raw)
	return len(trimmed) > 0 && !bytes.Equal(trimmed, []byte("null"))
}
