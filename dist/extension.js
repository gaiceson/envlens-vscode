/*
EnvLens — .env Sync, Drift Guard & Schema Validator
Built from the TypeScript source in src/ with esbuild. No minification or obfuscation.
No telemetry. Network access: api.gumroad.com (license verification only).
License: MIT (see LICENSE)
*/
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/extension.ts
var extension_exports = {};
__export(extension_exports, {
  activate: () => activate,
  deactivate: () => deactivate,
  httpsFetcher: () => httpsFetcher
});
module.exports = __toCommonJS(extension_exports);
var vscode = __toESM(require("vscode"));
var fs = __toESM(require("node:fs"));
var path = __toESM(require("node:path"));
var https = __toESM(require("node:https"));

// src/config.ts
var PRODUCT_NAME = "EnvLens";
var PRODUCT_VERSION = "1.0.0";
var GUMROAD_PRODUCT_PERMALINK = "envlens-pro";
var GUMROAD_PRODUCT_URL = `https://gaiceson.gumroad.com/l/${GUMROAD_PRODUCT_PERMALINK}`;
var GUMROAD_PRODUCT_ID = "AAKQy6yutbO3ZrEt8zbZDw==";
var GUMROAD_VERIFY_URL = "https://api.gumroad.com/v2/licenses/verify";
var OFFLINE_GRACE_MS = 7 * 24 * 60 * 60 * 1e3;
var REVERIFY_INTERVAL_MS = 24 * 60 * 60 * 1e3;
var LICENSE_REQUEST_TIMEOUT_MS = 15e3;
var SECRET_LICENSE_KEY = "envlens.licenseKey";
var STATE_LICENSE = "envlens.licenseState";
var DIAGNOSTIC_SOURCE = "EnvLens";
var REFRESH_DEBOUNCE_MS = 250;
var ENV_FILE_NAME = ".env";
var EXAMPLE_FILE_NAME = ".env.example";
var SCHEMA_FILE_NAME = ".env.schema";
var DEFAULT_ENVIRONMENT_FILES = [
  ".env",
  ".env.local",
  ".env.development",
  ".env.staging",
  ".env.production"
];
var TEMPLATE_SUFFIXES = [".example", ".sample", ".template", ".dist", ".defaults"];
var MAX_SCAN_FILE_BYTES = 512 * 1024;
var MAX_SCAN_FILES = 600;
var CODE_EXTENSIONS = /* @__PURE__ */ new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".vue",
  ".svelte",
  ".astro",
  ".py",
  ".rb",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".kts",
  ".scala",
  ".php",
  ".cs",
  ".fs",
  ".swift",
  ".dart",
  ".lua",
  ".r",
  ".graphql",
  ".gql",
  ".prisma",
  ".tf",
  ".tfvars",
  ".yml",
  ".yaml",
  ".toml",
  ".ini",
  ".conf",
  ".cfg",
  ".sh",
  ".bash",
  ".zsh",
  ".ps1"
]);
var SKIPPED_DIRS = [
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
var REPORT_FILE_PREFIX = "EnvLens-Report";
var CI_WORKFLOW_RELATIVE_PATH = ".github/workflows/envlens.yml";
var CI_CLI_DOWNLOAD_URL = "https://raw.githubusercontent.com/gaiceson/envlens-vscode/main/dist/envlens-cli.js";

// src/core/codeScan.ts
function splitLines(text) {
  const result = [];
  let offset = 0;
  const rawLines = text.split("\n");
  for (const raw of rawLines) {
    const lineText = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    const trimmed = lineText.trimStart();
    const comment = trimmed.startsWith("//") || trimmed.startsWith("#") || trimmed.startsWith("*") || trimmed.startsWith("/*") || trimmed.startsWith("<!--");
    result.push({ text: lineText, offset, comment });
    offset += raw.length + 1;
  }
  return result;
}
function stripLineComment(line) {
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "'" && !inDouble && !inTemplate) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && !inTemplate) inDouble = !inDouble;
    else if (ch === "`" && !inSingle && !inDouble) inTemplate = !inTemplate;
    else if (ch === "/" && line[i + 1] === "/" && !inSingle && !inDouble && !inTemplate) {
      return line.slice(0, i);
    }
  }
  return line;
}
var IDENT = "[A-Za-z_][A-Za-z0-9_]*";
var ACCESS_PATTERNS = [
  {
    kind: "process.env",
    regex: new RegExp(`\\bprocess\\s*\\.\\s*env\\s*\\??\\.\\s*(${IDENT})`, "g"),
    nameGroup: 1
  },
  {
    kind: "process.env",
    regex: new RegExp(`\\bprocess\\s*\\.\\s*env\\s*\\[\\s*["'\`](${IDENT})["'\`]\\s*\\]`, "g"),
    nameGroup: 1
  },
  {
    kind: "import.meta.env",
    regex: new RegExp(`\\bimport\\s*\\.\\s*meta\\s*\\.\\s*env\\s*\\??\\.\\s*(${IDENT})`, "g"),
    nameGroup: 1
  },
  {
    kind: "import.meta.env",
    regex: new RegExp(`\\bimport\\s*\\.\\s*meta\\s*\\.\\s*env\\s*\\[\\s*["'\`](${IDENT})["'\`]\\s*\\]`, "g"),
    nameGroup: 1
  },
  {
    kind: "Deno.env.get",
    regex: new RegExp(`\\bDeno\\s*\\.\\s*env\\s*\\.\\s*get\\s*\\(\\s*["'\`](${IDENT})["'\`]`, "g"),
    nameGroup: 1
  },
  {
    kind: "Bun.env",
    regex: new RegExp(`\\bBun\\s*\\.\\s*env\\s*\\??\\.\\s*(${IDENT})`, "g"),
    nameGroup: 1
  },
  {
    kind: "os.environ",
    regex: new RegExp(`\\bos\\s*\\.\\s*environ\\s*\\.\\s*get\\s*\\(\\s*["'](${IDENT})["']`, "g"),
    nameGroup: 1
  },
  {
    kind: "os.environ",
    regex: new RegExp(`\\bos\\s*\\.\\s*environ\\s*\\[\\s*["'](${IDENT})["']\\s*\\]`, "g"),
    nameGroup: 1
  },
  {
    kind: "os.environ",
    regex: new RegExp(`\\bos\\s*\\.\\s*getenv\\s*\\(\\s*["'](${IDENT})["']`, "g"),
    nameGroup: 1
  },
  {
    kind: "Bun.env",
    regex: new RegExp(`\\bBun\\s*\\.\\s*env\\s*\\[\\s*["'\`](${IDENT})["'\`]\\s*\\]`, "g"),
    nameGroup: 1
  }
];
var DESTRUCTURE_RE = new RegExp(
  `\\b(?:const|let|var)\\s*\\{([^}]*)\\}\\s*=\\s*process\\s*\\.\\s*env\\b`,
  "g"
);
var RESERVED_NAMES = /* @__PURE__ */ new Set(["length", "toString", "valueOf", "constructor", "hasOwnProperty"]);
function scanEnvUsages(text) {
  const usages = [];
  const lines = splitLines(text);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const info = lines[lineIndex];
    if (info.comment) continue;
    const line = stripLineComment(info.text);
    if (!line) continue;
    for (const pattern of ACCESS_PATTERNS) {
      pattern.regex.lastIndex = 0;
      let match;
      while ((match = pattern.regex.exec(line)) !== null) {
        const name = match[pattern.nameGroup];
        if (!name || RESERVED_NAMES.has(name)) continue;
        const groupStart = match.index + match[0].lastIndexOf(name);
        usages.push({
          name,
          kind: pattern.kind,
          start: info.offset + groupStart,
          end: info.offset + groupStart + name.length,
          line: lineIndex,
          column: groupStart
        });
      }
    }
    DESTRUCTURE_RE.lastIndex = 0;
    let destruct;
    while ((destruct = DESTRUCTURE_RE.exec(line)) !== null) {
      const body = destruct[1] ?? "";
      const bodyOffset = destruct.index + destruct[0].indexOf("{") + 1;
      const cleanBody = body.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, (m) => " ".repeat(m.length));
      const identRe = new RegExp(`(${IDENT})`, "g");
      let ident;
      while ((ident = identRe.exec(cleanBody)) !== null) {
        const name = ident[1];
        if (RESERVED_NAMES.has(name)) continue;
        const before = cleanBody.slice(0, ident.index);
        if (/:\s*$/.test(before)) continue;
        usages.push({
          name,
          kind: "process.env.destructure",
          start: info.offset + bodyOffset + ident.index,
          end: info.offset + bodyOffset + ident.index + name.length,
          line: lineIndex,
          column: bodyOffset + ident.index
        });
      }
    }
  }
  return usages;
}
function distinctUsageNames(usages) {
  const seen = /* @__PURE__ */ new Set();
  const names = [];
  for (const usage of usages) {
    if (!seen.has(usage.name)) {
      seen.add(usage.name);
      names.push(usage.name);
    }
  }
  return names;
}

// src/core/ciWorkflow.ts
function buildGithubActionsWorkflow(options = {}) {
  const nodeVersion = options.nodeVersion ?? "20";
  const schemaFile = options.schemaFile ?? SCHEMA_FILE_NAME;
  const envFile = options.envFile ?? EXAMPLE_FILE_NAME;
  const cliUrl = options.cliUrl ?? CI_CLI_DOWNLOAD_URL;
  const workflowName = options.workflowName ?? "EnvLens Schema Check";
  return `name: ${workflowName}

on:
  push:
    branches: ["**"]
  pull_request:

permissions:
  contents: read

jobs:
  envlens:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: "${nodeVersion}"

      - name: Download EnvLens CLI
        run: curl -fsSL -o "$RUNNER_TEMP/envlens-cli.js" "${cliUrl}"

      - name: Validate env template against ${schemaFile}
        run: node "$RUNNER_TEMP/envlens-cli.js" check --schema ${schemaFile} --env ${envFile} --scan-code .
`;
}

// src/core/dotenv.ts
var ENTRY_RE = /^(\s*)(export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;
function decodeDoubleQuoted(inner) {
  return inner.replace(/\\(n|r|t|\\|"|\$|`)/g, (_m, ch) => {
    switch (ch) {
      case "n":
        return "\n";
      case "r":
        return "\r";
      case "t":
        return "	";
      default:
        return ch;
    }
  });
}
function findClosing(text, quoteChar, start) {
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quoteChar === '"' && ch === "\\") {
      i++;
      continue;
    }
    if (ch === quoteChar) return i;
  }
  return -1;
}
function parseEnvValue(rest) {
  if (rest.startsWith('"')) {
    const close = findClosing(rest, '"', 1);
    if (close !== -1) {
      const inner = rest.slice(1, close);
      return { value: decodeDoubleQuoted(inner), rawValue: inner, quote: "double" };
    }
    return { value: rest.slice(1), rawValue: rest.slice(1), quote: "double" };
  }
  if (rest.startsWith("'")) {
    const close = findClosing(rest, "'", 1);
    if (close !== -1) {
      const inner = rest.slice(1, close);
      return { value: inner, rawValue: inner, quote: "single" };
    }
    return { value: rest.slice(1), rawValue: rest.slice(1), quote: "single" };
  }
  if (rest.startsWith("`")) {
    const close = findClosing(rest, "`", 1);
    if (close !== -1) {
      const inner = rest.slice(1, close);
      return { value: inner, rawValue: inner, quote: "backtick" };
    }
    return { value: rest.slice(1), rawValue: rest.slice(1), quote: "backtick" };
  }
  let end = rest.length;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "#" && i > 0 && /\s/.test(rest[i - 1])) {
      end = i;
      break;
    }
  }
  const value = rest.slice(0, end).trimEnd();
  return { value, rawValue: value, quote: "none" };
}
function parseEnv(text) {
  const normalized = text.replace(/^\uFEFF/, "");
  const lines = normalized.split(/\r?\n/);
  const entries = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = ENTRY_RE.exec(line);
    if (!match) continue;
    const indent = match[1] ?? "";
    const exportPrefix = Boolean(match[2]);
    const key = match[3];
    const rest = match[4] ?? "";
    const keyColumn = indent.length + (match[2] ? match[2].length : 0);
    const parsed = parseEnvValue(rest);
    entries.push({
      key,
      value: parsed.value,
      rawValue: parsed.rawValue,
      quote: parsed.quote,
      line: i,
      keyColumn,
      keyLength: key.length,
      exportPrefix,
      lineText: line
    });
  }
  const map = /* @__PURE__ */ new Map();
  const linesByKey = /* @__PURE__ */ new Map();
  for (const entry of entries) {
    map.set(entry.key, entry);
    const list = linesByKey.get(entry.key);
    if (list) list.push(entry.line);
    else linesByKey.set(entry.key, [entry.line]);
  }
  const duplicates = [];
  for (const [key, lineList] of linesByKey) {
    if (lineList.length > 1) duplicates.push({ key, lines: lineList });
  }
  return { entries, map, duplicates, lines };
}
function envKeys(parsed) {
  return [...parsed.map.keys()];
}
function lastLineIndex(text) {
  return Math.max(0, text.replace(/^\uFEFF/, "").split(/\r?\n/).length - 1);
}

// src/core/masking.ts
var SENSITIVE_NAME_RE = /(SECRET|TOKEN|PASSWORD|PASSWD|PASSPHRASE|CREDENTIAL|PRIVATE|SIGNATURE|CERTIFICATE|ENCRYPT|AUTHORIZATION|SESSION_|_SALT|_SALT$|COOKIE|WEBHOOK|DSN|CONNECTION_?STRING)/i;
var SENSITIVE_KEY_RE = /(API_?KEY|ACCESS_?KEY|MASTER_?KEY|SIGNING_?KEY|PUBLIC_?KEY|_KEY$|^KEY$)/i;
var SENSITIVE_URL_NAME_RE = /^(DATABASE|DB|MONGO|MONGODB|REDIS|REDISS|AMQP|RABBITMQ|POSTGRES|POSTGRESQL|MYSQL|MSSQL|ORACLE|CLICKHOUSE)_(URL|URI)$/i;
var URL_WITH_USERINFO_RE = /^[a-z][a-z0-9+.-]*:\/\/[^/@\s]+@/i;
var PRIVATE_KEY_BLOCK_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
var JWT_RE = /^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\./;
var TOKEN_LIKE_RE = /^[A-Za-z0-9+/=_-]{24,}$/;
function isSensitiveKey(name) {
  const n = (name ?? "").trim().toUpperCase();
  if (!n) return false;
  if (SENSITIVE_NAME_RE.test(n)) return true;
  if (SENSITIVE_KEY_RE.test(n)) return true;
  if (SENSITIVE_URL_NAME_RE.test(n)) return true;
  return false;
}
function valueLooksSensitive(value) {
  const v = (value ?? "").trim();
  if (!v) return false;
  if (PRIVATE_KEY_BLOCK_RE.test(v)) return true;
  if (URL_WITH_USERINFO_RE.test(v)) return true;
  if (JWT_RE.test(v)) return true;
  if (TOKEN_LIKE_RE.test(v) && /[0-9]/.test(v) && /[A-Za-z]/.test(v)) return true;
  if (/^[0-9a-fA-F]{32,}$/.test(v)) return true;
  return false;
}
function looksLikePlaceholder(value) {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return true;
  if (/^(<.*>|\$\{.*\}|\{\{.*\}\}|%.*%|\[.*\])$/.test(v)) return true;
  if (/(your|example|placeholder|changeme|change_me|change-me|replace[-_]?me|dummy|sample|todo|\.\.\.|…)/.test(v)) {
    return true;
  }
  if (/^[*•x\-_.]+$/.test(v)) return true;
  if (/^x{3,}/.test(v)) return true;
  if (/^(abc|123|000|aaa|foo|bar|test)[0-9a-z_-]*$/.test(v)) return true;
  return false;
}
function maskUrlCredentials(value) {
  return value.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/i, "$1\u2022\u2022\u2022@");
}
function maskSecretString(value) {
  const v = value ?? "";
  if (!v) return "";
  if (URL_WITH_USERINFO_RE.test(v.trim())) {
    return maskUrlCredentials(v.trim());
  }
  if (PRIVATE_KEY_BLOCK_RE.test(v)) return "-----BEGIN PRIVATE KEY----- (masked)";
  if (v.length <= 6) return "\u2022\u2022\u2022\u2022\u2022\u2022";
  return `${v.slice(0, 2)}\u2026${v.slice(-2)} (${v.length} chars)`;
}
function maskValue(value, key, schemaSecret = false) {
  if (value === "") return "";
  if (schemaSecret || isSensitiveKey(key) || valueLooksSensitive(value)) {
    return maskSecretString(value);
  }
  return value;
}
function shouldStripExampleValue(key, value, schemaSecret = false) {
  if (value === "") return false;
  if (looksLikePlaceholder(value) && !valueLooksSensitive(value)) return false;
  if (schemaSecret || isSensitiveKey(key) || valueLooksSensitive(value)) return true;
  return false;
}

// src/core/exampleGen.ts
var DEFAULT_HEADER = "# Generated by EnvLens from .env \u2014 sensitive values removed.";
var ASSIGNMENT_RE = /^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_]*)(\s*=\s*)(.*)$/;
function generateEnvExample(envText, options = {}) {
  const secretSet = new Set(options.schemaSecretKeys ? Array.from(options.schemaSecretKeys) : []);
  const parsed = parseEnv(envText);
  const effectiveLine = /* @__PURE__ */ new Map();
  for (const entry of parsed.entries) effectiveLine.set(entry.key, entry.line);
  const duplicateDropped = /* @__PURE__ */ new Set();
  for (const entry of parsed.entries) {
    if (effectiveLine.get(entry.key) !== entry.line) duplicateDropped.add(entry.line);
  }
  const lines = envText.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  const out = [];
  const header = options.header === void 0 ? DEFAULT_HEADER : options.header;
  if (header) {
    out.push(header);
  }
  let totalKeys = 0;
  let keptValues = 0;
  let strippedValues = 0;
  let removedDuplicateLines = 0;
  for (let i = 0; i < lines.length; i++) {
    if (duplicateDropped.has(i)) {
      removedDuplicateLines++;
      continue;
    }
    const line = lines[i];
    const match = ASSIGNMENT_RE.exec(line);
    if (!match) {
      out.push(line);
      continue;
    }
    const prefix = match[1] ?? "";
    const key = match[2];
    const equals = match[3] ?? "=";
    const rest = match[4] ?? "";
    totalKeys++;
    const parsedValue = parseEnvValue(rest);
    const schemaSecret = secretSet.has(key);
    if (shouldStripExampleValue(key, parsedValue.value, schemaSecret)) {
      strippedValues++;
      out.push(`${prefix}${key}=`);
    } else {
      keptValues++;
      out.push(line);
    }
  }
  const envKeySet = new Set(parsed.entries.map((entry) => entry.key));
  const addedCommentedKeys = [];
  const extras = (options.usedKeys ?? []).filter((key) => key && !envKeySet.has(key));
  if (extras.length > 0) {
    out.push("");
    out.push("# Used in code but missing from .env");
    for (const key of extras) {
      out.push(`# ${key}=`);
      addedCommentedKeys.push(key);
    }
  }
  const text = out.join("\n").replace(/\n+$/, "") + "\n";
  return {
    text,
    totalKeys,
    keptValues,
    strippedValues,
    addedCommentedKeys,
    removedDuplicateLines
  };
}

// src/core/license.ts
var LICENSE_MESSAGES = {
  none: "Pro is active.",
  missing_key: "Enter your Gumroad license key to activate EnvLens Pro.",
  invalid_key: "That license key was not recognized for EnvLens Pro. Check the key on your Gumroad receipt and try again.",
  product_mismatch: "That license key belongs to a different product.",
  refunded: "This purchase was refunded, so Pro is no longer active.",
  disputed: "This purchase is under dispute, so Pro is locked.",
  chargebacked: "This purchase was charged back, so Pro is locked.",
  subscription_ended: "This membership has ended, so Pro is locked.",
  subscription_failed: "This membership could not be renewed, so Pro is locked.",
  subscription_cancelled: "This membership has been cancelled, so Pro is locked.",
  network_error: "Could not reach Gumroad to verify the license. Check your connection and try again.",
  server_error: "Gumroad could not verify the license right now. Try again in a moment.",
  invalid_response: "Gumroad returned an unexpected response. Try again in a moment.",
  offline_grace_expired: "Gumroad could not be reached for more than 7 days. Connect to the internet and verify again."
};
function createEmptyLicenseState() {
  return {
    key: "",
    status: "free",
    lastVerifiedAt: 0,
    lastAttemptAt: 0,
    email: "",
    purchaseId: "",
    productName: "",
    reason: "missing_key",
    message: LICENSE_MESSAGES.missing_key,
    offline: false
  };
}
function normalizeLicenseKey(key) {
  return String(key ?? "").trim().toUpperCase();
}
function buildLicenseVerifyBody(key, productId) {
  return [
    `product_id=${encodeURIComponent(productId)}`,
    `license_key=${encodeURIComponent(normalizeLicenseKey(key))}`,
    "increment_uses_count=false"
  ].join("&");
}
function parseTime(value) {
  if (value === null || value === void 0 || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return value < 1e12 ? value * 1e3 : value;
  }
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}
function toResult(outcome, reason, now, httpStatus, extra = {}) {
  return {
    outcome,
    reason,
    checkedAt: now,
    email: "",
    purchaseId: "",
    productName: "",
    message: LICENSE_MESSAGES[reason],
    endsAt: null,
    httpStatus,
    ...extra
  };
}
function evaluateGumroadResponse(data, httpStatus, now, expectedProductId = GUMROAD_PRODUCT_ID) {
  if (httpStatus === 0) {
    return toResult("network_error", "network_error", now, 0);
  }
  if (httpStatus >= 500 || httpStatus === 429) {
    const extra = {};
    if (data && typeof data === "object") {
      const message = data.message;
      if (typeof message === "string" && message.trim()) extra.message = message.trim();
    }
    return toResult("server_error", "server_error", now, httpStatus, extra);
  }
  if (httpStatus === 404) {
    const message = data && typeof data === "object" && typeof data.message === "string" ? String(data.message) : "";
    return toResult("invalid_key", "invalid_key", now, httpStatus, message ? { message } : {});
  }
  if (httpStatus >= 400) {
    return toResult("invalid_key", "invalid_key", now, httpStatus);
  }
  if (!data || typeof data !== "object") {
    return toResult("invalid_response", "invalid_response", now, httpStatus);
  }
  const payload = data;
  if (payload.success !== true) {
    if (typeof payload.message === "string" && payload.message.trim().toLowerCase().includes("does not exist")) {
      return toResult("invalid_key", "invalid_key", now, httpStatus);
    }
    if (payload.message !== void 0) {
      return toResult("invalid_key", "invalid_key", now, httpStatus, {
        message: String(payload.message)
      });
    }
    return toResult("invalid_response", "invalid_response", now, httpStatus);
  }
  const purchase = payload.purchase;
  if (!purchase || typeof purchase !== "object") {
    return toResult("invalid_response", "invalid_response", now, httpStatus);
  }
  const purchaseProductId = typeof purchase.product_id === "string" ? purchase.product_id.trim() : "";
  if (expectedProductId && purchaseProductId && purchaseProductId !== expectedProductId) {
    return toResult("invalid_key", "product_mismatch", now, httpStatus);
  }
  const baseExtra = {
    email: typeof purchase.email === "string" ? purchase.email.trim() : "",
    purchaseId: purchase.id !== void 0 && purchase.id !== null ? String(purchase.id) : "",
    productName: typeof purchase.product_name === "string" ? purchase.product_name.trim() : ""
  };
  if (purchase.refunded === true || purchase.refunded && typeof purchase.refunded === "string" && purchase.refunded !== "false") {
    return toResult("revoked", "refunded", now, httpStatus, baseExtra);
  }
  if (purchase.disputed === true) {
    return toResult("revoked", "disputed", now, httpStatus, baseExtra);
  }
  if (purchase.chargebacked === true) {
    return toResult("revoked", "chargebacked", now, httpStatus, baseExtra);
  }
  const endedAt = parseTime(purchase.subscription_ended_at);
  if (endedAt !== null && endedAt <= now) {
    return toResult("revoked", "subscription_ended", now, httpStatus, baseExtra);
  }
  const failedAt = parseTime(purchase.subscription_failed_at);
  if (failedAt !== null && failedAt <= now) {
    return toResult("revoked", "subscription_failed", now, httpStatus, baseExtra);
  }
  const cancelledAt = parseTime(purchase.subscription_cancelled_at);
  if (cancelledAt !== null && cancelledAt <= now) {
    return toResult("revoked", "subscription_cancelled", now, httpStatus, baseExtra);
  }
  const futureEnd = [endedAt, cancelledAt].filter((value) => value !== null && value > now).sort((a, b) => a - b)[0] ?? null;
  return toResult("active", "none", now, httpStatus, {
    ...baseExtra,
    endsAt: futureEnd
  });
}
async function verifyGumroadLicense(key, fetcher, now, options = {}) {
  const normalizedKey = normalizeLicenseKey(key);
  if (!normalizedKey) {
    return toResult("missing_key", "missing_key", now, 0);
  }
  const productId = options.productId ?? GUMROAD_PRODUCT_ID;
  const verifyUrl = options.verifyUrl ?? GUMROAD_VERIFY_URL;
  const request2 = {
    url: verifyUrl,
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: buildLicenseVerifyBody(normalizedKey, productId)
  };
  let response;
  try {
    response = await fetcher(request2);
  } catch {
    return toResult("network_error", "network_error", now, 0);
  }
  if (!response || typeof response.status !== "number" || response.status === 0) {
    return toResult("network_error", "network_error", now, 0);
  }
  let data = response.json;
  if (data === void 0 && typeof response.text === "string" && response.text.trim()) {
    try {
      data = JSON.parse(response.text);
    } catch {
      data = void 0;
    }
  }
  if (response.status >= 500 || response.status === 429) {
    return evaluateGumroadResponse(data, response.status, now, productId);
  }
  if (response.status === 200 && data === void 0) {
    return toResult("invalid_response", "invalid_response", now, response.status);
  }
  return evaluateGumroadResponse(data, response.status, now, productId);
}
function applyLicenseVerification(previous, key, result, now) {
  const prev = previous ?? createEmptyLicenseState();
  const normalizedKey = normalizeLicenseKey(key);
  if (!normalizedKey) {
    return {
      ...createEmptyLicenseState(),
      lastAttemptAt: now
    };
  }
  if (result.outcome === "active") {
    return {
      key: normalizedKey,
      status: "active",
      lastVerifiedAt: result.checkedAt || now,
      lastAttemptAt: now,
      email: result.email || prev.email || "",
      purchaseId: result.purchaseId || prev.purchaseId || "",
      productName: result.productName || prev.productName || "",
      reason: "none",
      message: LICENSE_MESSAGES.none,
      offline: false
    };
  }
  const sameKey = prev.key === normalizedKey;
  if (result.outcome === "network_error" || result.outcome === "server_error") {
    const withinGrace = sameKey && prev.status === "active" && prev.lastVerifiedAt > 0 && now - prev.lastVerifiedAt <= OFFLINE_GRACE_MS;
    if (withinGrace) {
      return {
        ...prev,
        key: normalizedKey,
        status: "active",
        lastAttemptAt: now,
        offline: true,
        reason: result.reason,
        message: result.outcome === "network_error" ? "Could not reach Gumroad. Pro stays active during the 7-day offline grace period." : "Gumroad could not verify the license right now. Pro stays active during the 7-day offline grace period."
      };
    }
    const expiredGrace = sameKey && prev.status === "active" && prev.lastVerifiedAt > 0 && now - prev.lastVerifiedAt > OFFLINE_GRACE_MS;
    return {
      key: normalizedKey,
      status: "free",
      lastVerifiedAt: sameKey ? prev.lastVerifiedAt : 0,
      lastAttemptAt: now,
      email: "",
      purchaseId: "",
      productName: "",
      offline: false,
      reason: expiredGrace ? "offline_grace_expired" : result.reason,
      message: expiredGrace ? LICENSE_MESSAGES.offline_grace_expired : result.message
    };
  }
  return {
    key: normalizedKey,
    status: "free",
    lastVerifiedAt: sameKey ? prev.lastVerifiedAt : 0,
    lastAttemptAt: now,
    email: "",
    purchaseId: "",
    productName: "",
    offline: false,
    reason: result.reason,
    message: result.message
  };
}
function isLicenseActive(state, now) {
  if (!state || state.status !== "active") return false;
  if (!state.lastVerifiedAt || state.lastVerifiedAt <= 0) return false;
  return now - state.lastVerifiedAt <= OFFLINE_GRACE_MS;
}
function licenseGraceUntil(state) {
  if (!state.lastVerifiedAt) return 0;
  return state.lastVerifiedAt + OFFLINE_GRACE_MS;
}
function shouldReverify(state, now, intervalMs = REVERIFY_INTERVAL_MS) {
  if (!state) return false;
  if (!normalizeLicenseKey(state.key)) return false;
  if (!state.lastAttemptAt) return true;
  return now - state.lastAttemptAt >= intervalMs;
}
function describeLicenseState(state, now) {
  if (!state || !normalizeLicenseKey(state.key)) {
    return "Free \u2014 no license key saved.";
  }
  if (isLicenseActive(state, now)) {
    const who = state.email ? ` (${state.email})` : "";
    if (state.offline) {
      const until = new Date(licenseGraceUntil(state)).toISOString().slice(0, 10);
      return `Pro active \u2014 offline grace until ${until}. Reconnect to verify.`;
    }
    return `Pro active${who}. Lifetime license.`;
  }
  if (state.status === "active") {
    return `Free \u2014 offline grace expired. ${LICENSE_MESSAGES.offline_grace_expired}`;
  }
  return `Free \u2014 ${state.message || LICENSE_MESSAGES[state.reason] || LICENSE_MESSAGES.invalid_key}`;
}

// src/core/matrix.ts
function discoverEnvFileNames(rootFileNames, configured = DEFAULT_ENVIRONMENT_FILES) {
  const candidates = rootFileNames.filter((name) => {
    if (name === SCHEMA_FILE_NAME) return false;
    if (!/^\.env(\..+)?$/.test(name)) return false;
    const lower = name.toLowerCase();
    if (TEMPLATE_SUFFIXES.some((suffix) => lower.endsWith(suffix))) return false;
    return true;
  });
  const set = new Set(candidates);
  const ordered = [];
  for (const name of configured) {
    if (set.has(name) && !ordered.includes(name)) ordered.push(name);
  }
  if (set.has(".env") && !ordered.includes(".env")) ordered.unshift(".env");
  for (const name of [...set].sort()) {
    if (!ordered.includes(name)) ordered.push(name);
  }
  return ordered;
}
function buildMatrix(files, options = {}) {
  const secretSet = new Set(
    options.schemaSecretKeys ? Array.from(options.schemaSecretKeys) : []
  );
  const fileNames = files.map((file) => file.name);
  const existingFiles = files.filter((file) => file.text !== null).map((file) => file.name);
  const parsed = /* @__PURE__ */ new Map();
  for (const file of files) {
    parsed.set(file.name, file.text === null ? null : parseEnv(file.text));
  }
  const keyOrder = [];
  const seen = /* @__PURE__ */ new Set();
  for (const file of files) {
    const p = parsed.get(file.name);
    if (!p) continue;
    for (const key of p.map.keys()) {
      if (!seen.has(key)) {
        seen.add(key);
        keyOrder.push(key);
      }
    }
  }
  const perFile = {};
  for (const name of fileNames) perFile[name] = { set: 0, empty: 0, missing: 0 };
  const rows = [];
  const driftedKeys = [];
  for (const key of keyOrder) {
    const sensitive = secretSet.has(key) || isSensitiveKey(key);
    const cells = {};
    const states = /* @__PURE__ */ new Set();
    for (const file of files) {
      const p = parsed.get(file.name);
      if (!p) {
        cells[file.name] = { present: false, empty: false, display: "", state: "missing" };
        perFile[file.name].missing++;
        continue;
      }
      const entry = p.map.get(key);
      if (!entry) {
        cells[file.name] = { present: false, empty: false, display: "", state: "missing" };
        perFile[file.name].missing++;
        states.add("missing");
        continue;
      }
      if (entry.value === "") {
        cells[file.name] = { present: true, empty: true, display: "(empty)", state: "empty" };
        perFile[file.name].empty++;
        states.add("empty");
      } else {
        cells[file.name] = {
          present: true,
          empty: false,
          display: maskValue(entry.value, key, secretSet.has(key)),
          state: "set"
        };
        perFile[file.name].set++;
        states.add("set");
      }
    }
    const drift = existingFiles.length > 1 && states.size > 1;
    if (drift) driftedKeys.push(key);
    rows.push({ key, sensitive, cells, drift });
  }
  return {
    files: fileNames,
    existingFiles,
    rows,
    driftedKeys,
    summary: {
      files: fileNames.length,
      existingFiles: existingFiles.length,
      variables: rows.length,
      driftedRows: driftedKeys.length,
      perFile
    },
    generatedAt: options.generatedAt ?? (/* @__PURE__ */ new Date()).toISOString()
  };
}

// src/core/matrixHtml.ts
function escapeHtml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function buildMatrixHtml(matrix, options = {}) {
  const nonce = options.nonce ?? "envlens";
  const csp = `default-src 'none'; style-src 'nonce-${nonce}'; img-src data:;`;
  const headerCells = matrix.files.map((name) => {
    const exists = matrix.existingFiles.includes(name);
    return `<th class="${exists ? "" : "missing-file"}">${escapeHtml(name)}${exists ? "" : ' <span class="tag">not found</span>'}</th>`;
  }).join("");
  const bodyRows = matrix.rows.map((row) => {
    const cells = matrix.files.map((name) => {
      const cell = row.cells[name];
      const exists = matrix.existingFiles.includes(name);
      if (!exists) return `<td class="cell missing-file">\u2014</td>`;
      if (cell.state === "missing") return `<td class="cell missing">\u2014 missing</td>`;
      if (cell.state === "empty") return `<td class="cell empty">(empty)</td>`;
      return `<td class="cell set">${escapeHtml(cell.display)}</td>`;
    }).join("");
    const lock = row.sensitive ? `<span class="lock" title="sensitive value masked">&#128274;</span> ` : "";
    const driftBadge = row.drift ? ` <span class="drift-badge">drift</span>` : "";
    return `<tr class="${row.drift ? "drift" : ""}"><th scope="row" class="key">${lock}${escapeHtml(row.key)}${driftBadge}</th>${cells}</tr>`;
  }).join("\n");
  const perFileSummary = matrix.files.filter((name) => matrix.existingFiles.includes(name)).map((name) => {
    const s = matrix.summary.perFile[name];
    return `<div class="file-card"><div class="file-name">${escapeHtml(name)}</div><div class="file-stats"><span class="ok">${s.set} set</span><span class="warn">${s.empty} empty</span><span class="muted">${s.missing} missing</span></div></div>`;
  }).join("");
  const emptyState = matrix.rows.length === 0 ? `<div class="empty-state">No environment files with variables were found in the workspace root.</div>` : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${PRODUCT_NAME} \u2014 Environment Matrix</title>
<style nonce="${nonce}">
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px 28px 40px; background: #0f172a; color: #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Malgun Gothic", sans-serif; font-size: 13px; }
  h1 { font-size: 22px; margin: 0 0 4px; letter-spacing: -0.01em; }
  .sub { color: #94a3b8; margin-bottom: 18px; font-size: 12.5px; }
  .badge { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #064e3b; color: #6ee7b7; border: 1px solid #059669; vertical-align: middle; margin-left: 8px; }
  .cards { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 18px; }
  .stat { background: #111c2e; border: 1px solid #1e3a5f; border-radius: 10px; padding: 12px 16px; min-width: 140px; }
  .stat .num { font-size: 22px; font-weight: 800; color: #38bdf8; }
  .stat .label { color: #94a3b8; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.05em; }
  .stat.drift .num { color: #fbbf24; }
  .file-card { background: #111c2e; border: 1px solid #1e3a5f; border-radius: 10px; padding: 10px 14px; min-width: 170px; }
  .file-name { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 700; color: #e2e8f0; margin-bottom: 4px; }
  .file-stats { display: flex; gap: 10px; font-size: 11.5px; }
  .ok { color: #34d399; } .warn { color: #fbbf24; } .muted { color: #64748b; }
  table { width: 100%; border-collapse: separate; border-spacing: 0; background: #111c2e; border: 1px solid #1e3a5f; border-radius: 12px; overflow: hidden; }
  th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid #1e293b; vertical-align: top; }
  thead th { background: #16233a; color: #93c5fd; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; position: sticky; top: 0; }
  tbody th.key { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 600; color: #f1f5f9; white-space: nowrap; }
  tbody tr:last-child th, tbody tr:last-child td { border-bottom: none; }
  td.cell { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; color: #cbd5e1; word-break: break-all; max-width: 340px; }
  td.set { color: #a7f3d0; }
  td.empty { color: #fbbf24; font-style: italic; }
  td.missing { color: #64748b; }
  .missing-file { color: #475569 !important; }
  tr.drift th.key { box-shadow: inset 3px 0 0 #fbbf24; }
  .drift-badge { font-size: 10px; font-weight: 700; color: #78350f; background: #fbbf24; border-radius: 999px; padding: 1px 7px; margin-left: 6px; text-transform: uppercase; letter-spacing: 0.03em; }
  .tag { font-family: inherit; font-size: 10px; color: #64748b; font-weight: 400; }
  .lock { font-size: 11px; }
  .legend { margin-top: 14px; color: #94a3b8; font-size: 11.5px; display: flex; gap: 18px; flex-wrap: wrap; }
  .legend b { color: #cbd5e1; }
  .empty-state { padding: 28px; text-align: center; color: #94a3b8; }
  footer { margin-top: 18px; color: #64748b; font-size: 11px; }
</style>
</head>
<body>
  <h1>${escapeHtml(PRODUCT_NAME)} Environment Matrix <span class="badge">PRO</span></h1>
  <div class="sub">${matrix.summary.existingFiles} environment file(s) \xB7 ${matrix.summary.variables} variable(s) \xB7 generated ${escapeHtml(matrix.generatedAt.replace("T", " ").slice(0, 19))} UTC</div>
  <div class="cards">
    <div class="stat"><div class="num">${matrix.summary.variables}</div><div class="label">Variables</div></div>
    <div class="stat"><div class="num">${matrix.summary.existingFiles}</div><div class="label">Env files found</div></div>
    <div class="stat ${matrix.summary.driftedRows > 0 ? "drift" : ""}"><div class="num">${matrix.summary.driftedRows}</div><div class="label">Drifted variables</div></div>
    ${perFileSummary}
  </div>
  ${emptyState}
  ${matrix.rows.length > 0 ? `<table>
    <thead><tr><th>Variable</th>${headerCells}</tr></thead>
    <tbody>
${bodyRows}
    </tbody>
  </table>` : ""}
  <div class="legend">
    <span><b>\u2014 missing</b> not defined in that file</span>
    <span><b>(empty)</b> defined with an empty value</span>
    <span><b>&#128274;</b> sensitive value masked</span>
    <span><b>drift</b> environments disagree</span>
  </div>
  <footer>${escapeHtml(PRODUCT_NAME)} ${escapeHtml(PRODUCT_VERSION)} \xB7 sensitive values are masked \u2014 no raw secrets are shown or embedded.</footer>
</body>
</html>`;
}

// src/core/schema.ts
var NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
var SIMPLE_TYPES = /* @__PURE__ */ new Set(["string", "number", "boolean", "url", "email", "json", "port"]);
var NUMERIC_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
var BOOLEAN_RE = /^(true|false|1|0|yes|no|on|off)$/i;
var STRICT_RE = /^#\s*@strict\s+(true|false)\b/i;
function parseType(text) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const enumParen = /^enum\s*\(([^)]*)\)\s*/i.exec(trimmed);
  if (enumParen) {
    const values = enumParen[1].split(",").map((v) => v.trim()).filter(Boolean);
    if (values.length === 0) return { type: "enum", rest: trimmed.slice(enumParen[0].length), error: "enum(...) needs at least one value" };
    return { type: "enum", rest: trimmed.slice(enumParen[0].length), enumValues: values };
  }
  const enumEq = /^enum\s*=\s*(\S+)\s*/i.exec(trimmed);
  if (enumEq) {
    const values = enumEq[1].split(",").map((v) => v.trim()).filter(Boolean);
    return { type: "enum", rest: trimmed.slice(enumEq[0].length), enumValues: values };
  }
  const word = /^([A-Za-z]+)/.exec(trimmed);
  if (!word) return { type: "string", rest: trimmed, error: `unknown type "${trimmed.split(/\s+/)[0]}"` };
  const lower = word[1].toLowerCase();
  if (!SIMPLE_TYPES.has(lower)) {
    return { type: "string", rest: trimmed.slice(word[0].length), error: `unknown type "${word[1]}" (use string, number, boolean, url, email, json, port or enum(...))` };
  }
  return { type: lower, rest: trimmed.slice(word[0].length) };
}
function parseSchema(text) {
  const lines = (text ?? "").replace(/^\uFEFF/, "").split(/\r?\n/);
  const rules = [];
  const ruleMap = /* @__PURE__ */ new Map();
  const errors = [];
  let strict = false;
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const line = rawLine.trim();
    if (!line) continue;
    const strictMatch = STRICT_RE.exec(line);
    if (strictMatch) {
      strict = strictMatch[1].toLowerCase() === "true";
      continue;
    }
    if (line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    let name;
    let rest = "";
    if (eq === -1) {
      name = line.split(/\s+/)[0];
      rest = "string optional";
    } else {
      name = line.slice(0, eq).trim();
      rest = line.slice(eq + 1).trim();
    }
    if (!NAME_RE.test(name)) {
      errors.push({ line: i, message: `Invalid variable name "${name}".` });
      continue;
    }
    let pattern;
    let patternFlag = "";
    const patternMatch = /\bpattern=(\/(?:\\.|[^/])+\/([a-z]*)|[^\s]+)/.exec(rest);
    if (patternMatch) {
      const rawPattern = patternMatch[1];
      if (rawPattern.startsWith("/")) {
        const lastSlash = rawPattern.lastIndexOf("/");
        pattern = rawPattern.slice(1, lastSlash);
        patternFlag = rawPattern.slice(lastSlash + 1);
      } else {
        pattern = rawPattern;
      }
      rest = rest.slice(0, patternMatch.index) + rest.slice(patternMatch.index + patternMatch[0].length);
    }
    const parsedType = parseType(rest);
    if (!parsedType) {
      errors.push({ line: i, message: `Missing type for "${name}" (for example: ${name} = string required).` });
      continue;
    }
    if (parsedType.error) {
      errors.push({ line: i, message: parsedType.error });
    }
    rest = parsedType.rest;
    let required = false;
    let optionalSeen = false;
    let secret = false;
    let min;
    let max;
    const tokens = rest.trim().split(/\s+/).filter(Boolean);
    for (const token of tokens) {
      const lower = token.toLowerCase();
      if (lower === "required") required = true;
      else if (lower === "optional") optionalSeen = true;
      else if (lower === "secret") secret = true;
      else if (lower.startsWith("min=")) {
        const n = Number(lower.slice(4));
        if (Number.isFinite(n)) min = n;
        else errors.push({ line: i, message: `min= needs a number for "${name}".` });
      } else if (lower.startsWith("max=")) {
        const n = Number(lower.slice(4));
        if (Number.isFinite(n)) max = n;
        else errors.push({ line: i, message: `max= needs a number for "${name}".` });
      } else {
        errors.push({ line: i, message: `Unknown modifier "${token}" for "${name}".` });
      }
    }
    void optionalSeen;
    if (pattern !== void 0) {
      try {
        const flags = patternFlag.replace(/[^ims]/g, "");
        new RegExp(pattern, flags);
      } catch (error) {
        errors.push({ line: i, message: `Invalid pattern for "${name}": ${error instanceof Error ? error.message : String(error)}` });
        pattern = void 0;
      }
    }
    const rule = {
      name,
      type: parsedType.type,
      required,
      secret,
      ...pattern !== void 0 ? { pattern } : {},
      ...min !== void 0 ? { min } : {},
      ...max !== void 0 ? { max } : {},
      ...parsedType.enumValues ? { enumValues: parsedType.enumValues } : {},
      line: i
    };
    rules.push(rule);
    ruleMap.set(name, rule);
  }
  return { rules, ruleMap, errors, strict };
}
function secretKeysFromSchema(schemaText) {
  const set = /* @__PURE__ */ new Set();
  if (!schemaText) return set;
  const parsed = parseSchema(schemaText);
  for (const rule of parsed.rules) {
    if (rule.secret) set.add(rule.name);
  }
  return set;
}
function describeValue(rule, value) {
  if (rule.secret || isSensitiveKey(rule.name)) return maskSecretString(value);
  const shown = value.length > 48 ? `${value.slice(0, 45)}...` : value;
  return `"${shown}"`;
}
function validateScalar(rule, value) {
  const issues = [];
  const shown = describeValue(rule, value);
  const push = (code, message) => {
    issues.push({ key: rule.name, severity: "error", code, message });
  };
  switch (rule.type) {
    case "number": {
      if (!NUMERIC_RE.test(value.trim())) {
        push("invalid-type", `"${rule.name}" must be a number (got ${shown}).`);
      } else {
        const num = Number(value);
        if (rule.min !== void 0 && num < rule.min) {
          push("out-of-range", `"${rule.name}" must be >= ${rule.min} (got ${num}).`);
        }
        if (rule.max !== void 0 && num > rule.max) {
          push("out-of-range", `"${rule.name}" must be <= ${rule.max} (got ${num}).`);
        }
      }
      break;
    }
    case "port": {
      if (!/^\d+$/.test(value.trim())) {
        push("invalid-type", `"${rule.name}" must be a port number 1-65535 (got ${shown}).`);
      } else {
        const num = Number(value);
        if (num < 1 || num > 65535) {
          push("out-of-range", `"${rule.name}" must be a port number 1-65535 (got ${num}).`);
        } else {
          if (rule.min !== void 0 && num < rule.min) push("out-of-range", `"${rule.name}" must be >= ${rule.min} (got ${num}).`);
          if (rule.max !== void 0 && num > rule.max) push("out-of-range", `"${rule.name}" must be <= ${rule.max} (got ${num}).`);
        }
      }
      break;
    }
    case "boolean": {
      if (!BOOLEAN_RE.test(value.trim())) {
        push("invalid-type", `"${rule.name}" must be a boolean (true/false) (got ${shown}).`);
      }
      break;
    }
    case "url": {
      let ok = false;
      try {
        const url = new URL(value.trim());
        ok = /^[a-z][a-z0-9+.-]*:$/i.test(url.protocol) && url.hostname.length > 0 && !/\s/.test(value.trim());
      } catch {
        ok = false;
      }
      if (!ok) push("invalid-type", `"${rule.name}" must be a valid URL (got ${shown}).`);
      break;
    }
    case "email": {
      if (!EMAIL_RE.test(value.trim())) {
        push("invalid-type", `"${rule.name}" must be a valid email address (got ${shown}).`);
      }
      break;
    }
    case "json": {
      try {
        JSON.parse(value);
      } catch {
        push("invalid-json", `"${rule.name}" must be valid JSON.`);
      }
      break;
    }
    case "enum": {
      const allowed = rule.enumValues ?? [];
      if (!allowed.includes(value)) {
        push("invalid-enum", `"${rule.name}" must be one of: ${allowed.join(", ")} (got ${shown}).`);
      }
      break;
    }
    case "string":
    default: {
      if (rule.min !== void 0 && value.length < rule.min) {
        push("out-of-range", `"${rule.name}" must be at least ${rule.min} characters (got ${value.length}).`);
      }
      if (rule.max !== void 0 && value.length > rule.max) {
        push("out-of-range", `"${rule.name}" must be at most ${rule.max} characters (got ${value.length}).`);
      }
      break;
    }
  }
  if (rule.pattern !== void 0) {
    try {
      const re = new RegExp(rule.pattern);
      if (!re.test(value)) {
        push("pattern-mismatch", `"${rule.name}" does not match the schema pattern /${rule.pattern}/ (got ${shown}).`);
      }
    } catch {
    }
  }
  return issues;
}
function validateEnvAgainstSchema(envText, schemaText, options = {}) {
  const allowEmpty = options.allowEmpty === true;
  const sourceLabel = options.sourceLabel ?? ".env";
  const parsedSchema = parseSchema(schemaText);
  const parsedEnv = parseEnv(envText);
  const issues = [];
  for (const rule of parsedSchema.rules) {
    const entry = parsedEnv.map.get(rule.name);
    if (!entry) {
      if (rule.required) {
        issues.push({
          key: rule.name,
          severity: "error",
          code: "missing-required",
          message: `Required variable "${rule.name}" is missing from ${sourceLabel}.`
        });
      }
      continue;
    }
    if (entry.value === "") {
      if (rule.required && !allowEmpty) {
        issues.push({
          key: rule.name,
          severity: "error",
          code: "empty-required",
          message: `Required variable "${rule.name}" is empty in ${sourceLabel}.`,
          line: entry.line,
          keyColumn: entry.keyColumn,
          keyLength: entry.keyLength
        });
      }
      continue;
    }
    const scalarIssues = validateScalar(rule, entry.value);
    for (const issue of scalarIssues) {
      issues.push({
        ...issue,
        message: issue.message.replace(/\.$/, ` in ${sourceLabel}.`),
        line: entry.line,
        keyColumn: entry.keyColumn,
        keyLength: entry.keyLength
      });
    }
  }
  const reportUndeclared = options.reportUndeclared === true || parsedSchema.strict;
  if (reportUndeclared) {
    for (const entry of parsedEnv.entries) {
      if (parsedEnv.map.get(entry.key) !== entry) continue;
      if (parsedSchema.ruleMap.has(entry.key)) continue;
      issues.push({
        key: entry.key,
        severity: "warning",
        code: "undeclared",
        message: `"${entry.key}" is in ${sourceLabel} but not declared in .env.schema.`,
        line: entry.line,
        keyColumn: entry.keyColumn,
        keyLength: entry.keyLength
      });
    }
  }
  const counts = { errors: 0, warnings: 0, infos: 0 };
  for (const issue of issues) {
    if (issue.severity === "error") counts.errors++;
    else if (issue.severity === "warning") counts.warnings++;
    else counts.infos++;
  }
  return { issues, parseErrors: parsedSchema.errors, rules: parsedSchema.rules, counts };
}
function generateSchemaFromEnv(envText) {
  const parsed = parseEnv(envText);
  const keys = [...parsed.map.keys()];
  const out = [
    "# EnvLens schema \u2014 generated from .env",
    "# FORMAT: NAME = type [required|optional] [secret] [pattern=REGEX] [min=N] [max=N]",
    "# Types: string | number | boolean | url | email | json | port | enum(a,b,c)",
    ""
  ];
  for (const key of keys) {
    const value = parsed.map.get(key)?.value ?? "";
    let type = "string";
    if (value !== "") {
      if (NUMERIC_RE.test(value.trim())) type = "number";
      else if (/^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(value.trim())) type = "url";
      else if (BOOLEAN_RE.test(value.trim())) type = "boolean";
      else if (EMAIL_RE.test(value.trim())) type = "email";
      else if (/^[\[{]/.test(value.trim())) {
        try {
          JSON.parse(value);
          type = "json";
        } catch {
          type = "string";
        }
      }
    }
    const flags = [value === "" ? "optional" : "required"];
    if (isSensitiveKey(key)) flags.push("secret");
    out.push(`${key} = ${type} ${flags.join(" ")}`);
  }
  return out.join("\n") + "\n";
}

// src/core/report.ts
function buildEnvReport(input) {
  const generatedAt = input.generatedAt ?? (/* @__PURE__ */ new Date()).toISOString();
  const schemaText = input.schemaText ?? null;
  const secretKeys = secretKeysFromSchema(schemaText);
  const matrix = buildMatrix(input.files, { schemaSecretKeys: secretKeys, generatedAt });
  const issues = [];
  let rules = 0;
  if (schemaText) {
    for (const file of input.files) {
      if (file.text === null) continue;
      if (file.name.toLowerCase().endsWith(".example")) continue;
      const result = validateEnvAgainstSchema(file.text, schemaText, {
        allowEmpty: false,
        sourceLabel: file.name
      });
      rules = result.rules.length;
      issues.push(...result.issues);
    }
  }
  const existingParsed = /* @__PURE__ */ new Set();
  for (const file of input.files) {
    if (file.text !== null && !file.name.toLowerCase().endsWith(".example")) existingParsed.add(file.name);
  }
  const allKnownKeys = /* @__PURE__ */ new Set();
  for (const file of input.files) {
    if (file.text === null) continue;
    for (const key of parseEnv(file.text).map.keys()) allKnownKeys.add(key);
  }
  const used = input.usedKeys ?? [];
  const missing = used.filter((entry) => !allKnownKeys.has(entry.name));
  const schemaErrors = issues.filter((i) => i.severity === "error").length;
  const schemaWarnings = issues.filter((i) => i.severity === "warning").length;
  const files = input.files.map((file) => {
    const parsed = file.text === null ? null : parseEnv(file.text);
    let empty = 0;
    if (parsed) {
      for (const entry of parsed.map.values()) if (entry.value === "") empty++;
    }
    return {
      name: file.name,
      present: file.text !== null,
      variables: parsed ? parsed.map.size : 0,
      empty
    };
  });
  return {
    product: { name: PRODUCT_NAME, version: PRODUCT_VERSION },
    generatedAt,
    project: input.rootName,
    summary: {
      files: files.length,
      existingFiles: matrix.summary.existingFiles,
      variables: matrix.summary.variables,
      driftedRows: matrix.summary.driftedRows,
      schemaErrors,
      schemaWarnings,
      codeUsed: used.length,
      codeMissing: missing.length
    },
    files,
    matrix,
    schema: { present: schemaText !== null, rules, issues },
    code: { scanned: used.length > 0 || Boolean(input.usedKeys), used: used.length, missing }
  };
}
function mdCell(value) {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}
function reportToMarkdown(data) {
  const lines = [];
  lines.push(`# ${data.product.name} Environment Report \u2014 ${data.project}`);
  lines.push("");
  lines.push(`- Generated: ${data.generatedAt}`);
  lines.push(`- Tool: ${data.product.name} ${data.product.version}`);
  lines.push(`- Env files: ${data.files.map((f) => `\`${f.name}\``).join(", ") || "(none)"}`);
  lines.push("");
  lines.push("## Summary");
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("| --- | --- |");
  lines.push(`| Env files found | ${data.summary.existingFiles} / ${data.summary.files} |`);
  lines.push(`| Variables tracked | ${data.summary.variables} |`);
  lines.push(`| Drifted variables | ${data.summary.driftedRows} |`);
  lines.push(`| Schema errors | ${data.summary.schemaErrors} |`);
  lines.push(`| Schema warnings | ${data.summary.schemaWarnings} |`);
  lines.push(`| Code variables missing from all env files | ${data.summary.codeMissing} (of ${data.summary.codeUsed} used) |`);
  lines.push("");
  lines.push("## Environment Matrix (sensitive values masked)");
  lines.push("");
  lines.push(`| Variable | ${data.matrix.files.map((name) => `\`${name}\``).join(" | ")} |`);
  lines.push(`| --- | ${data.matrix.files.map(() => "---").join(" | ")} |`);
  for (const row of data.matrix.rows) {
    const label = row.sensitive ? `\u{1F512} \`${row.key}\`` : `\`${row.key}\``;
    const cells = data.matrix.files.map((name) => {
      if (!data.matrix.existingFiles.includes(name)) return "\u2014";
      const cell = row.cells[name];
      if (cell.state === "missing") return "\u2014 missing";
      if (cell.state === "empty") return "(empty)";
      return mdCell(cell.display);
    });
    lines.push(`| ${label}${row.drift ? " \u26A0 drift" : ""} | ${cells.join(" | ")} |`);
  }
  lines.push("");
  lines.push("Legend: `\u2014` file not found \xB7 `\u2014 missing` not defined in that file \xB7 `(empty)` defined with an empty value \xB7 \u{1F512} sensitive value masked.");
  lines.push("");
  lines.push("## Schema Validation");
  lines.push("");
  if (!data.schema.present) {
    lines.push("No `.env.schema` file found. Add one to enable type, required, URL, number, enum and pattern validation.");
  } else if (data.schema.issues.length === 0) {
    lines.push(`No issues \u2014 ${data.schema.rules} rule(s) validated.`);
  } else {
    lines.push(`${data.schema.issues.length} issue(s): ${data.summary.schemaErrors} error(s), ${data.summary.schemaWarnings} warning(s).`);
    lines.push("");
    lines.push("| Severity | Variable | Message |");
    lines.push("| --- | --- | --- |");
    for (const issue of data.schema.issues) {
      lines.push(`| ${issue.severity} | \`${issue.key}\` | ${mdCell(issue.message)} |`);
    }
  }
  lines.push("");
  lines.push("## Variables used in code but missing from all env files");
  lines.push("");
  if (data.code.missing.length === 0) {
    lines.push(data.code.scanned ? "None \u2014 every variable referenced in code is declared in at least one env file." : "Code scan was not run.");
  } else {
    for (const item of data.code.missing) {
      const files = item.files.length > 0 ? ` \u2014 ${item.files.join(", ")}` : "";
      lines.push(`- \`${item.name}\`${files}`);
    }
  }
  lines.push("");
  lines.push("---");
  lines.push("_No raw secret values are included in this report. Sensitive values are masked._");
  lines.push("");
  return lines.join("\n");
}
function reportToJson(data) {
  return JSON.stringify(data, null, 2) + "\n";
}
function timestampForFile(date = /* @__PURE__ */ new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

// src/core/sync.ts
function findExampleEntries(entries) {
  const issues = [];
  for (const entry of entries) {
    if (entry.value === "") continue;
    if (looksLikePlaceholder(entry.value)) continue;
    if (isSensitiveKey(entry.key) || valueLooksSensitive(entry.value)) {
      issues.push({
        key: entry.key,
        line: entry.line,
        keyColumn: entry.keyColumn,
        keyLength: entry.keyLength
      });
    }
  }
  return issues;
}
function compareEnvFiles(envText, exampleText) {
  const envPresent = envText !== null;
  const examplePresent = exampleText !== null;
  const envParsed = parseEnv(envText ?? "");
  const exampleParsed = parseEnv(exampleText ?? "");
  const envKeyList = envKeys(envParsed);
  const exampleKeyList = envKeys(exampleParsed);
  const envSet = new Set(envKeyList);
  const exampleSet = new Set(exampleKeyList);
  const missingInEnv = examplePresent ? exampleKeyList.filter((key) => !envSet.has(key)) : [];
  const missingInExample = envPresent && examplePresent ? envKeyList.filter((key) => !exampleSet.has(key)) : [];
  const emptyInEnv = [];
  const emptyInExample = [];
  if (envPresent && examplePresent) {
    for (const key of envKeyList) {
      if (!exampleSet.has(key)) continue;
      const envEntry = envParsed.map.get(key);
      const exampleEntry = exampleParsed.map.get(key);
      if (!envEntry || !exampleEntry) continue;
      if (envEntry.value === "" && exampleEntry.value !== "") {
        emptyInEnv.push({
          key,
          line: envEntry.line,
          keyColumn: envEntry.keyColumn,
          keyLength: envEntry.keyLength
        });
      }
      if (exampleEntry.value === "" && envEntry.value !== "") {
        emptyInExample.push(key);
      }
    }
  }
  const sensitiveValuesInExample = examplePresent ? findExampleEntries(exampleParsed.entries) : [];
  const inSync = envPresent && examplePresent && missingInEnv.length === 0 && missingInExample.length === 0 && emptyInEnv.length === 0 && envParsed.duplicates.length === 0 && exampleParsed.duplicates.length === 0 && sensitiveValuesInExample.length === 0;
  return {
    envPresent,
    examplePresent,
    envKeys: envKeyList,
    exampleKeys: exampleKeyList,
    missingInEnv,
    missingInExample,
    emptyInEnv,
    duplicatesInEnv: envParsed.duplicates,
    duplicatesInExample: exampleParsed.duplicates,
    sensitiveValuesInExample,
    emptyInExample,
    inSync
  };
}
function summarizeSync(report) {
  if (!report.envPresent && !report.examplePresent) {
    return "No .env or .env.example found in the workspace root.";
  }
  if (!report.envPresent) {
    return `.env not found \u2014 ${report.exampleKeys.length} variable(s) documented in .env.example.`;
  }
  if (!report.examplePresent) {
    return `.env.example not found \u2014 ${report.envKeys.length} variable(s) in .env are undocumented.`;
  }
  if (report.inSync) {
    return `.env and .env.example are in sync (${report.envKeys.length} variables).`;
  }
  const parts = [];
  if (report.missingInEnv.length > 0) parts.push(`${report.missingInEnv.length} missing in .env`);
  if (report.missingInExample.length > 0) parts.push(`${report.missingInExample.length} undocumented in .env.example`);
  if (report.emptyInEnv.length > 0) parts.push(`${report.emptyInEnv.length} empty in .env`);
  if (report.sensitiveValuesInExample.length > 0) {
    parts.push(`${report.sensitiveValuesInExample.length} real-looking secret(s) in .env.example`);
  }
  if (report.duplicatesInEnv.length > 0) parts.push(`${report.duplicatesInEnv.length} duplicate key(s) in .env`);
  return `.env vs .env.example drift: ${parts.join(", ")}.`;
}

// src/extension.ts
var runtime = null;
var httpsFetcher = (request2) => new Promise((resolve2, reject) => {
  let settled = false;
  try {
    const url = new URL(request2.url);
    const req = https.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || 443,
        path: `${url.pathname}${url.search}`,
        method: request2.method,
        headers: {
          ...request2.headers,
          "Content-Length": Buffer.byteLength(request2.body),
          Accept: "application/json",
          "User-Agent": `${PRODUCT_NAME}/${PRODUCT_VERSION} (VS Code extension)`
        }
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          if (settled) return;
          settled = true;
          let json;
          try {
            json = JSON.parse(body);
          } catch {
            json = void 0;
          }
          resolve2({ status: res.statusCode ?? 0, text: body, json });
        });
      }
    );
    req.setTimeout(LICENSE_REQUEST_TIMEOUT_MS, () => {
      req.destroy(new Error(`${PRODUCT_NAME} license request timed out`));
    });
    req.on("error", (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
    req.write(request2.body);
    req.end();
  } catch (error) {
    if (!settled) {
      settled = true;
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  }
});
function getConfig() {
  return vscode.workspace.getConfiguration("envlens");
}
function readSettings() {
  const cfg = getConfig();
  const enabled = cfg.get("enabled", true) !== false;
  const rawFiles = cfg.get("environmentFiles", DEFAULT_ENVIRONMENT_FILES);
  const environmentFiles = Array.isArray(rawFiles) ? rawFiles.map((item) => String(item).trim()).filter(Boolean) : DEFAULT_ENVIRONMENT_FILES;
  const rawIgnored = cfg.get("ignoredVariables", []);
  const ignoredVariables = Array.isArray(rawIgnored) ? rawIgnored.map((item) => String(item).trim()).filter(Boolean) : [];
  const rawSchemaFile = String(cfg.get("schemaFile", SCHEMA_FILE_NAME) ?? SCHEMA_FILE_NAME).trim() || SCHEMA_FILE_NAME;
  const schemaReportUndeclared = cfg.get("schemaReportUndeclared", false) === true;
  return {
    enabled,
    environmentFiles: environmentFiles.length > 0 ? environmentFiles : DEFAULT_ENVIRONMENT_FILES,
    ignoredVariables,
    schemaFile: rawSchemaFile,
    schemaReportUndeclared
  };
}
function workspaceRoot() {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) return void 0;
  return folders[0].uri.fsPath;
}
function requireWorkspaceRoot() {
  const root = workspaceRoot();
  if (!root) {
    void vscode.window.showWarningMessage(`${PRODUCT_NAME}: open a workspace folder first.`);
    return void 0;
  }
  return root;
}
function readFileText(root, name) {
  const abs = path.resolve(root, name);
  const open = (vscode.workspace.textDocuments ?? []).find(
    (doc) => doc.uri && doc.uri.scheme === "file" && path.resolve(doc.uri.fsPath) === abs
  );
  if (open) return open.getText();
  try {
    return fs.readFileSync(abs, "utf8");
  } catch {
    return null;
  }
}
async function writeWorkspaceText(absPath, text) {
  const open = (vscode.workspace.textDocuments ?? []).find(
    (doc) => doc.uri && doc.uri.scheme === "file" && path.resolve(doc.uri.fsPath) === absPath
  );
  if (open) {
    const full = new vscode.Range(new vscode.Position(0, 0), open.positionAt(open.getText().length));
    const edit = new vscode.WorkspaceEdit();
    edit.replace(open.uri, full, text);
    const applied = await vscode.workspace.applyEdit(edit);
    if (!applied) throw new Error("the editor rejected the edit");
  }
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, text, "utf8");
}
function isEnvRelatedName(base) {
  return /^\.env(\..+)?$/.test(base);
}
function isEnvRelatedPath(fsPath) {
  return isEnvRelatedName(path.basename(fsPath));
}
function isCodeDocument(doc) {
  if (!doc || !doc.uri || doc.uri.scheme !== "file") return false;
  if (doc.isClosed === true) return false;
  const base = path.basename(doc.uri.fsPath);
  if (isEnvRelatedName(base)) return false;
  if (base.endsWith(".d.ts")) return false;
  const ext = path.extname(base).toLowerCase();
  return CODE_EXTENSIONS.has(ext);
}
function matrixFileNames(root, settings) {
  let names = [];
  try {
    names = fs.readdirSync(root);
  } catch {
    return [];
  }
  return discoverEnvFileNames(names, settings.environmentFiles);
}
function isProNow() {
  return runtime ? isLicenseActive(runtime.licenseState, Date.now()) : false;
}
function refreshStatusBar() {
  if (!runtime) return;
  const pro = isProNow();
  const summary = runtime.lastSummary;
  const issues = summary.missingInEnv + summary.codeMissing + summary.schemaErrors;
  runtime.statusBar.text = `$(layers) ${PRODUCT_NAME}${pro ? " Pro" : ""}${issues > 0 ? ` $(warning) ${issues}` : ""}`;
  runtime.statusBar.tooltip = `${PRODUCT_NAME} ${PRODUCT_VERSION} \u2014 ${describeLicenseState(
    runtime.licenseState,
    Date.now()
  )}
Click for status.`;
  runtime.statusBar.command = "envlens.showStatus";
  runtime.statusBar.show();
}
function logLine(line) {
  runtime?.output.appendLine(line);
}
async function runVerification(key, now = Date.now()) {
  if (!runtime) throw new Error("EnvLens is not activated");
  const result = await verifyGumroadLicense(key, httpsFetcher, now);
  const next = applyLicenseVerification(runtime.licenseState, key, result, now);
  runtime.licenseState = next;
  await runtime.context.globalState.update(STATE_LICENSE, next);
  refreshStatusBar();
  return next;
}
async function maybeReverifyInBackground(now) {
  if (!runtime) return;
  const state = runtime.licenseState;
  if (!shouldReverify(state, now)) return;
  try {
    await runVerification(state.key, now);
    refreshAll();
  } catch {
  }
}
async function activateLicenseCommand() {
  if (!runtime) return;
  const input = await vscode.window.showInputBox({
    title: "EnvLens Pro \u2014 Activate License",
    prompt: `Paste the Gumroad license key from your ${PRODUCT_NAME} Pro receipt (${GUMROAD_PRODUCT_URL}).`,
    placeHolder: "XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX",
    ignoreFocusOut: true,
    password: true,
    validateInput: (value) => value && value.trim().length < 8 ? "That looks too short for a Gumroad license key." : void 0
  });
  if (!input || !input.trim()) return;
  const key = normalizeLicenseKey(input);
  await runtime.context.secrets.store(SECRET_LICENSE_KEY, key);
  const next = await runVerification(key);
  const now = Date.now();
  if (isLicenseActive(next, now)) {
    const who = next.email ? ` for ${next.email}` : "";
    refreshAll();
    void vscode.window.showInformationMessage(
      `${PRODUCT_NAME} Pro activated${who}. The environment matrix, .env.schema validation, masked reports and CI workflow generation are unlocked.`
    );
  } else {
    const choice = await vscode.window.showWarningMessage(
      `${PRODUCT_NAME} Pro could not be activated: ${next.message}`,
      "Get Pro \u2014 $19",
      "Try Another Key"
    );
    if (choice === "Get Pro \u2014 $19") {
      await vscode.env.openExternal(vscode.Uri.parse(GUMROAD_PRODUCT_URL));
    } else if (choice === "Try Another Key") {
      await vscode.commands.executeCommand("envlens.activateLicense");
    }
  }
}
async function verifyLicenseCommand() {
  if (!runtime) return;
  if (!runtime.licenseState.key) {
    await vscode.commands.executeCommand("envlens.activateLicense");
    return;
  }
  const next = await runVerification(runtime.licenseState.key);
  const now = Date.now();
  if (isLicenseActive(next, now)) {
    refreshAll();
    void vscode.window.showInformationMessage(
      next.offline ? "Gumroad is unreachable right now \u2014 Pro stays active during the 7-day offline grace period." : `License verified. ${describeLicenseState(next, now)}`
    );
  } else {
    refreshAll();
    void vscode.window.showWarningMessage(`${PRODUCT_NAME} Pro is not active: ${next.message}`);
  }
}
async function removeLicenseCommand() {
  if (!runtime) return;
  const answer = await vscode.window.showWarningMessage(
    "Remove the saved EnvLens Pro license key from this editor? You can re-activate it anytime with the same key.",
    { modal: true },
    "Remove License Key"
  );
  if (answer !== "Remove License Key") return;
  await runtime.context.secrets.delete(SECRET_LICENSE_KEY);
  runtime.licenseState = createEmptyLicenseState();
  await runtime.context.globalState.update(STATE_LICENSE, runtime.licenseState);
  refreshAll();
  void vscode.window.showInformationMessage("EnvLens license key removed. You are back on the Free tier.");
}
async function promptUpgrade(reasonText) {
  const choice = await vscode.window.showWarningMessage(
    reasonText ?? `${PRODUCT_NAME} Pro ($19 one-time lifetime license) unlocks the multi-environment matrix view, .env.schema validation, masked reports and GitHub Actions workflow generation.`,
    "Get Pro \u2014 $19",
    "Enter License Key"
  );
  if (choice === "Get Pro \u2014 $19") {
    await vscode.env.openExternal(vscode.Uri.parse(GUMROAD_PRODUCT_URL));
  } else if (choice === "Enter License Key") {
    await vscode.commands.executeCommand("envlens.activateLicense");
  }
}
async function openUpgradeCommand() {
  await vscode.env.openExternal(vscode.Uri.parse(GUMROAD_PRODUCT_URL));
}
function ensurePro(featureLabel) {
  if (isProNow()) return true;
  void promptUpgrade(`${featureLabel} is a ${PRODUCT_NAME} Pro feature ($19 one-time lifetime license).`);
  return false;
}
function pointRange(line, column, length) {
  const start = new vscode.Position(Math.max(0, line), Math.max(0, column));
  const end = new vscode.Position(Math.max(0, line), Math.max(0, column) + Math.max(1, length));
  return new vscode.Range(start, end);
}
function makeDiagnostic(range, message, severity, code) {
  const diag = new vscode.Diagnostic(range, message, severity);
  diag.source = DIAGNOSTIC_SOURCE;
  diag.code = code;
  return diag;
}
function setManaged(uriString, diagnostics) {
  if (!runtime) return;
  const uri = vscode.Uri.parse(uriString);
  if (diagnostics.length > 0) {
    runtime.diagnostics.set(uri, diagnostics);
    runtime.managedUris.add(uriString);
  } else {
    runtime.diagnostics.delete(uri);
    runtime.managedUris.delete(uriString);
  }
}
function clearManaged() {
  if (!runtime) return;
  for (const uriString of runtime.managedUris) {
    runtime.diagnostics.delete(vscode.Uri.parse(uriString));
  }
  runtime.managedUris.clear();
}
function refreshOpenCodeDocuments(root) {
  const envText = readFileText(root, ENV_FILE_NAME);
  const envKeys2 = envText === null ? /* @__PURE__ */ new Set() : new Set(parseEnv(envText).map.keys());
  const ignored = new Set(readSettings().ignoredVariables);
  const docs = (vscode.workspace.textDocuments ?? []).filter((doc) => isCodeDocument(doc));
  let missingTotal = 0;
  for (const doc of docs) {
    if (doc.isClosed === true) continue;
    const usages = scanEnvUsages(doc.getText());
    const first = /* @__PURE__ */ new Map();
    for (const usage of usages) {
      if (envKeys2.has(usage.name) || ignored.has(usage.name)) continue;
      if (!first.has(usage.name)) first.set(usage.name, usage);
    }
    missingTotal += first.size;
    const diags = [];
    for (const [name, usage] of first) {
      const message = envText === null ? `${PRODUCT_NAME}: no .env file found \u2014 "${name}" is used here.` : `${PRODUCT_NAME}: "${name}" is used here but missing from .env.`;
      diags.push(makeDiagnostic(pointRange(usage.line, usage.column, usage.end - usage.start), message, vscode.DiagnosticSeverity.Warning, "missing-env-var"));
    }
    setManaged(doc.uri.toString(), diags);
  }
  return missingTotal;
}
function refreshAll() {
  if (!runtime) return;
  clearManaged();
  const root = workspaceRoot();
  if (!root) {
    runtime.lastSummary = { missingInEnv: 0, missingInExample: 0, codeMissing: 0, schemaErrors: 0 };
    refreshStatusBar();
    return;
  }
  const settings = readSettings();
  if (!settings.enabled) {
    runtime.lastSummary = { missingInEnv: 0, missingInExample: 0, codeMissing: 0, schemaErrors: 0 };
    refreshStatusBar();
    return;
  }
  const envText = readFileText(root, ENV_FILE_NAME);
  const exampleText = readFileText(root, EXAMPLE_FILE_NAME);
  const schemaText = readFileText(root, settings.schemaFile);
  const sync = compareEnvFiles(envText, exampleText);
  const pro = isProNow();
  let schemaErrors = 0;
  if (envText !== null) {
    const envParsed = parseEnv(envText);
    const envUri = vscode.Uri.file(path.resolve(root, ENV_FILE_NAME)).toString();
    const diags = [];
    for (const key of sync.missingInEnv) {
      diags.push(
        makeDiagnostic(
          pointRange(0, 0, 1),
          `${PRODUCT_NAME}: "${key}" is defined in .env.example but missing from .env.`,
          vscode.DiagnosticSeverity.Warning,
          "missing-in-env"
        )
      );
    }
    for (const item of sync.emptyInEnv) {
      diags.push(
        makeDiagnostic(
          pointRange(item.line, item.keyColumn, item.keyLength),
          `${PRODUCT_NAME}: "${item.key}" is empty in .env but has a value in .env.example.`,
          vscode.DiagnosticSeverity.Warning,
          "empty-in-env"
        )
      );
    }
    for (const key of sync.missingInExample) {
      const entry = envParsed.map.get(key);
      if (!entry) continue;
      diags.push(
        makeDiagnostic(
          pointRange(entry.line, entry.keyColumn, entry.keyLength),
          `${PRODUCT_NAME}: "${key}" is set in .env but not documented in .env.example.`,
          vscode.DiagnosticSeverity.Information,
          "missing-in-example"
        )
      );
    }
    for (const dup of sync.duplicatesInEnv) {
      const last = dup.lines[dup.lines.length - 1];
      const entry = envParsed.entries.find((e) => e.line === last);
      diags.push(
        makeDiagnostic(
          pointRange(last, entry?.keyColumn ?? 0, dup.key.length),
          `${PRODUCT_NAME}: "${dup.key}" is defined more than once in .env (lines ${dup.lines.map((l) => l + 1).join(", ")}); the last value wins.`,
          vscode.DiagnosticSeverity.Warning,
          "duplicate-key"
        )
      );
    }
    if (exampleText === null) {
      diags.push(
        makeDiagnostic(
          pointRange(0, 0, 1),
          `${PRODUCT_NAME}: no .env.example found. Run "EnvLens: Generate .env.example from .env" to create one.`,
          vscode.DiagnosticSeverity.Information,
          "no-example"
        )
      );
    }
    if (schemaText !== null) {
      if (pro) {
        const validation = validateEnvAgainstSchema(envText, schemaText, {
          allowEmpty: false,
          reportUndeclared: settings.schemaReportUndeclared,
          sourceLabel: ".env"
        });
        for (const issue of validation.issues) {
          const range = issue.line !== void 0 ? pointRange(issue.line, issue.keyColumn ?? 0, issue.keyLength ?? issue.key.length) : pointRange(0, 0, 1);
          const severity = issue.severity === "error" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning;
          if (issue.severity === "error") schemaErrors++;
          diags.push(makeDiagnostic(range, `${PRODUCT_NAME} schema: ${issue.message}`, severity, `schema-${issue.code}`));
        }
        for (const name of matrixFileNames(root, settings)) {
          if (name === ENV_FILE_NAME) continue;
          const text = readFileText(root, name);
          if (text === null) continue;
          const res = validateEnvAgainstSchema(text, schemaText, {
            allowEmpty: false,
            reportUndeclared: settings.schemaReportUndeclared,
            sourceLabel: name
          });
          if (res.issues.length === 0) continue;
          const uri = vscode.Uri.file(path.resolve(root, name)).toString();
          const fileDiags = res.issues.map((issue) => {
            if (issue.severity === "error") schemaErrors++;
            const range = issue.line !== void 0 ? pointRange(issue.line, issue.keyColumn ?? 0, issue.keyLength ?? issue.key.length) : pointRange(0, 0, 1);
            return makeDiagnostic(
              range,
              `${PRODUCT_NAME} schema: ${issue.message}`,
              issue.severity === "error" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning,
              `schema-${issue.code}`
            );
          });
          setManaged(uri, fileDiags);
        }
      } else {
        diags.push(
          makeDiagnostic(
            pointRange(0, 0, 1),
            `${PRODUCT_NAME}: .env.schema found \u2014 validate .env against the schema with EnvLens Pro ($19 lifetime).`,
            vscode.DiagnosticSeverity.Hint,
            "pro-schema"
          )
        );
      }
    }
    setManaged(envUri, diags);
  }
  if (exampleText !== null) {
    const exParsed = parseEnv(exampleText);
    const exUri = vscode.Uri.file(path.resolve(root, EXAMPLE_FILE_NAME)).toString();
    const endLine = lastLineIndex(exampleText);
    const diags = [];
    for (const key of sync.missingInExample) {
      diags.push(
        makeDiagnostic(
          pointRange(endLine, 0, 1),
          `${PRODUCT_NAME}: "${key}" is set in .env but missing from .env.example.`,
          vscode.DiagnosticSeverity.Warning,
          "missing-in-example"
        )
      );
    }
    for (const issue of sync.sensitiveValuesInExample) {
      diags.push(
        makeDiagnostic(
          pointRange(issue.line, issue.keyColumn, issue.keyLength),
          `${PRODUCT_NAME}: "${issue.key}" looks like a real secret in .env.example. Replace it with an empty value or a placeholder.`,
          vscode.DiagnosticSeverity.Warning,
          "secret-in-example"
        )
      );
    }
    for (const dup of sync.duplicatesInExample) {
      const last = dup.lines[dup.lines.length - 1];
      const entry = exParsed.entries.find((e) => e.line === last);
      diags.push(
        makeDiagnostic(
          pointRange(last, entry?.keyColumn ?? 0, dup.key.length),
          `${PRODUCT_NAME}: "${dup.key}" is defined more than once in .env.example (lines ${dup.lines.map((l) => l + 1).join(", ")}).`,
          vscode.DiagnosticSeverity.Warning,
          "duplicate-key"
        )
      );
    }
    setManaged(exUri, diags);
  }
  if (schemaText !== null) {
    const parsed = parseSchema(schemaText);
    if (parsed.errors.length > 0) {
      const schemaUri = vscode.Uri.file(path.resolve(root, settings.schemaFile)).toString();
      const diags = parsed.errors.map(
        (err) => makeDiagnostic(pointRange(err.line, 0, 1), `${PRODUCT_NAME} schema: ${err.message}`, vscode.DiagnosticSeverity.Error, "schema-syntax")
      );
      setManaged(schemaUri, diags);
      schemaErrors += parsed.errors.length;
    }
  }
  const codeMissing = refreshOpenCodeDocuments(root);
  runtime.lastSummary = {
    missingInEnv: sync.missingInEnv.length,
    missingInExample: sync.missingInExample.length,
    codeMissing,
    schemaErrors
  };
  refreshStatusBar();
  if (runtime.matrixPanel) {
    refreshMatrixPanel(root, settings);
  }
}
function scheduleRefresh(delay = REFRESH_DEBOUNCE_MS) {
  if (!runtime) return;
  if (runtime.refreshTimer) clearTimeout(runtime.refreshTimer);
  runtime.refreshTimer = setTimeout(() => {
    if (!runtime) return;
    runtime.refreshTimer = void 0;
    try {
      refreshAll();
    } catch (error) {
      logLine(`[error] ${error instanceof Error ? error.message : String(error)}`);
    }
  }, delay);
  runtime.refreshTimer.unref?.();
}
function collectCodeUsage(root) {
  const files = [];
  const stack = [root];
  while (stack.length > 0 && files.length < MAX_SCAN_FILES) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (files.length >= MAX_SCAN_FILES) break;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIPPED_DIRS.includes(entry.name)) continue;
        stack.push(full);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!CODE_EXTENSIONS.has(ext)) continue;
        try {
          if (fs.statSync(full).size > MAX_SCAN_FILE_BYTES) continue;
        } catch {
          continue;
        }
        files.push(full);
      }
    }
  }
  const byName = /* @__PURE__ */ new Map();
  for (const file of files) {
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const rel = path.relative(root, file).split(path.sep).join("/");
    for (const usage of scanEnvUsages(text)) {
      const list = byName.get(usage.name);
      if (!list) byName.set(usage.name, [rel]);
      else if (!list.includes(rel)) list.push(rel);
    }
  }
  return {
    used: [...byName.entries()].map(([name, list]) => ({ name, files: list })),
    fileCount: files.length
  };
}
async function compareCommand() {
  const root = requireWorkspaceRoot();
  if (!root) return void 0;
  const envText = readFileText(root, ENV_FILE_NAME);
  const exampleText = readFileText(root, EXAMPLE_FILE_NAME);
  const report = compareEnvFiles(envText, exampleText);
  const summary = summarizeSync(report);
  logLine(`[compare] ${summary}`);
  if (report.missingInEnv.length > 0) logLine(`  missing in .env: ${report.missingInEnv.join(", ")}`);
  if (report.missingInExample.length > 0) logLine(`  not in .env.example: ${report.missingInExample.join(", ")}`);
  if (report.emptyInEnv.length > 0) logLine(`  empty in .env: ${report.emptyInEnv.map((i) => i.key).join(", ")}`);
  if (report.sensitiveValuesInExample.length > 0) {
    logLine(`  real-looking secrets in .env.example: ${report.sensitiveValuesInExample.map((i) => i.key).join(", ")}`);
  }
  if (!report.envPresent && !report.examplePresent) {
    void vscode.window.showWarningMessage(`${PRODUCT_NAME}: no .env or .env.example found in ${root}.`);
  } else if (report.inSync) {
    void vscode.window.showInformationMessage(`${PRODUCT_NAME}: ${summary}`);
  } else {
    void vscode.window.showWarningMessage(`${PRODUCT_NAME}: ${summary}`);
  }
  refreshAll();
  return report;
}
async function generateEnvExampleCommand() {
  const root = requireWorkspaceRoot();
  if (!root) return void 0;
  const envText = readFileText(root, ENV_FILE_NAME);
  if (envText === null) {
    void vscode.window.showWarningMessage(`${PRODUCT_NAME}: no .env file found in the workspace root.`);
    return void 0;
  }
  const settings = readSettings();
  const schemaText = readFileText(root, settings.schemaFile);
  const usedKeys = collectCodeUsage(root).used.map((item) => item.name);
  const result = generateEnvExample(envText, {
    usedKeys,
    schemaSecretKeys: secretKeysFromSchema(schemaText)
  });
  const examplePath = path.resolve(root, EXAMPLE_FILE_NAME);
  if (fs.existsSync(examplePath)) {
    const answer = await vscode.window.showWarningMessage(
      ".env.example already exists. Overwrite it with the sensitive values removed?",
      "Overwrite",
      "Cancel"
    );
    if (answer !== "Overwrite") return void 0;
  }
  await writeWorkspaceText(examplePath, result.text);
  refreshAll();
  await vscode.window.showTextDocument(vscode.Uri.file(examplePath));
  void vscode.window.showInformationMessage(
    `${PRODUCT_NAME}: generated .env.example \u2014 ${result.totalKeys} variable(s), ${result.strippedValues} sensitive value(s) stripped${result.addedCommentedKeys.length > 0 ? `, ${result.addedCommentedKeys.length} code-only variable(s) added as comments` : ""}.`
  );
  return result;
}
function scanCurrentFileCommand() {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    void vscode.window.showWarningMessage(`${PRODUCT_NAME}: open a file in the editor first.`);
    return void 0;
  }
  const doc = editor.document;
  const root = workspaceRoot();
  const envText = root ? readFileText(root, ENV_FILE_NAME) : null;
  const envKeys2 = envText === null ? /* @__PURE__ */ new Set() : new Set(parseEnv(envText).map.keys());
  const ignored = new Set(readSettings().ignoredVariables);
  const usages = scanEnvUsages(doc.getText());
  const names = distinctUsageNames(usages);
  const missing = names.filter((name) => !envKeys2.has(name) && !ignored.has(name));
  const base = path.basename(doc.uri.fsPath || "current file");
  logLine(
    `[scan] ${base}: ${usages.length} usage(s), ${names.length} variable(s), ${missing.length} missing from .env${missing.length > 0 ? ` (${missing.join(", ")})` : ""}`
  );
  if (names.length === 0) {
    void vscode.window.showInformationMessage(
      `${PRODUCT_NAME}: no process.env / import.meta.env / Deno.env usage found in ${base}.`
    );
  } else if (missing.length > 0) {
    void vscode.window.showWarningMessage(
      `${PRODUCT_NAME}: ${missing.length} variable(s) used in ${base} but missing from .env: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "\u2026" : ""}.`
    );
  } else {
    void vscode.window.showInformationMessage(
      `${PRODUCT_NAME}: ${names.length} env variable(s) used in ${base} \u2014 all defined in .env.`
    );
  }
  refreshAll();
  return { usages: usages.length, names, missing };
}
function buildWorkspaceMatrix(root, settings) {
  const names = matrixFileNames(root, settings);
  const files = names.map((name) => ({ name, text: readFileText(root, name) }));
  const schemaText = readFileText(root, settings.schemaFile);
  return buildMatrix(files, {
    schemaSecretKeys: secretKeysFromSchema(schemaText),
    generatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
}
function refreshMatrixPanel(root, settings) {
  if (!runtime?.matrixPanel) return;
  const matrix = buildWorkspaceMatrix(root, settings);
  runtime.matrixPanel.webview.html = buildMatrixHtml(matrix);
}
function showMatrixPanel(matrix) {
  if (!runtime) return;
  if (!runtime.matrixPanel) {
    const panel = vscode.window.createWebviewPanel(
      "envlensMatrix",
      "EnvLens: Environment Matrix",
      vscode.ViewColumn.One,
      { enableScripts: false, localResourceRoots: [] }
    );
    runtime.matrixPanel = panel;
    panel.onDidDispose?.(() => {
      if (runtime) runtime.matrixPanel = void 0;
    });
  }
  runtime.matrixPanel.webview.html = buildMatrixHtml(matrix);
}
async function openMatrixCommand() {
  if (!ensurePro("The multi-environment matrix view")) return void 0;
  const root = requireWorkspaceRoot();
  if (!root) return void 0;
  const settings = readSettings();
  const matrix = buildWorkspaceMatrix(root, settings);
  if (matrix.files.length === 0) {
    void vscode.window.showWarningMessage(`${PRODUCT_NAME}: no .env or .env.* environment files found in the workspace root.`);
    return matrix;
  }
  showMatrixPanel(matrix);
  logLine(
    `[matrix] ${matrix.summary.existingFiles} file(s), ${matrix.summary.variables} variable(s), ${matrix.summary.driftedRows} drifted`
  );
  return matrix;
}
async function validateSchemaCommand() {
  if (!ensurePro("Schema validation (.env.schema)")) return void 0;
  const root = requireWorkspaceRoot();
  if (!root) return void 0;
  const settings = readSettings();
  const schemaPath = path.resolve(root, settings.schemaFile);
  let schemaText = readFileText(root, settings.schemaFile);
  if (schemaText === null) {
    const choice = await vscode.window.showWarningMessage(
      `${PRODUCT_NAME}: no ${settings.schemaFile} found. Create a starter schema from .env?`,
      "Create Schema",
      "Cancel"
    );
    if (choice !== "Create Schema") return void 0;
    const envText2 = readFileText(root, ENV_FILE_NAME);
    if (envText2 === null) {
      void vscode.window.showWarningMessage(`${PRODUCT_NAME}: no .env file found to build a schema from.`);
      return void 0;
    }
    schemaText = generateSchemaFromEnv(envText2);
    await writeWorkspaceText(schemaPath, schemaText);
    refreshAll();
    await vscode.window.showTextDocument(vscode.Uri.file(schemaPath));
    void vscode.window.showInformationMessage(
      `${PRODUCT_NAME}: created ${settings.schemaFile}. Adjust the types and run "EnvLens: Validate .env.schema" again.`
    );
    return { created: true, schemaText };
  }
  const envText = readFileText(root, ENV_FILE_NAME);
  if (envText === null) {
    void vscode.window.showWarningMessage(`${PRODUCT_NAME}: no .env file found in the workspace root.`);
    return void 0;
  }
  const result = validateEnvAgainstSchema(envText, schemaText, {
    allowEmpty: false,
    reportUndeclared: settings.schemaReportUndeclared,
    sourceLabel: ".env"
  });
  logLine(
    `[schema] ${settings.schemaFile}: ${result.rules.length} rule(s) \u2014 ${result.counts.errors} error(s), ${result.counts.warnings} warning(s)`
  );
  for (const issue of result.issues) {
    logLine(
      `  [${issue.severity}] ${issue.key}: ${issue.message}${issue.line !== void 0 ? ` (line ${issue.line + 1})` : ""}`
    );
  }
  for (const err of result.parseErrors) {
    logLine(`  [schema syntax] line ${err.line + 1}: ${err.message}`);
  }
  if (result.counts.errors === 0 && result.counts.warnings === 0 && result.parseErrors.length === 0) {
    void vscode.window.showInformationMessage(
      `${PRODUCT_NAME}: .env matches ${settings.schemaFile} (${result.rules.length} rule(s)).`
    );
  } else {
    void vscode.window.showWarningMessage(
      `${PRODUCT_NAME}: .env schema check \u2014 ${result.counts.errors} error(s), ${result.counts.warnings} warning(s). See the Problems panel and Output.`
    );
  }
  refreshAll();
  return result;
}
async function exportReportCommand() {
  if (!ensurePro("The safe masking report")) return void 0;
  const root = requireWorkspaceRoot();
  if (!root) return void 0;
  const settings = readSettings();
  const names = matrixFileNames(root, settings);
  const files = names.map((name) => ({
    name,
    text: readFileText(root, name)
  }));
  if (files.every((file) => file.name !== EXAMPLE_FILE_NAME)) {
    const exampleText = readFileText(root, EXAMPLE_FILE_NAME);
    if (exampleText !== null) files.push({ name: EXAMPLE_FILE_NAME, text: exampleText });
  }
  const schemaText = readFileText(root, settings.schemaFile);
  const used = collectCodeUsage(root).used;
  const data = buildEnvReport({
    rootName: path.basename(root),
    files,
    schemaText,
    usedKeys: used
  });
  const pick = await vscode.window.showQuickPick(
    [
      { label: "Markdown (.md)", id: "md" },
      { label: "JSON (.json)", id: "json" }
    ],
    { placeHolder: "Report format" }
  );
  if (!pick) return void 0;
  const format = pick.id === "json" ? "json" : "md";
  const stamp = timestampForFile(/* @__PURE__ */ new Date());
  const fileName = `${REPORT_FILE_PREFIX}-${stamp}.${format}`;
  const outPath = path.resolve(root, fileName);
  const content = format === "json" ? reportToJson(data) : reportToMarkdown(data);
  await writeWorkspaceText(outPath, content);
  await vscode.window.showTextDocument(vscode.Uri.file(outPath));
  void vscode.window.showInformationMessage(
    `${PRODUCT_NAME}: exported masked report to ${fileName} (${data.summary.variables} variables, ${data.summary.driftedRows} drifted).`
  );
  return { path: outPath, format, data };
}
async function generateCiWorkflowCommand() {
  if (!ensurePro("The GitHub Actions workflow generator")) return void 0;
  const root = requireWorkspaceRoot();
  if (!root) return void 0;
  const settings = readSettings();
  const envFile = readFileText(root, EXAMPLE_FILE_NAME) !== null ? EXAMPLE_FILE_NAME : ENV_FILE_NAME;
  const workflow = buildGithubActionsWorkflow({ schemaFile: settings.schemaFile, envFile });
  const outPath = path.resolve(root, CI_WORKFLOW_RELATIVE_PATH);
  if (fs.existsSync(outPath)) {
    const answer = await vscode.window.showWarningMessage(
      `${CI_WORKFLOW_RELATIVE_PATH} already exists. Overwrite it?`,
      "Overwrite",
      "Cancel"
    );
    if (answer !== "Overwrite") return void 0;
  }
  await writeWorkspaceText(outPath, workflow);
  await vscode.window.showTextDocument(vscode.Uri.file(outPath));
  void vscode.window.showInformationMessage(
    `${PRODUCT_NAME}: wrote ${CI_WORKFLOW_RELATIVE_PATH}. Commit it to validate env files on every push and pull request.`
  );
  return { path: outPath, workflow };
}
async function showStatusCommand() {
  if (!runtime) throw new Error("EnvLens is not activated");
  const now = Date.now();
  const stateText = describeLicenseState(runtime.licenseState, now);
  const summary = runtime.lastSummary;
  const pro = isProNow();
  const message = `${PRODUCT_NAME} ${PRODUCT_VERSION} \u2014 ${stateText} \xB7 .env drift: ${summary.missingInEnv} missing, ${summary.missingInExample} undocumented, ${summary.codeMissing} code variable(s) missing${summary.schemaErrors > 0 ? `, ${summary.schemaErrors} schema error(s)` : ""}`;
  logLine(message);
  void vscode.window.showInformationMessage(message);
  return { pro, license: runtime.licenseState, summary, root: workspaceRoot() };
}
function onDocumentEvent(doc) {
  if (!doc || !doc.uri || doc.uri.scheme !== "file") return;
  if (isEnvRelatedPath(doc.uri.fsPath) || isCodeDocument(doc)) {
    scheduleRefresh();
  }
}
function activate(context) {
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 90);
  const diagnostics = vscode.languages.createDiagnosticCollection("envlens");
  const output = vscode.window.createOutputChannel(PRODUCT_NAME);
  runtime = {
    context,
    statusBar,
    diagnostics,
    output,
    licenseState: createEmptyLicenseState(),
    matrixPanel: void 0,
    refreshTimer: void 0,
    managedUris: /* @__PURE__ */ new Set(),
    lastSummary: { missingInEnv: 0, missingInExample: 0, codeMissing: 0, schemaErrors: 0 }
  };
  const stored = context.globalState.get(STATE_LICENSE);
  if (stored && typeof stored === "object" && typeof stored.status === "string") {
    runtime.licenseState = stored;
  }
  const register = (id, handler) => {
    context.subscriptions.push(vscode.commands.registerCommand(id, handler));
  };
  register("envlens.compare", () => compareCommand());
  register("envlens.refreshDiagnostics", () => {
    refreshAll();
    return runtime?.lastSummary;
  });
  register("envlens.generateEnvExample", () => generateEnvExampleCommand());
  register("envlens.scanCurrentFile", () => scanCurrentFileCommand());
  register("envlens.openMatrix", () => openMatrixCommand());
  register("envlens.validateSchema", () => validateSchemaCommand());
  register("envlens.exportReport", () => exportReportCommand());
  register("envlens.generateCiWorkflow", () => generateCiWorkflowCommand());
  register("envlens.showStatus", () => showStatusCommand());
  register("envlens.activateLicense", () => activateLicenseCommand());
  register("envlens.verifyLicense", () => verifyLicenseCommand());
  register("envlens.removeLicense", () => removeLicenseCommand());
  register("envlens.openUpgrade", () => openUpgradeCommand());
  context.subscriptions.push(diagnostics, output, statusBar);
  context.subscriptions.push(vscode.workspace.onDidOpenTextDocument((doc) => onDocumentEvent(doc)));
  context.subscriptions.push(vscode.workspace.onDidChangeTextDocument((event) => onDocumentEvent(event?.document)));
  context.subscriptions.push(vscode.workspace.onDidSaveTextDocument((doc) => onDocumentEvent(doc)));
  context.subscriptions.push(vscode.workspace.onDidCloseTextDocument((doc) => onDocumentEvent(doc)));
  const workspaceAny = vscode.workspace;
  const configListener = workspaceAny.onDidChangeConfiguration?.((event) => {
    if (event?.affectsConfiguration?.("envlens")) scheduleRefresh(0);
  });
  if (configListener) context.subscriptions.push(configListener);
  logLine(`${PRODUCT_NAME} ${PRODUCT_VERSION} activated \u2014 ${describeLicenseState(runtime.licenseState, Date.now())}`);
  refreshAll();
  void maybeReverifyInBackground(Date.now());
  const timer = setInterval(() => {
    void maybeReverifyInBackground(Date.now());
  }, 60 * 60 * 1e3);
  timer.unref?.();
  context.subscriptions.push({ dispose: () => clearInterval(timer) });
  return {
    refresh: () => refreshAll(),
    getLicenseState: () => runtime ? runtime.licenseState : createEmptyLicenseState(),
    isPro: () => isProNow()
  };
}
function deactivate() {
  if (runtime?.refreshTimer) clearTimeout(runtime.refreshTimer);
  if (runtime?.matrixPanel) {
    try {
      runtime.matrixPanel.dispose?.();
    } catch {
    }
  }
  runtime = null;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  activate,
  deactivate,
  httpsFetcher
});
