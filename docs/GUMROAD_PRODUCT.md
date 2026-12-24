# EnvLens Pro — Gumroad product (created 2026-12-24 KST)

Created in the Gumroad account `gaiceson@gmail.com`. Existing products were not changed.

| Field | Value |
| --- | --- |
| Product name | EnvLens Pro — .env Sync, Drift Guard & Schema Validator for VS Code |
| Product type | Digital product (one-time purchase) |
| Price | **$19 one-time lifetime license** |
| Gumroad product id (`product_id`) | `AAKQy6yutbO3ZrEt8zbZDw==` |
| Gumroad short id (editor URL) | `iygkvv` — https://gumroad.com/products/iygkvv/edit |
| Permalink | `envlens-pro` |
| Public page / checkout URL | https://gaiceson.gumroad.com/l/envlens-pro |
| License keys | **Enabled** — Content → Insert → License key block (unique key per sale) |
| Status | **Published** (2026-12-24 09:15 KST) |
| Cover | `store-assets/envlens-pro-cover-1280x720.png` uploaded as the product cover |
| Thumbnail | `store-assets/envlens-pro-thumbnail-600x600.png` uploaded |
| Included files | `store-assets/EnvLens-Pro-Quickstart.pdf` (7.5 KB) and `envlens-1.0.0.vsix` (53.6 KB / 54,926 bytes — rebuilt package `envlens-pro` 1.0.0 after the Marketplace rename, replaces the first upload) |
| Evidence screenshot | `evidence/gumroad-live.png` (public page: $19, 2 files PDF + VSIX · 61.1 KB) |
| Live check | `evidence/gumroad-live-check.json` — HTTP 200, "Includes: 2 files · PDF, VSIX · 61.1 KB" |
| Description link | `marketplace.visualstudio.com/items?itemName=ohtoson.envlens-pro` (updated after the Marketplace rename) |

## Verification wiring in the extension (`src/config.ts`, `src/core/license.ts`)

- Endpoint: `POST https://api.gumroad.com/v2/licenses/verify`
- Body: `product_id=AAKQy6yutbO3ZrEt8zbZDw==`, `license_key=<user key>`, `increment_uses_count=false`
- Active: `success=true` and purchase not refunded / disputed / chargebacked and no ended/failed/cancelled subscription in the past.
- Re-checked at most once every 24 h (on startup, hourly timer, and before a verification when due); state is cached in VS Code globalState and the key is stored in SecretStorage.
- **Offline grace:** if Gumroad cannot be reached (network / server error), a previously valid Pro license stays active for up to **7 days** from the last successful verification (`OFFLINE_GRACE_MS`), then locks until the next successful verification. Refund / dispute / chargeback lock immediately.
- Checkout / upgrade buttons open `https://gaiceson.gumroad.com/l/envlens-pro`.

## Live API check (2026-12-24 09:11 KST)

```
curl -X POST https://api.gumroad.com/v2/licenses/verify \
  -d 'product_id=AAKQy6yutbO3ZrEt8zbZDw==' -d 'license_key=00000000-00000000-00000000-00000000' \
  -d 'increment_uses_count=false'
→ HTTP 404 {"success":false,"message":"That license does not exist for the provided product."}
```

Saved: `evidence/gumroad-license-api-check.json`. The public page `https://gaiceson.gumroad.com/l/envlens-pro` returned HTTP 200 and shows `$19`, the cover, the description, and the included Quick Start PDF + `.vsix`.

## Product description (published)

EnvLens Pro unlocks the full power of EnvLens — the VS Code extension that keeps .env, .env.example and every environment file in sync and catches missing variables before they hit production.

FREE TIER (included in the extension)
- Real-time .env vs .env.example drift diagnostics: missing variables, undocumented variables, empty values, duplicate keys and real-looking secrets accidentally left in .env.example.
- Code usage scan: process.env.*, process.env["*"], destructured process.env, import.meta.env.*, Deno.env.get(...), Bun.env.* and Python os.environ / os.getenv — a warning appears right where a variable missing from .env is used.
- One-click .env.example generation with sensitive values stripped.

YOUR $19 ONE-TIME LIFETIME LICENSE UNLOCKS
- Multi-environment matrix view: .env, .env.local, .env.development, .env.staging, .env.production and any other .env.* file compared side by side with drift highlighting and masked sensitive values.
- .env.schema validation: required variables, types (string, number, port, boolean, url, email, json, enum), regex patterns and min/max ranges — errors appear in the Problems panel on .env and every other environment file.
- Safe masking report: export Markdown or JSON for your team with every sensitive value masked. No raw secrets are ever written.
- GitHub Actions workflow generator: one command writes .github/workflows/envlens.yml, running the bundled EnvLens CLI on every push and pull request.

HOW TO ACTIVATE
1. Install EnvLens from the VS Code Marketplace (marketplace.visualstudio.com/items?itemName=ohtoson.envlens-pro), or install envlens-1.0.0.vsix from the GitHub release or the file included with this purchase.
2. Command Palette → "EnvLens: Activate Pro License…"
3. Paste the license key from this purchase. Pro unlocks immediately.

7-day offline grace: your license is verified with Gumroad at most once every 24 hours and cached for 7 days offline.

No telemetry. Local by default — the only network call is Gumroad license verification. MIT-licensed open source (source and the latest .vsix are included with this purchase): github.com/gaiceson/envlens-vscode
