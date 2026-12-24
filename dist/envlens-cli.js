#!/usr/bin/env node
/*
EnvLens CI CLI — validates .env files against .env.schema and scans code for missing variables.
Built from src/cli.ts with esbuild. No telemetry. License: MIT
*/
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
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

// src/cli.ts
var fs = __toESM(require("node:fs"));
var path = __toESM(require("node:path"));

// src/config.ts
var PRODUCT_NAME = "EnvLens";
var PRODUCT_VERSION = "1.0.0";
var GUMROAD_PRODUCT_PERMALINK = "envlens-pro";
var GUMROAD_PRODUCT_URL = `https://gaiceson.gumroad.com/l/${GUMROAD_PRODUCT_PERMALINK}`;
var OFFLINE_GRACE_MS = 7 * 24 * 60 * 60 * 1e3;
var REVERIFY_INTERVAL_MS = 24 * 60 * 60 * 1e3;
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

// src/core/masking.ts
var SENSITIVE_NAME_RE = /(SECRET|TOKEN|PASSWORD|PASSWD|PASSPHRASE|CREDENTIAL|PRIVATE|SIGNATURE|CERTIFICATE|ENCRYPT|AUTHORIZATION|SESSION_|_SALT|_SALT$|COOKIE|WEBHOOK|DSN|CONNECTION_?STRING)/i;
var SENSITIVE_KEY_RE = /(API_?KEY|ACCESS_?KEY|MASTER_?KEY|SIGNING_?KEY|PUBLIC_?KEY|_KEY$|^KEY$)/i;
var SENSITIVE_URL_NAME_RE = /^(DATABASE|DB|MONGO|MONGODB|REDIS|REDISS|AMQP|RABBITMQ|POSTGRES|POSTGRESQL|MYSQL|MSSQL|ORACLE|CLICKHOUSE)_(URL|URI)$/i;
var URL_WITH_USERINFO_RE = /^[a-z][a-z0-9+.-]*:\/\/[^/@\s]+@/i;
var PRIVATE_KEY_BLOCK_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
function isSensitiveKey(name) {
  const n = (name ?? "").trim().toUpperCase();
  if (!n) return false;
  if (SENSITIVE_NAME_RE.test(n)) return true;
  if (SENSITIVE_KEY_RE.test(n)) return true;
  if (SENSITIVE_URL_NAME_RE.test(n)) return true;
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

// src/cli.ts
var HELP = `${PRODUCT_NAME} CLI ${PRODUCT_VERSION} \u2014 CI validation for .env files

USAGE
  envlens-cli.js check --schema <file> --env <file> [--env <file> ...] [options]

OPTIONS
  --schema <file>     Schema file (.env.schema)
  --env <file>        Env or template file to validate (repeatable; e.g. .env.example .env)
  --scan-code <dir>   Scan source code under <dir> for env usages missing from the templates
  --strict            Report variables not declared in .env.schema as warnings
  --strict-warnings   Exit non-zero when there are warnings (default: only errors fail)
  --json              Print machine-readable JSON
  --quiet             Only print the final result line
  -h, --help          Show this help
  -v, --version       Show version

EXIT CODES
  0 pass \xB7 1 check failed \xB7 2 usage or missing-file error
`;
function isTemplateFile(name) {
  const lower = path.basename(name).toLowerCase();
  return TEMPLATE_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}
function walkCodeFiles(rootDir) {
  const results = [];
  const stack = [rootDir];
  while (stack.length > 0 && results.length < MAX_SCAN_FILES) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (results.length >= MAX_SCAN_FILES) break;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIPPED_DIRS.includes(entry.name) || entry.name.startsWith(".")) continue;
        stack.push(full);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!CODE_EXTENSIONS.has(ext)) continue;
        try {
          const stat = fs.statSync(full);
          if (stat.size > MAX_SCAN_FILE_BYTES) continue;
        } catch {
          continue;
        }
        results.push(full);
      }
    }
  }
  return results;
}
function scanCode(rootDir) {
  const files = walkCodeFiles(rootDir);
  const byName = /* @__PURE__ */ new Map();
  for (const file of files) {
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const rel = path.relative(rootDir, file).split(path.sep).join("/");
    for (const usage of scanEnvUsages(text)) {
      const list = byName.get(usage.name);
      if (!list) byName.set(usage.name, [rel]);
      else if (!list.includes(rel)) list.push(rel);
    }
  }
  return { used: [...byName.keys()], byName, files: files.length };
}
function parseArgs(argv) {
  const args = [...argv];
  const command = args[0] && !args[0].startsWith("-") ? args.shift() : "check";
  const out = {
    command,
    schema: void 0,
    envFiles: [],
    scanCode: void 0,
    strict: false,
    strictWarnings: false,
    json: false,
    quiet: false,
    help: false,
    version: false
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    switch (arg) {
      case "--schema":
        out.schema = args[++i];
        break;
      case "--env":
        if (args[i + 1]) out.envFiles.push(args[++i]);
        break;
      case "--scan-code":
        out.scanCode = args[++i] ?? ".";
        break;
      case "--strict":
        out.strict = true;
        break;
      case "--strict-warnings":
        out.strictWarnings = true;
        break;
      case "--json":
        out.json = true;
        break;
      case "--quiet":
        out.quiet = true;
        break;
      case "-h":
      case "--help":
        out.help = true;
        break;
      case "-v":
      case "--version":
        out.version = true;
        break;
      default:
        break;
    }
  }
  return out;
}
function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (opts.version) {
    process.stdout.write(`${PRODUCT_VERSION}
`);
    return 0;
  }
  if (opts.command !== "check") {
    process.stderr.write(`Unknown command "${opts.command}". Run with --help.
`);
    return 2;
  }
  if (!opts.schema) {
    process.stderr.write("Missing --schema <file>. Run with --help.\n");
    return 2;
  }
  if (opts.envFiles.length === 0) {
    process.stderr.write("Missing --env <file> (for example --env .env.example). Run with --help.\n");
    return 2;
  }
  let schemaText;
  try {
    schemaText = fs.readFileSync(opts.schema, "utf8");
  } catch {
    process.stderr.write(`Cannot read schema file: ${opts.schema}
`);
    return 2;
  }
  const fileResults = [];
  const declaredKeys = /* @__PURE__ */ new Set();
  let ruleCount = 0;
  let parseErrors = [];
  let templateCount = 0;
  for (const envFile of opts.envFiles) {
    let text;
    try {
      text = fs.readFileSync(envFile, "utf8");
    } catch {
      process.stderr.write(`Cannot read env file: ${envFile}
`);
      return 2;
    }
    for (const key of parseEnv(text).map.keys()) declaredKeys.add(key);
    const template = isTemplateFile(envFile);
    if (template) templateCount++;
    const result = validateEnvAgainstSchema(text, schemaText, {
      allowEmpty: template,
      reportUndeclared: opts.strict,
      sourceLabel: envFile
    });
    ruleCount = result.rules.length;
    parseErrors = result.parseErrors;
    fileResults.push({ name: envFile, issues: result.issues });
  }
  const allIssues = [];
  for (const fileResult of fileResults) {
    for (const issue of fileResult.issues) allIssues.push({ file: fileResult.name, issue });
  }
  for (const pe of parseErrors) {
    allIssues.push({
      file: opts.schema,
      issue: {
        key: "(schema)",
        severity: "error",
        code: "invalid-type",
        message: `Schema line ${pe.line + 1}: ${pe.message}`,
        line: pe.line
      }
    });
  }
  let codeInfo = { scanned: false, directory: "", used: [], missing: [] };
  if (opts.scanCode) {
    const scan = scanCode(opts.scanCode);
    const missing = scan.used.filter((name) => !declaredKeys.has(name)).map((name) => ({ name, files: scan.byName.get(name) ?? [] }));
    for (const item of missing) {
      allIssues.push({
        file: item.files[0] ?? opts.scanCode,
        issue: {
          key: item.name,
          severity: "warning",
          code: "missing-required",
          message: `"${item.name}" is used in code but not defined in ${opts.envFiles.join(", ")}.`,
          line: void 0
        }
      });
    }
    codeInfo = { scanned: true, directory: opts.scanCode, used: scan.used, missing };
  }
  const errors = allIssues.filter((entry) => entry.issue.severity === "error").length;
  const warnings = allIssues.filter((entry) => entry.issue.severity === "warning").length;
  const ok = errors === 0 && (!opts.strictWarnings || warnings === 0);
  const jsonOutput = {
    tool: PRODUCT_NAME,
    version: PRODUCT_VERSION,
    ok,
    schema: { file: opts.schema, rules: ruleCount, parseErrors },
    files: fileResults,
    code: codeInfo,
    counts: { errors, warnings }
  };
  if (opts.json) {
    process.stdout.write(JSON.stringify(jsonOutput, null, 2) + "\n");
    return ok ? 0 : 1;
  }
  if (!opts.quiet) {
    process.stdout.write(`${PRODUCT_NAME} CLI ${PRODUCT_VERSION} \u2014 check
`);
    process.stdout.write(`Schema: ${opts.schema} (${ruleCount} rule(s))
`);
    process.stdout.write(`Env files: ${opts.envFiles.join(", ")}${templateCount > 0 ? " (template mode: empty values allowed)" : ""}
`);
    if (codeInfo.scanned) {
      process.stdout.write(`Code scan: ${codeInfo.directory} \u2014 ${codeInfo.used.length} variable(s) used, ${codeInfo.missing.length} not defined in env files
`);
    }
    for (const entry of allIssues) {
      const label = entry.issue.severity === "error" ? "ERROR" : "WARN";
      const lineInfo = entry.issue.line !== void 0 ? ` line ${entry.issue.line + 1}` : "";
      process.stdout.write(`[${label}] ${entry.file}${lineInfo}: ${entry.issue.message}
`);
    }
  }
  process.stdout.write(
    `Result: ${ok ? "PASS" : "FAIL"} \u2014 ${errors} error(s), ${warnings} warning(s)
`
  );
  return ok ? 0 : 1;
}
var exitCode = main();
if (exitCode !== 0) process.exit(exitCode);
