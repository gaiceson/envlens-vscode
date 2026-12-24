# EnvLens — .env Sync, Drift Guard & Schema Validator

Keep `.env`, `.env.example` and every environment file in sync — and catch the missing variable **before** it becomes a deployment incident.

EnvLens is a VS Code extension (works in VS Code, Cursor and Windsurf) that watches your environment files in real time:

- **.env vs .env.example drift** — missing, undocumented and empty variables show up as diagnostics in the Problems panel.
- **Code usage scan** — `process.env.*`, `process.env["*"]`, destructured `process.env`, `import.meta.env.*`, `Deno.env.get(...)`, `Bun.env.*` and Python `os.environ` / `os.getenv` usages are checked against `.env`. A variable used in code but missing from `.env` gets a warning right where it is used.
- **One-click `.env.example` generation** — builds a safe template from `.env` with every sensitive value stripped.
- **Optional Pro ($19 one-time lifetime)** — multi-environment matrix view, `.env.schema` validation, safe masked reports and a CI workflow generator.

## Free features

| Feature | What it does |
| --- | --- |
| `.env` ↔ `.env.example` sync | Flags variables defined in `.env.example` but missing from `.env`, variables in `.env` that are undocumented in `.env.example`, empty values, duplicate keys, and real-looking secrets accidentally left in `.env.example`. |
| Code usage diagnostics | Scans open source files for `process.env.*`, `process.env["*"]`, `{ A } = process.env`, `import.meta.env.*`, `Deno.env.get("…")`, `Bun.env.*`, `os.environ.get("…")`, `os.environ["…"]` and `os.getenv("…")`. Variables missing from `.env` are reported as warnings on the exact usage. |
| Generate `.env.example` | Command: **EnvLens: Generate .env.example from .env**. Sensitive keys (tokens, passwords, keys, credential URLs), token-like values and schema-flagged secrets are replaced with an empty value; ordinary settings and comments are kept. Variables used in code but absent from `.env` are appended as commented placeholders. |
| Compare command | **EnvLens: Compare .env and .env.example** writes a summary to the EnvLens output channel and a notification. |
| Scan current file | **EnvLens: Scan Current File for Env Usage** lists every env variable used in the active file and which ones are missing from `.env`. |

Everything is local. Saving or editing `.env`, `.env.example`, `.env.schema` or a source file refreshes diagnostics automatically (250 ms debounce).

## Pro features — $19 one-time lifetime license

Purchase at **https://gaiceson.gumroad.com/l/envlens-pro**. Your Gumroad receipt contains a unique license key; run **EnvLens: Activate Pro License…** and paste it.

| Feature | What it does |
| --- | --- |
| Environment matrix view | **EnvLens: Open Environment Matrix (Pro)** opens a webview table of every variable across `.env`, `.env.local`, `.env.development`, `.env.staging`, `.env.production` (configurable list) and any other `.env.*` files. Cells show `set`, `(empty)` or `— missing`; environments that disagree are marked **drift**. Sensitive values are masked with 🔒. |
| `.env.schema` validation | **EnvLens: Validate .env.schema (Pro)** type-checks values, required variables, URLs, ports, numbers, booleans, emails, JSON, enums and regex patterns. Errors appear in the Problems panel on `.env` and every other environment file. If no schema exists yet, EnvLens can create a starter schema from `.env`. |
| Safe masking report | **EnvLens: Export Safe Masking Report (Pro)** writes a Markdown or JSON report with the environment matrix, schema issues and variables used in code but missing from all env files. Raw secrets are never written — sensitive values are masked (`sk…9f (32 chars)`, `postgres://•••@host/db`). |
| GitHub Actions workflow | **EnvLens: Generate GitHub Actions Workflow (Pro)** writes `.github/workflows/envlens.yml`, which runs the EnvLens CLI on every push and pull request against `.env.example` and `.env.schema`, and scans your code for variables that are not documented in the template. |

## Commands

| Command | Tier |
| --- | --- |
| EnvLens: Compare .env and .env.example | Free |
| EnvLens: Refresh Diagnostics | Free |
| EnvLens: Generate .env.example from .env | Free |
| EnvLens: Scan Current File for Env Usage | Free |
| EnvLens: Open Environment Matrix (Pro) | Pro |
| EnvLens: Validate .env.schema (Pro) | Pro |
| EnvLens: Export Safe Masking Report (Pro) | Pro |
| EnvLens: Generate GitHub Actions Workflow (Pro) | Pro |
| EnvLens: Show Status & License Info | Free |
| EnvLens: Activate Pro License… / Verify License Now / Remove License Key | License |
| EnvLens: Get Pro ($19 Lifetime)… | Free |

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `envlens.enabled` | `true` | Enable real-time diagnostics. |
| `envlens.environmentFiles` | `[".env", ".env.local", ".env.development", ".env.staging", ".env.production"]` | **Pro** — environment files for the matrix view and reports, in display order. Other `.env.*` files are appended automatically. Template files (`.env.example`, `.env.sample`, `.env.template`, `.env.dist`) and `.env.schema` are never treated as environments. |
| `envlens.ignoredVariables` | `[]` | Variables never reported as missing (for example `NODE_ENV` or platform-injected names). |
| `envlens.schemaFile` | `.env.schema` | Schema file path relative to the workspace root. |
| `envlens.schemaReportUndeclared` | `false` | **Pro** — also report variables in `.env` that are not declared in the schema. |

## `.env.schema` format

One variable per line:

```
# EnvLens schema
# @strict true            ← optional: report variables not declared below
NODE_ENV = enum(development,staging,production) required
PORT = port required min=1 max=65535
API_URL = url required
DATABASE_URL = url required secret
API_KEY = string required secret pattern=/^[A-Za-z0-9_-]{16,}$/
APP_NAME = string required min=1 max=60
DEBUG = boolean
```

- **Types**: `string`, `number`, `boolean`, `url`, `email`, `json`, `port`, `enum(a,b,c)`
- **Modifiers**: `required`, `optional`, `secret`, `pattern=REGEX` (use `/…/` when the regex contains spaces or slashes), `min=N`, `max=N`
- `min`/`max` apply numerically to `number` and `port`, and as character length for `string`.
- `secret` (plus key names that look sensitive) masks the value in diagnostics, the matrix view, reports and generated `.env.example` files.
- In template mode (`.env.example`, CI CLI, and files named `*.example`, `*.sample`, `*.template`) empty values are allowed; any non-empty value is still type-checked.

## Safe `.env.example` generation

Sensitive values are stripped when the key name looks sensitive (`SECRET`, `TOKEN`, `PASSWORD`, `API_KEY`, `PRIVATE_KEY`, `DSN`, `DATABASE_URL`, `WEBHOOK`, …), the value looks like a credential (URL with userinfo, JWT, private key block, long token-like string), or the variable is marked `secret` in `.env.schema`. Placeholders such as `your-api-key`, `<token>` or `changeme` are kept as-is.

## CI CLI

The extension bundles a dependency-free CLI (`dist/envlens-cli.js`, also published in this repository) for CI:

```
node dist/envlens-cli.js check --schema .env.schema --env .env.example --scan-code .
```

Options: `--env` can be repeated, `--strict` reports undeclared variables as warnings, `--strict-warnings` makes warnings fail the check, `--json` prints machine-readable output. Exit codes: `0` pass, `1` check failed, `2` usage or missing file.

## Licensing & privacy

- **Price**: $19 one-time lifetime license for EnvLens Pro (Free tier is fully usable).
- **License verification**: the only network call is `POST https://api.gumroad.com/v2/licenses/verify` with the EnvLens Pro product id and your license key (`increment_uses_count=false`). It is re-checked at most once every 24 hours.
- **Offline grace**: a previously verified license stays active for up to 7 days without a connection. Refunded, disputed or charged-back purchases lock immediately.
- **Storage**: the license key is stored in VS Code SecretStorage; license state is cached in globalState.
- **No telemetry, no analytics, no accounts.** `.env` contents never leave your machine except for the license key sent to Gumroad when verifying. Reports never contain raw secret values.

## Source & license

MIT — source code: https://github.com/gaiceson/envlens-vscode

Bug reports and feature requests: https://github.com/gaiceson/envlens-vscode/issues

Built by Ohtoson. EnvLens is not affiliated with Microsoft or the VS Code team.
