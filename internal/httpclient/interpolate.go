package httpclient

import (
	"regexp"
	"strings"
)

var placeholderPattern = regexp.MustCompile(`\{\{\s*([^{}\s]+)\s*\}\}`)

// VariableResolver resolves a single placeholder variable name to its string value.
// Returning ok == false marks the placeholder as unresolved.
type VariableResolver func(name string) (string, bool)

// InterpolateRequest returns a copy of req with built-in dynamic variables and
// {{var_name}} placeholders from vars resolved in a single pass, along with any
// unique unresolved variable names in order of first appearance. Built-in dynamic
// variables ($uuid, $timestamp, $isoTimestamp, $randomInt) take precedence over vars.
// Input slices are never mutated.
func InterpolateRequest(req Request, vars map[string]string) (Request, []string) {
	return InterpolateRequestWithResolver(req, ChainVariableResolvers(
		DefaultDynamicVariableResolver(),
		MapVariableResolver(vars),
	))
}

// InterpolateRequestWithResolver returns a copy of req with {{var_name}} placeholders
// resolved via resolve in a single pass, along with any unique unresolved variable
// names in order of first appearance. Input slices are never mutated.
func InterpolateRequestWithResolver(req Request, resolve VariableResolver) (Request, []string) {
	p := &requestInterpolator{
		resolve: resolve,
	}

	out := req
	out.URL = p.replace(req.URL)
	out.QueryParams = p.replaceKeyValues(req.QueryParams)
	out.Headers = p.replaceKeyValues(req.Headers)
	out.Body = p.replaceBody(req.Body)
	out.Auth = p.replaceAuth(req.Auth)

	if len(p.unresolved) == 0 {
		return out, make([]string, 0)
	}
	return out, p.unresolved
}

type requestInterpolator struct {
	resolve    VariableResolver
	unresolved []string
	seen       map[string]struct{}
}

func (p *requestInterpolator) recordUnresolved(name string) {
	if p.seen == nil {
		p.seen = make(map[string]struct{})
	}
	if _, exists := p.seen[name]; exists {
		return
	}
	p.seen[name] = struct{}{}
	p.unresolved = append(p.unresolved, name)
}

func (p *requestInterpolator) replace(input string) string {
	if !strings.Contains(input, "{{") {
		return input
	}

	matches := placeholderPattern.FindAllStringSubmatchIndex(input, -1)
	if len(matches) == 0 {
		return input
	}

	var b strings.Builder
	b.Grow(len(input))
	last := 0

	for _, m := range matches {
		b.WriteString(input[last:m[0]])
		name := input[m[2]:m[3]]

		var (
			val string
			ok  bool
		)
		if p.resolve != nil {
			val, ok = p.resolve(name)
		}
		if ok {
			b.WriteString(val)
		} else {
			p.recordUnresolved(name)
			b.WriteString(input[m[0]:m[1]])
		}

		last = m[1]
	}

	b.WriteString(input[last:])
	return b.String()
}

func (p *requestInterpolator) replaceKeyValues(items []KeyValue) []KeyValue {
	if items == nil {
		return nil
	}
	result := make([]KeyValue, len(items))
	for i, item := range items {
		if item.Enabled {
			item.Key = p.replace(item.Key)
			item.Value = p.replace(item.Value)
		}
		result[i] = item
	}
	return result
}

func cloneKeyValues(items []KeyValue) []KeyValue {
	if items == nil {
		return nil
	}
	result := make([]KeyValue, len(items))
	copy(result, items)
	return result
}

func cloneMultipartFields(items []MultipartField) []MultipartField {
	if items == nil {
		return nil
	}
	result := make([]MultipartField, len(items))
	copy(result, items)
	return result
}

func (p *requestInterpolator) replaceBody(body Body) Body {
	out := Body{
		Mode:            body.Mode,
		RawType:         body.RawType,
		Raw:             body.Raw,
		FormFields:      cloneKeyValues(body.FormFields),
		MultipartFields: cloneMultipartFields(body.MultipartFields),
	}

	mode := strings.ToLower(strings.TrimSpace(body.Mode))
	switch mode {
	case BodyModeRaw:
		out.Raw = p.replace(body.Raw)
	case BodyModeFormURLEncoded:
		out.FormFields = p.replaceKeyValues(body.FormFields)
	case BodyModeMultipart:
		if body.MultipartFields != nil {
			out.MultipartFields = make([]MultipartField, len(body.MultipartFields))
			for i, field := range body.MultipartFields {
				fieldType := strings.ToLower(strings.TrimSpace(field.Type))
				if field.Enabled && (fieldType == "" || fieldType == MultipartFieldTypeText) {
					field.Key = p.replace(field.Key)
					field.Value = p.replace(field.Value)
				}
				out.MultipartFields[i] = field
			}
		}
	}

	return out
}

func (p *requestInterpolator) replaceAuth(auth Auth) Auth {
	out := auth
	authType := strings.ToLower(strings.TrimSpace(auth.Type))
	switch authType {
	case AuthTypeBasic:
		out.Username = p.replace(auth.Username)
		out.Password = p.replace(auth.Password)
	case AuthTypeBearer:
		out.Token = p.replace(auth.Token)
	}
	return out
}
