# VS Code Marketplace publication — EnvLens

Created 2026-12-24 KST.

| Item | Value |
| --- | --- |
| Marketplace URL | https://marketplace.visualstudio.com/items?itemName=ohtoson.envlens-pro |
| Extension ID | `ohtoson.envlens-pro` |
| Display name | EnvLens — .env Sync, Drift Guard & Schema Validator |
| Publisher | **Ohtoson** (`ohtoson`) — same publisher as ContextPack (1호기) and SecretGuard (2호기) |
| Publisher account | Microsoft account `gaiceson@gmail.com` (browser session was signed in) |
| Publisher profile | https://marketplace.visualstudio.com/manage/publishers/ohtoson |
| Published version | **1.0.0** (2026-12-24, Public / validated since 09:43 KST) |
| Pricing label | `Free` (Freemium: Free core + Pro unlock via Gumroad license, `$19` one-time) |
| Categories | Linters, Other |
| Tags | config, devops, dotenv, env schema, environment variables |
| Repository / Homepage / Issues | https://github.com/gaiceson/envlens-vscode (+ `/issues`) |
| License | MIT |
| VSIX | `envlens-1.0.0.vsix` (9 files, 53.64 KB / 54,926 bytes; manifest `Id="envlens-pro"`, `Publisher="ohtoson"`, `Version="1.0.0"`) |
| Listing HTTP check | `GET https://marketplace.visualstudio.com/items?itemName=ohtoson.envlens-pro` → **200** |
| Gallery API | `flags: validated, public`, version 1.0.0 (`evidence/vscode-marketplace-gallery-api.json`) |

## Naming note — why the extension id is `ohtoson.envlens-pro`

The first upload attempt with `package.json` `"name": "envlens"` was rejected by the Marketplace:

> The extension 'envlens' already exists in the Marketplace. Please use a different 'name' in the package.json file.

(A gallery search shows only `envlens.envlens-python` and no exact `envlens` entry, so the conflicting record is not publicly listed; extension names are global on the Marketplace, as with SecretGuard 2호기 where `secretguard` collided.)

The package was renamed to **`envlens-pro`** (extension id `ohtoson.envlens-pro`). Changes made for the rename:
- `package.json`: `"name": "envlens-pro"`
- `src/config.ts`: `EXTENSION_ID = "ohtoson.envlens-pro"`
- `tests/manifest.test.ts`, `scripts/smoke-built-extension.cjs`: assertions updated; tests re-run (134/134) and the VSIX re-built and smoke-tested (14/14)
- Gumroad description marketplace link updated to `itemName=ohtoson.envlens-pro`; Gumroad content VSIX replaced with the rebuilt package (old `envlens-1.0.0` file entry deleted)
- GitHub release `v1.0.0` recreated on the new commit (`55cb95f`) with the rebuilt `envlens-1.0.0.vsix` (54,926 bytes)
- `docs/RELEASE_NOTES_v1.0.0.md` updated

The VSIX file name stays `envlens-1.0.0.vsix` (packaged with `vsce package -o envlens-1.0.0.vsix`), while the manifest inside carries `Id="envlens-pro"`.

## How it was published

1. Opened https://marketplace.visualstudio.com/manage/publishers/ohtoson — the browser profile was still signed in to `gaiceson@gmail.com` (MSAL silent redirect completed; no new sign-in needed).
2. **New extension → Visual Studio Code → Upload a package** → selected `envlens-1.0.0.vsix` → **Upload**.
3. The package was accepted without the "suspicious content" auto-rejection (metadata below). Status went `Verifying 1.0.0` → `Public` (flags `public`) → validated (`validated, public`, HTTP 200) within ~1 minute.
4. Verified the public listing at https://marketplace.visualstudio.com/items?itemName=ohtoson.envlens-pro (title, description, README, tags, categories, Gumroad link, GitHub links).

### Metadata choices carried over from 1호기/2호기 lessons
- `description` does not mention "license key" (only "optional Pro adds …").
- 5 neutral keywords (`dotenv, environment variables, env schema, config, devops`) — no provider brand names.
- `homepage` / `repository` / `bugs` point to the public GitHub repository (not the Gumroad checkout; the Pro checkout link lives in the README and the extension's upgrade commands).
- README mentions provider families and env access patterns only — no literal token-prefix examples.

## Existing extensions not touched

- `ohtoson.contextpack` (1호기, v1.0.3) — unchanged, Public.
- `ohtoson.secretguard-pro` (2호기, v1.0.0) — unchanged, Public.

Portal screenshot shows all three side by side: `evidence/marketplace-portal.png`.

## Evidence (in `evidence/`)

- `marketplace-live.png` — public Marketplace listing (v1.0.0, Install button, Overview)
- `marketplace-portal.png` — publisher manage page showing ContextPack 1.0.3 + EnvLens 1.0.0 (just now) + SecretGuard 1.0.0, all Public
- `vscode-marketplace-gallery-api.json` — gallery API response (`flags: validated, public`, version 1.0.0, files list)
- `gumroad-live.png` — Gumroad public page ($19, 2 files PDF + VSIX · 61.1 KB)
- `gumroad-live-check.json` — HTTP 200 public page check
- `gumroad-license-api-check.json` — Gumroad license API probe with dummy key (404 expected, product id `AAKQy6yutbO3ZrEt8zbZDw==`)
- `github-release-v1.0.0.png` / `github-release-v1.0.0.json` — GitHub release v1.0.0 (commit 55cb95f, asset `envlens-1.0.0.vsix` 54,926 bytes)
- `demo-matrix.png` / `demo-matrix.html` — Pro environment matrix webview rendered from the extension's own `buildMatrixHtml` with 5 environment files (9 variables, 6 drifted, masked secrets)
- `smoke-built-extension.json` — VSIX-extracted smoke test report (14/14)
- `test-report-2026-12-24.json` — Vitest JSON report (134/134)
