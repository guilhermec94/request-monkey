# Handoff

- **Last completed work:** Rebrand / rename from **RequestMonkey** to **Rogue Monkey** (`RogueMonkey` / `rogue-monkey`) + new app/README logos (previous slice: Slice 24 — In-place updates in Windows & Linux installers)
- **Commit:** `feat: rename application to Rogue Monkey with new logos and migration support` (previous: `feat: support in-place upgrades in Windows NSIS and Linux installers`)
- **Current state:**
  - **v1 MVP (Slices 01–13)** and **v2 Slices 14–24** in `docs/BACKLOG.md` are complete and verified.
  - **Rogue Monkey Rename & Branding:**
    - **Logos & Icons:** Resized new source logos into `build/appicon.png` (1024×1024), `frontend/public/logo.png` (128×128), and `docs/logo.png` (512×512), regenerated `build/windows/icon.ico` and `build/darwin/icons.icns`, and removed the temporary root source PNGs.
    - **Go Module & Backend (`go.mod`, `main.go`, `internal/`, `services/`):** Renamed module to `github.com/guilhermec94/rogue-monkey`, updated app/window identity to `RogueMonkey` / `Rogue Monkey`, renamed native import format constant to `ImportFormatRogueMonkey` (`"roguemonkey"`), and updated `internal/storage/config.go` to `<UserConfigDir>/RogueMonkey/config.json` with automatic first-launch migration from legacy `<UserConfigDir>/RequestMonkey/config.json` (preserving the legacy file intact).
    - **Frontend & Wails v3 Bindings:** Regenerated `frontend/bindings/` for `github.com/guilhermec94/rogue-monkey`, updated all frontend imports, `frontend/package.json` (`rogue-monkey-frontend`), `frontend/index.html`, `windowTitle.ts` (`Rogue Monkey`), `theme.ts` (`rogue-monkey:theme` with fallback read from legacy `request-monkey:theme`), drag MIME type, and modal/tooltip copy.
    - **Build, Packaging, Installers, & Workflows:** Updated `Taskfile.yml`, `build/config.yml`, Windows manifests/info/MSIX/`wails_tools.nsh`, macOS `Info*.plist`, Linux `desktop` & `nfpm.yaml` (with `replaces: [request-monkey]` and `conflicts: [request-monkey]`), `.github/workflows/release.yml` (`RogueMonkey-*` artifacts), and `build/windows/nsis/project.nsi` (seamless legacy `RequestMonkey` detection, running-process handling for both `rogue-monkey.exe` and `request-monkey.exe`, and post-install cleanup of legacy shortcuts/binaries/Uninstall registry key while preserving `%APPDATA%\RequestMonkey\config.json` for auto-migration).
    - **Docs & Tests:** Updated `README.md`, `AGENTS.md`, `LICENSE`, `docs/SPEC.md`, `scripts/bump-version.test.mjs`, `scripts/installer-scripts.test.mjs`, and added unit tests for legacy config migration and theme key fallback.
- **Decisions made:**
  - Full rename including `go.mod` (`github.com/guilhermec94/rogue-monkey`) and GitHub repository URLs (assuming the GitHub repo is renamed to `rogue-monkey`).
  - Automatic first-launch migration from `<UserConfigDir>/RequestMonkey/config.json` → `<UserConfigDir>/RogueMonkey/config.json` (leaving the legacy file as a safe backup) and localStorage fallback read from `request-monkey:theme` → `rogue-monkey:theme`.
  - Seamless replacement of legacy `RequestMonkey` installations on both Linux (`replaces`/`conflicts` in `nfpm.yaml`) and Windows (legacy Uninstall detection + safe cleanup in `project.nsi`).
- **Exact next step:**
  1. All planned v1 and v2 slices plus the Rogue Monkey rebrand are complete. Next is scoping and planning v3 (OpenAPI specification viewer) or cutting a release after renaming the GitHub repository to `rogue-monkey`.
- **Relevant files:**
  - `go.mod`, `main.go`, `main_test.go`
  - `internal/storage/config.go`, `internal/storage/store_test.go`
  - `build/config.yml`, `build/windows/nsis/project.nsi`, `build/linux/nfpm/nfpm.yaml`
  - `.github/workflows/release.yml`
  - `README.md`, `docs/SPEC.md`, `AGENTS.md`, `LICENSE`
