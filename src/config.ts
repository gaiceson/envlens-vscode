/**
 * EnvLens — .env Sync, Drift Guard & Schema Validator
 * Central product / licensing / network / diagnostic configuration.
 */

export const EXTENSION_ID = "ohtoson.envlens-pro";
export const PRODUCT_NAME = "EnvLens";
export const PRODUCT_VERSION = "1.0.0";
export const AUTHOR = "Ohtoson";
export const AUTHOR_URL = "https://github.com/gaiceson";

/** Gumroad product (Pro, $19 one-time lifetime license). */
export const GUMROAD_PRODUCT_PERMALINK = "envlens-pro";
export const GUMROAD_PRODUCT_URL = `https://gaiceson.gumroad.com/l/${GUMROAD_PRODUCT_PERMALINK}`;
/**
 * Filled in after creating the Gumroad product.
 * Kept in one place so license verification, tests and docs use the same value.
 */
export const GUMROAD_PRODUCT_ID = "AAKQy6yutbO3ZrEt8zbZDw==";
export const GUMROAD_VERIFY_URL = "https://api.gumroad.com/v2/licenses/verify";
export const PRO_PRICE_LABEL = "$19 one-time lifetime license";

/** 7-day offline grace cache for a previously verified Pro license. */
export const OFFLINE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
/** Re-check a stored license with Gumroad at most once every 24 hours. */
export const REVERIFY_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** License HTTP request timeout. */
export const LICENSE_REQUEST_TIMEOUT_MS = 15000;

/** Storage keys (VS Code SecretStorage / globalState). */
export const SECRET_LICENSE_KEY = "envlens.licenseKey";
export const STATE_LICENSE = "envlens.licenseState";

/** Diagnostics. */
export const DIAGNOSTIC_SOURCE = "EnvLens";
export const REFRESH_DEBOUNCE_MS = 250;

/** Env file names. */
export const ENV_FILE_NAME = ".env";
export const EXAMPLE_FILE_NAME = ".env.example";
export const SCHEMA_FILE_NAME = ".env.schema";
export const DEFAULT_ENVIRONMENT_FILES = [
  ".env",
  ".env.local",
  ".env.development",
  ".env.staging",
  ".env.production"
];

/** Suffixes that mark an .env.* file as a template / documentation file, not an environment. */
export const TEMPLATE_SUFFIXES = [".example", ".sample", ".template", ".dist", ".defaults"];

/** Code scan limits. */
export const MAX_SCAN_FILE_BYTES = 512 * 1024;
export const MAX_SCAN_FILES = 600;
export const CODE_EXTENSIONS = new Set([
  ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs",
  ".vue", ".svelte", ".astro",
  ".py", ".rb", ".go", ".rs", ".java", ".kt", ".kts", ".scala",
  ".php", ".cs", ".fs", ".swift", ".dart", ".lua", ".r",
  ".graphql", ".gql", ".prisma", ".tf", ".tfvars",
  ".yml", ".yaml", ".toml", ".ini", ".conf", ".cfg", ".sh", ".bash", ".zsh", ".ps1"
]);

export const SKIPPED_DIRS = [
  ".git",
  ".hg",
  ".svn",
  ".cache",
  ".next",
  ".nuxt",
  ".turbo",
  ".vscode",
  ".vscode-test",
  ".idea",
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  "vendor",
  "__pycache__",
  ".venv",
  "venv"
];

/** Report export. */
export const REPORT_FILE_PREFIX = "EnvLens-Report";

/** CI workflow generation. */
export const CI_WORKFLOW_RELATIVE_PATH = ".github/workflows/envlens.yml";
export const CLI_BUNDLE_RELATIVE_PATH = "dist/envlens-cli.js";
export const CI_CLI_DOWNLOAD_URL =
  "https://raw.githubusercontent.com/gaiceson/envlens-vscode/main/dist/envlens-cli.js";

/** Default .env.schema template offered when a project has none yet. */
export const DEFAULT_SCHEMA_TEMPLATE = `# EnvLens schema — one variable per line
# FORMAT: NAME = type [required|optional] [secret] [pattern=REGEX] [min=N] [max=N]
# Types: string | number | boolean | url | email | json | port | enum(a,b,c)
# Example:
#   DATABASE_URL = url required secret
#   PORT = port required min=1 max=65535
#   NODE_ENV = enum(development,staging,production) required
#   API_BASE_URL = url required
#   DEBUG = boolean
`;
