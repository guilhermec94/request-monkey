# Handoff

- **Last completed slice:** Slice 03: HTTP methods, query params & response headers
- **Commit:** `7574518` (`feat: support HTTP methods, query params, custom headers, and response headers`)
- **Current state:** Pure-Go `internal/httpclient` (`DefaultTimeout = 30s`) supports `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, and `OPTIONS` (defaulting empty method to `GET` and rejecting unknown methods), merges enabled query params cleanly while preserving existing URL params/duplicate keys/empty values, sends enabled custom headers (mapping `Host` to `httpReq.Host`), and returns deterministically sorted response headers (`[]Header`, preserving multi-value headers like `Set-Cookie`). `services/http_service.go` maps frontend DTOs (`HTTPRequest`, `HTTPResponse`, `KeyValue`, `HTTPHeader`) and exposes `SendRequest`/`CancelRequest` via interface-based Wails v3 bindings. The frontend includes a reusable `frontend/src/components/KeyValueTable.tsx` component, a color-coded HTTP method selector, interactive `Params`/`Headers` request tabs (with active counts), and `Body`/`Headers` response tabs. Full verification pipeline (`wails3 generate bindings -clean=true -ts -i`, `go test ./...`, `go vet ./...`, `cd frontend; npx tsc --noEmit`, `npm --prefix frontend run build`) passes cleanly.
- **Decisions made:**
  - Kept frontend-facing DTOs in `services/http_service.go` decoupled from `internal/httpclient`.
  - Returned response headers as an ordered `[]Header` (`{ key, value }`) slice rather than a `map[string]string` so multi-value headers (e.g., multiple `Set-Cookie` headers) are preserved without loss.
  - Ignored disabled rows and rows with empty trimmed keys for both query params and request headers, while keeping empty parameter values intact (`?flag=`).
  - Always regenerate TS bindings with `wails3 generate bindings -clean=true -ts -i` (interface-based), use `import type` for model types, and pass plain objects to service methods.
- **Exact next step:** Start **Slice 04: Request body & formatted JSON response** — get approval before adding CodeMirror 6 npm dependencies (`AGENTS.md` rule); extend `internal/httpclient` and `services/http_service.go` to support request body modes (`none`, `raw` with JSON/Text/XML auto `Content-Type` unless manually overridden, and `x-www-form-urlencoded`); regenerate TS bindings; enable the `Body` tab in the request editor; integrate CodeMirror 6 for raw body editing and response viewing with JSON syntax highlighting and a Raw/Pretty toggle; and add `httptest` coverage for body payloads and `Content-Type` precedence.
- **Relevant files:**
  - `internal/httpclient/client.go`
  - `internal/httpclient/client_test.go`
  - `services/http_service.go`
  - `services/http_service_test.go`
  - `frontend/src/components/KeyValueTable.tsx`
  - `frontend/src/App.tsx`
  - `docs/BACKLOG.md`
  - `docs/SPEC.md`
