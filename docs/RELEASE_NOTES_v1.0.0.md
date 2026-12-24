# EnvLens v1.0.0 — Release Notes

**EnvLens — .env Sync, Drift Guard & Schema Validator** for VS Code, Cursor and Windsurf.

## Highlights

### Free
- **.env ↔ .env.example drift diagnostics** in the Problems panel: missing in `.env`, undocumented in `.env.example`, empty in `.env`, duplicate keys, real-looking secrets left in `.env.example`, and a nudge when `.env.example` is missing.
- **Code usage scan**: `process.env.*`, `process.env["*"]`, destructured `process.env`, `import.meta.env.*`, `Deno.env.get("…")`, `Bun.env.*`, `os.environ.get("…")`, `os.environ["…"]`, `os.getenv("…")`. Variables missing from `.env` are warned at the usage site.
- **One-click `.env.example` generation** with sensitive values stripped (sensitive key names, credential URLs, token-like values, schema `secret` flags) and code-only variables appended as commented placeholders.
- Commands: Compare .env and .env.example · Refresh Diagnostics · Generate .env.example from .env · Scan Current File for Env Usage · Show Status.

### Pro — $19 one-time lifetime license (Gumroad: https://gaiceson.gumroad.com/l/envlens-pro)
- **Environment matrix webview**: every variable across `.env`, `.env.local`, `.env.development`, `.env.staging`, `.env.production` and any other `.env.*` file, with `set` / `(empty)` / `— missing` cells, drift highlighting and masked sensitive values.
- **`.env.schema` validation**: required variables, types (`string`, `number`, `boolean`, `url`, `email`, `json`, `port`, `enum(...)`), regex patterns, `min`/`max`. Diagnostics on `.env` and every other environment file; starter schema creation from `.env`.
- **Safe masking report** (Markdown / JSON): environment matrix, schema issues, code variables missing from all env files — raw secrets never written.
- **GitHub Actions workflow generator**: writes `.github/workflows/envlens.yml`, using the bundled dependency-free CLI `dist/envlens-cli.js` (`check --schema .env.schema --env .env.example --scan-code .`).

### Licensing
- Gumroad License API verification (24 h re-check interval, 7-day offline grace, immediate lock on refund/dispute/chargeback). License key stored in VS Code SecretStorage.
- No telemetry. The only network call is Gumroad license verification.

## Package

- `envlens-1.0.0.vsix` — 9 files, 53.64 KB (54,926 bytes)
- Extension ID: `ohtoson.envlens-pro` · Publisher: `ohtoson`
- MIT License · source: https://github.com/gaiceson/envlens-vscode
