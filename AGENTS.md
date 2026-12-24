# RequestMonkey
Lightweight, local-first desktop alternative to Postman, built with Wails v3 (Go) and React + TypeScript (Vite).

## Commands
- Dev (hot reload): `wails3 dev`
- Production build: `wails3 build` (outputs binary to `bin/`)
- Regenerate TS bindings: `wails3 generate bindings -clean=true -ts -i`
- Go tests: `go test ./...`
- Go vet: `go vet ./...`
- Frontend typecheck: `cd frontend && npx tsc --noEmit`
- Frontend build: `npm --prefix frontend run build`

## Documentation map (read on demand)
- `docs/SPEC.md` — product vision, MVP requirements, non-goals, and technical decisions.
- `docs/BACKLOG.md` — ordered list of vertical slices and acceptance criteria.
- `HANDOFF.md` — current state and next step from the previous session.

## Wails v3 rules (do not use v2 patterns)
- Use `github.com/wailsapp/wails/v3/pkg/application` with `application.New` and `application.NewService`. Never use `wails.Run` or `options.App` from v2.
- The CLI and build system use `wails3` and `Taskfile.yml` (there is no `wails.json`).
- Bindings are generated in `frontend/bindings/` (there is no `frontend/src/wailsjs/`). **Never edit files inside `frontend/bindings/`.**
- In the frontend, import the runtime from `@wailsio/runtime` (never `wailsjs/runtime`).
- Whenever you change exported structs or method signatures in `services/`, run `wails3 generate bindings -clean=true -ts -i` before `tsc --noEmit` (since `wails3 dev` is not running in the background during checks).
- If unsure about any Wails v3 API, consult the official documentation at `wails.io` instead of guessing.

## Architecture
- Execute all HTTP requests in Go (`internal/httpclient`), never via `fetch` in the frontend.
- `internal/` must stay pure Go — do not import `wails/v3` packages.
- `services/` is a thin adapter layer; only exported methods (PascalCase) are exposed to the frontend.
- Do not use `panic` in application code; return explicit `(value, error)` pairs.
- Do not add new Go or npm dependencies without prior approval.

## Workflow
- **One slice at a time.** Never implement multiple items from `docs/BACKLOG.md` in the same session.
- **Plan before editing.** Present a short plan (files to touch, approach, tests) and wait for approval.
- **Keep changes scoped.** Do not refactor outside the current slice.
- **Verify before finishing.** Run the relevant checks and tests (Go and frontend) and report the actual output.
- **Commits require approval.** Summarize what changed and pause so I can review `git diff`. Only commit after confirmation, using Conventional Commits.
- **No silent assumptions.** If a requirement is ambiguous or an architectural decision is missing, stop and ask.
- **Language.** Keep all code, comments, commit messages, documentation, and `HANDOFF.md` updates in English.