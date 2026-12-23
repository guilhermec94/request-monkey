# Handoff

- **Last completed slice:** v1 MVP Complete (Slice 13) + Cross-platform Release Pipeline + Custom Branding/Icons
- **Commit:** pending (`docs: update HANDOFF after v1 release pipeline and branding`; previous: `645ee78`)
- **Current state:**
  - All 13 v1 MVP slices in `docs/BACKLOG.md` are complete and verified (`8c2d07c`), with app version bumped to `1.0.0` (`cb2bbb1`).
  - **Release & CI workflows:**
    - `.github/workflows/ci.yml` runs Go lint/vet/tests/bindings, frontend typecheck/tests/build, `scripts/bump-version.test.mjs`, and desktop builds on `ubuntu-latest` + `windows-latest` (with optional `macos-15` via `workflow_dispatch` -> `include_macos`).
    - `.github/workflows/release.yml` supports both `workflow_dispatch` (`patch`/`minor`/`major`/`custom`, `prerelease`, `draft`, optional `include_macos`) and `v*.*.*` tag pushes. Builds Windows NSIS installer + portable `.exe`, Linux `.deb` + `.rpm` + `.AppImage` (with full GTK 4 runtime modules `libgtk-4-bin` and `libgtk-4-media-gstreamer` so `linuxdeploy-plugin-gtk` finds `/usr/lib/x86_64-linux-gnu/gtk-4.0`), and optional macOS Universal `.dmg` (`macos-15`), then publishes a GitHub Release with `SHA256SUMS.txt` and auto-generated notes.
    - `scripts/bump-version.mjs` + `scripts/bump-version.test.mjs` keep all 8 version manifests in sync (`build/config.yml`, `build/windows/info.json`, `build/windows/nsis/wails_tools.nsh`, `build/darwin/Info.plist`, `build/darwin/Info.dev.plist`, `build/linux/nfpm/nfpm.yaml`, `frontend/package.json`, `frontend/package-lock.json`).
  - **Branding & Docs:**
    - Replaced default Wails `W` assets (`build/darwin/Assets.car`, `build/appicon.icon/`) with custom RequestMonkey logo (`build/appicon.png`, regenerated `build/windows/icon.ico` and `build/darwin/icons.icns`, `frontend/public/logo.png` in top bar & favicon, and `docs/logo.png` in `README.md`).
    - `README.md` updated with all v1 MVP features, Download & Install instructions per OS pointing to GitHub Releases, GTK 4 Linux prerequisites, and CI/Release documentation.
  - Full verification (`go vet ./...`, `go test -count=1 ./...`, `npm --prefix frontend test` 31/31, `node --test scripts/bump-version.test.mjs` 6/6, `npx tsc --noEmit`, `wails3 build`) passes cleanly.
- **Decisions made:**
  - macOS builds in CI and Release are opt-in (`include_macos`, default `false`, targeting `macos-15`) to avoid GitHub-hosted macOS runner queue delays blocking pushes and releases.
  - Single `.github/workflows/release.yml` handles both `workflow_dispatch` and `push: tags: ['v*.*.*']` because pushing a tag with `GITHUB_TOKEN` does not trigger another tag-push workflow.
  - Keep user-supplied transparent PNG logos unmodified (`build/appicon.png` / `frontend/public/logo.png` from emblem, `docs/logo.png` from full brand logo).
- **Exact next step:**
  1. Optional: cut a release with the new logo (`v1.0.1` via **Actions -> Release -> Run workflow** -> `patch`, or re-tag `v1.0.0`), and optionally add app screenshots to `docs/screenshots/` + `README.md`.
  2. Begin planning **v2 — OpenAPI specification viewer** slices in `docs/BACKLOG.md` before starting implementation.
- **Relevant files:**
  - `.github/workflows/ci.yml`
  - `.github/workflows/release.yml`
  - `scripts/bump-version.mjs`
  - `scripts/bump-version.test.mjs`
  - `README.md`
  - `docs/BACKLOG.md`
  - `docs/SPEC.md`
  - `docs/logo.png`
  - `build/appicon.png`
  - `frontend/public/logo.png`
