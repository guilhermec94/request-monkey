package httpclient

import (
	"reflect"
	"testing"
)

func TestInterpolateRequest_AllFieldsAndNonMutation(t *testing.T) {
	vars := map[string]string{
		"base_url":    "https://api.example.com",
		"version":     "v2",
		"param_key":   "filter",
		"param_val":   "active",
		"header_key":  "X-Tenant",
		"header_val":  "acme",
		"user_name":   "alice",
		"user_pass":   "s3cr3t",
		"bearer_tok":  "tok-123",
		"raw_name":    "Monkey",
		"form_key":    "grant_type",
		"form_val":    "client_credentials",
		"mp_text_key": "caption",
		"mp_text_val": "hello world",
	}

	t.Run("url, params, headers, raw body, basic auth", func(t *testing.T) {
		orig := Request{
			Method: "POST",
			URL:    "{{base_url}}/{{ version }}/items",
			QueryParams: []KeyValue{
				{Key: "{{param_key}}", Value: "{{param_val}}", Enabled: true},
				{Key: "{{disabled_param_key}}", Value: "{{disabled_param_val}}", Enabled: false},
			},
			Headers: []KeyValue{
				{Key: "{{header_key}}", Value: "{{ header_val }}", Enabled: true},
				{Key: "X-Skip", Value: "{{disabled_header_val}}", Enabled: false},
			},
			Body: Body{
				Mode:    BodyModeRaw,
				RawType: RawTypeJSON,
				Raw:     `{"name":"{{raw_name}}","version":"{{version}}"}`,
				// Inactive body fields with unresolved placeholders should not be touched or reported.
				FormFields: []KeyValue{
					{Key: "unused", Value: "{{inactive_form}}", Enabled: true},
				},
			},
			Auth: Auth{
				Type:     AuthTypeBasic,
				Username: "{{user_name}}",
				Password: "{{user_pass}}",
				Token:    "{{inactive_bearer}}",
			},
		}

		snapshot := Request{
			Method:      orig.Method,
			URL:         orig.URL,
			QueryParams: append([]KeyValue(nil), orig.QueryParams...),
			Headers:     append([]KeyValue(nil), orig.Headers...),
			Body: Body{
				Mode:       orig.Body.Mode,
				RawType:    orig.Body.RawType,
				Raw:        orig.Body.Raw,
				FormFields: append([]KeyValue(nil), orig.Body.FormFields...),
			},
			Auth: orig.Auth,
		}

		got, unresolved := InterpolateRequest(orig, vars)
		if len(unresolved) != 0 {
			t.Fatalf("expected no unresolved variables, got %v", unresolved)
		}

		if got.URL != "https://api.example.com/v2/items" {
			t.Errorf("unexpected URL: %q", got.URL)
		}
		if got.QueryParams[0] != (KeyValue{Key: "filter", Value: "active", Enabled: true}) {
			t.Errorf("unexpected enabled query param: %+v", got.QueryParams[0])
		}
		if got.QueryParams[1] != (KeyValue{Key: "{{disabled_param_key}}", Value: "{{disabled_param_val}}", Enabled: false}) {
			t.Errorf("disabled query param should remain untouched: %+v", got.QueryParams[1])
		}
		if got.Headers[0] != (KeyValue{Key: "X-Tenant", Value: "acme", Enabled: true}) {
			t.Errorf("unexpected enabled header: %+v", got.Headers[0])
		}
		if got.Headers[1] != (KeyValue{Key: "X-Skip", Value: "{{disabled_header_val}}", Enabled: false}) {
			t.Errorf("disabled header should remain untouched: %+v", got.Headers[1])
		}
		if got.Body.Raw != `{"name":"Monkey","version":"v2"}` {
			t.Errorf("unexpected raw body: %q", got.Body.Raw)
		}
		if got.Body.FormFields[0].Value != "{{inactive_form}}" {
			t.Errorf("inactive form field should remain untouched: %+v", got.Body.FormFields[0])
		}
		if got.Auth.Username != "alice" || got.Auth.Password != "s3cr3t" {
			t.Errorf("unexpected basic auth: %+v", got.Auth)
		}
		if got.Auth.Token != "{{inactive_bearer}}" {
			t.Errorf("inactive bearer token should remain untouched: %q", got.Auth.Token)
		}

		// Verify original request and its slices were not mutated.
		if !reflect.DeepEqual(orig, snapshot) {
			t.Fatalf("original request was mutated:\ngot:  %+v\nwant: %+v", orig, snapshot)
		}
	})

	t.Run("urlencoded body and bearer auth", func(t *testing.T) {
		orig := Request{
			Method: "POST",
			URL:    "{{base_url}}/token",
			Body: Body{
				Mode: BodyModeFormURLEncoded,
				Raw:  `{"ignored":"{{inactive_raw}}"}`,
				FormFields: []KeyValue{
					{Key: "{{form_key}}", Value: "{{form_val}}", Enabled: true},
					{Key: "disabled", Value: "{{disabled_form}}", Enabled: false},
				},
			},
			Auth: Auth{
				Type:     AuthTypeBearer,
				Username: "{{inactive_user}}",
				Token:    "{{bearer_tok}}",
			},
		}

		got, unresolved := InterpolateRequest(orig, vars)
		if len(unresolved) != 0 {
			t.Fatalf("expected no unresolved variables, got %v", unresolved)
		}
		if got.Body.FormFields[0] != (KeyValue{Key: "grant_type", Value: "client_credentials", Enabled: true}) {
			t.Errorf("unexpected form field: %+v", got.Body.FormFields[0])
		}
		if got.Body.FormFields[1].Value != "{{disabled_form}}" {
			t.Errorf("disabled form field should stay untouched: %+v", got.Body.FormFields[1])
		}
		if got.Body.Raw != `{"ignored":"{{inactive_raw}}"}` {
			t.Errorf("inactive raw body should stay untouched: %q", got.Body.Raw)
		}
		if got.Auth.Token != "tok-123" {
			t.Errorf("unexpected bearer token: %q", got.Auth.Token)
		}
		if orig.Body.FormFields[0].Value != "{{form_val}}" {
			t.Errorf("original form fields were mutated: %+v", orig.Body.FormFields[0])
		}
	})

	t.Run("multipart text fields interpolated while file fields untouched", func(t *testing.T) {
		orig := Request{
			Method: "POST",
			URL:    "{{base_url}}/upload",
			Body: Body{
				Mode: BodyModeMultipart,
				MultipartFields: []MultipartField{
					{Key: "{{mp_text_key}}", Type: MultipartFieldTypeText, Value: "{{mp_text_val}}", Enabled: true},
					{Key: "file_field", Type: MultipartFieldTypeFile, Value: "/tmp/{{not_a_var}}/doc.txt", Enabled: true},
					{Key: "disabled_text", Type: MultipartFieldTypeText, Value: "{{disabled_mp}}", Enabled: false},
				},
			},
			Auth: Auth{
				Type:  AuthTypeNone,
				Token: "{{inactive_auth}}",
			},
		}

		got, unresolved := InterpolateRequest(orig, vars)
		if len(unresolved) != 0 {
			t.Fatalf("expected no unresolved variables, got %v", unresolved)
		}
		if got.Body.MultipartFields[0] != (MultipartField{Key: "caption", Type: MultipartFieldTypeText, Value: "hello world", Enabled: true}) {
			t.Errorf("unexpected multipart text field: %+v", got.Body.MultipartFields[0])
		}
		if got.Body.MultipartFields[1] != (MultipartField{Key: "file_field", Type: MultipartFieldTypeFile, Value: "/tmp/{{not_a_var}}/doc.txt", Enabled: true}) {
			t.Errorf("multipart file field should remain untouched: %+v", got.Body.MultipartFields[1])
		}
		if got.Body.MultipartFields[2].Value != "{{disabled_mp}}" {
			t.Errorf("disabled multipart field should remain untouched: %+v", got.Body.MultipartFields[2])
		}
		if orig.Body.MultipartFields[0].Value != "{{mp_text_val}}" {
			t.Errorf("original multipart fields were mutated: %+v", orig.Body.MultipartFields[0])
		}
	})
}

func TestInterpolateRequest_UnresolvedAndNoEnvironment(t *testing.T) {
	req := Request{
		Method: "GET",
		URL:    "{{base_url}}/users/{{user_id}}?dup={{base_url}}",
		Headers: []KeyValue{
			{Key: "X-Custom", Value: "{{header_var}}", Enabled: true},
			{Key: "X-Known", Value: "{{known}}", Enabled: true},
		},
		Body: Body{
			Mode: BodyModeRaw,
			Raw:  `{"a":"{{missing_body}}","empty":"{{}}","spaced":"{{not a var}}"}`,
		},
		Auth: Auth{
			Type:  AuthTypeBearer,
			Token: "{{missing_token}}",
		},
	}

	t.Run("partial vars reports only missing in order of first appearance", func(t *testing.T) {
		got, unresolved := InterpolateRequest(req, map[string]string{
			"known":   "ok",
			"user_id": "42",
		})

		if got.URL != "{{base_url}}/users/42?dup={{base_url}}" {
			t.Errorf("unexpected URL: %q", got.URL)
		}
		if got.Headers[1].Value != "ok" {
			t.Errorf("expected known header to resolve, got %q", got.Headers[1].Value)
		}
		if got.Body.Raw != `{"a":"{{missing_body}}","empty":"{{}}","spaced":"{{not a var}}"}` {
			t.Errorf("unexpected raw body: %q", got.Body.Raw)
		}

		wantUnresolved := []string{"base_url", "header_var", "missing_body", "missing_token"}
		if !reflect.DeepEqual(unresolved, wantUnresolved) {
			t.Errorf("unresolved mismatch:\ngot:  %v\nwant: %v", unresolved, wantUnresolved)
		}
	})

	t.Run("nil vars (no active environment) leaves all placeholders intact", func(t *testing.T) {
		got, unresolved := InterpolateRequest(req, nil)
		if got.URL != req.URL {
			t.Errorf("expected URL unchanged, got %q", got.URL)
		}
		if got.Headers[1].Value != "{{known}}" {
			t.Errorf("expected header unchanged, got %q", got.Headers[1].Value)
		}
		wantUnresolved := []string{"base_url", "user_id", "header_var", "known", "missing_body", "missing_token"}
		if !reflect.DeepEqual(unresolved, wantUnresolved) {
			t.Errorf("unresolved mismatch:\ngot:  %v\nwant: %v", unresolved, wantUnresolved)
		}
	})
}

func TestInterpolateRequest_SinglePassNoRecursion(t *testing.T) {
	req := Request{
		Method: "GET",
		URL:    "https://example.com/{{first}}",
	}

	got, unresolved := InterpolateRequest(req, map[string]string{
		"first":  "{{second}}",
		"second": "should-not-expand",
	})
	if len(unresolved) != 0 {
		t.Fatalf("expected no unresolved variables, got %v", unresolved)
	}
	if got.URL != "https://example.com/{{second}}" {
		t.Errorf("expected single-pass replacement without recursion, got %q", got.URL)
	}
}

func TestInterpolateRequest_BuiltinDynamicVariables(t *testing.T) {
	req := Request{
		Method: "POST",
		URL:    "{{base_url}}/items/{{$uuid}}",
		QueryParams: []KeyValue{
			{Key: "ts", Value: "{{$timestamp}}", Enabled: true},
			{Key: "rand", Value: "{{$randomInt}}", Enabled: true},
		},
		Headers: []KeyValue{
			{Key: "X-Request-Id", Value: "{{ $uuid }}", Enabled: true},
			{Key: "X-Sent-At", Value: "{{$isoTimestamp}}", Enabled: true},
			{Key: "X-Unknown-Dynamic", Value: "{{$unknown}}", Enabled: true},
		},
		Body: Body{
			Mode:    BodyModeRaw,
			RawType: RawTypeJSON,
			Raw:     `{"id":"{{$uuid}}","n":{{$randomInt}}}`,
		},
		Auth: Auth{
			Type:  AuthTypeBearer,
			Token: "tok-{{$uuid}}",
		},
	}

	t.Run("works with nil vars (no active environment)", func(t *testing.T) {
		got, unresolved := InterpolateRequest(req, nil)
		wantUnresolved := []string{"base_url", "$unknown"}
		if !reflect.DeepEqual(unresolved, wantUnresolved) {
			t.Fatalf("unresolved mismatch: got %v, want %v", unresolved, wantUnresolved)
		}
		if got.Headers[2].Value != "{{$unknown}}" {
			t.Errorf("expected unknown dynamic var to stay literal, got %q", got.Headers[2].Value)
		}
		if !uuidV4Pattern.MatchString(got.Headers[0].Value) {
			t.Errorf("expected X-Request-Id to be UUID v4, got %q", got.Headers[0].Value)
		}
		if !isoTimestampPattern.MatchString(got.Headers[1].Value) {
			t.Errorf("expected X-Sent-At to be ISO-8601 UTC, got %q", got.Headers[1].Value)
		}
		if req.URL != "{{base_url}}/items/{{$uuid}}" {
			t.Errorf("original request was mutated: %q", req.URL)
		}
	})

	t.Run("built-in dynamic variables take precedence over env vars and generate fresh values per occurrence and execution", func(t *testing.T) {
		vars := map[string]string{
			"base_url": "https://api.example.com",
			"$uuid":    "env-override-should-not-win",
		}

		first, unresolved1 := InterpolateRequest(req, vars)
		second, unresolved2 := InterpolateRequest(req, vars)

		wantUnresolved := []string{"$unknown"}
		if !reflect.DeepEqual(unresolved1, wantUnresolved) {
			t.Fatalf("first unresolved mismatch: got %v, want %v", unresolved1, wantUnresolved)
		}
		if !reflect.DeepEqual(unresolved2, wantUnresolved) {
			t.Fatalf("second unresolved mismatch: got %v, want %v", unresolved2, wantUnresolved)
		}

		if first.Headers[0].Value == "env-override-should-not-win" {
			t.Errorf("expected built-in $uuid to take precedence over env map")
		}
		if first.URL == second.URL {
			t.Errorf("expected fresh $uuid across executions, both got %q", first.URL)
		}
		if first.Headers[0].Value == second.Headers[0].Value {
			t.Errorf("expected fresh X-Request-Id across executions, both got %q", first.Headers[0].Value)
		}
		if first.Auth.Token == second.Auth.Token {
			t.Errorf("expected fresh Auth.Token across executions, both got %q", first.Auth.Token)
		}
	})
}
