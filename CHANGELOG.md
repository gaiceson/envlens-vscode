# Changelog

## 1.0.0 — 2026-12-24

First release.

### Free
- Real-time `.env` ↔ `.env.example` drift diagnostics (missing, undocumented, empty, duplicate keys, real-looking secrets in `.env.example`).
- Code usage scanning for `process.env`, destructured `process.env`, `import.meta.env`, `Deno.env.get`, `Bun.env`, `os.environ` / `os.getenv` — warnings on usages missing from `.env`.
- One-click safe `.env.example` generation from `.env` (sensitive values stripped, code-only variables appended as comments).
- Commands: Compare .env and .env.example, Refresh Diagnostics, Generate .env.example, Scan Current File for Env Usage, Show Status.

### Pro ($19 one-time lifetime license)
- Multi-environment matrix webview with drift highlighting and masked sensitive values.
- `.env.schema` validation (required, string, number, port, boolean, url, email, json, enum, regex pattern, min/max).
- Safe masking report in Markdown and JSON.
- GitHub Actions workflow generator backed by the bundled EnvLens CI CLI.

### Licensing
- Gumroad license verification with 24 h re-check and 7-day offline grace.
