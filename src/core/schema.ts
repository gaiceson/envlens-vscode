/**
 * .env.schema parser and validator.
 *
 * FORMAT (one variable per line):
 *   NAME = type [required|optional] [secret] [pattern=REGEX] [min=N] [max=N]
 *
 * Types: string | number | boolean | url | email | json | port | enum(a,b,c)
 * Directives: `# @strict true` reports variables that are not declared in the schema.
 * Lines starting with `#` are comments.
 */

import { parseEnv, type EnvEntry } from "./dotenv";
import { isSensitiveKey, maskSecretString } from "./masking";

export type SchemaType = "string" | "number" | "boolean" | "url" | "email" | "json" | "port" | "enum";

export interface SchemaRule {
  name: string;
  type: SchemaType;
  required: boolean;
  secret: boolean;
  pattern?: string;
  min?: number;
  max?: number;
  enumValues?: string[];
  line: number;
}

export interface SchemaParseError {
  line: number;
  message: string;
}

export interface ParsedSchema {
  rules: SchemaRule[];
  ruleMap: Map<string, SchemaRule>;
  errors: SchemaParseError[];
  strict: boolean;
}

export type ValidationCode =
  | "missing-required"
  | "empty-required"
  | "invalid-type"
  | "pattern-mismatch"
  | "out-of-range"
  | "invalid-enum"
  | "invalid-json"
  | "undeclared";

export interface ValidationIssue {
  key: string;
  severity: "error" | "warning" | "info";
  code: ValidationCode;
  message: string;
  line?: number;
  keyColumn?: number;
  keyLength?: number;
}

export interface SchemaValidationOptions {
  /** When true (used for .env.example templates), empty values are accepted and not type-checked. */
  allowEmpty?: boolean;
  /** Report variables present in the env file that are not declared in the schema. */
  reportUndeclared?: boolean;
  /** Label for the env file, used in messages. Defaults to ".env". */
  sourceLabel?: string;
}

export interface SchemaValidationResult {
  issues: ValidationIssue[];
  parseErrors: SchemaParseError[];
  rules: SchemaRule[];
  counts: { errors: number; warnings: number; infos: number };
}

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const SIMPLE_TYPES = new Set<SchemaType>(["string", "number", "boolean", "url", "email", "json", "port"]);
const NUMERIC_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BOOLEAN_RE = /^(true|false|1|0|yes|no|on|off)$/i;
const STRICT_RE = /^#\s*@strict\s+(true|false)\b/i;

interface ParsedType {
  type: SchemaType;
  rest: string;
  enumValues?: string[];
  error?: string;
}

function parseType(text: string): ParsedType | null {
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
  const lower = word[1].toLowerCase() as SchemaType;
  if (!SIMPLE_TYPES.has(lower)) {
    return { type: "string", rest: trimmed.slice(word[0].length), error: `unknown type "${word[1]}" (use string, number, boolean, url, email, json, port or enum(...))` };
  }
  return { type: lower, rest: trimmed.slice(word[0].length) };
}

export function parseSchema(text: string): ParsedSchema {
  const lines = (text ?? "").replace(/^\uFEFF/, "").split(/\r?\n/);
  const rules: SchemaRule[] = [];
  const ruleMap = new Map<string, SchemaRule>();
  const errors: SchemaParseError[] = [];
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
    let name: string;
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

    // Extract pattern=/.../ first so a regex may contain spaces.
    let pattern: string | undefined;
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
    let min: number | undefined;
    let max: number | undefined;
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
    // Required unless explicitly optional? No: only "required" marks a rule as required.
    if (pattern !== undefined) {
      try {
        const flags = patternFlag.replace(/[^ims]/g, "");
        new RegExp(pattern, flags);
      } catch (error) {
        errors.push({ line: i, message: `Invalid pattern for "${name}": ${error instanceof Error ? error.message : String(error)}` });
        pattern = undefined;
      }
    }
    const rule: SchemaRule = {
      name,
      type: parsedType.type,
      required,
      secret,
      ...(pattern !== undefined ? { pattern } : {}),
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
      ...(parsedType.enumValues ? { enumValues: parsedType.enumValues } : {}),
      line: i
    };
    rules.push(rule);
    ruleMap.set(name, rule);
  }

  return { rules, ruleMap, errors, strict };
}

/** Keys marked `secret` in a schema (for masking in matrix / reports / example generation). */
export function secretKeysFromSchema(schemaText: string | null | undefined): Set<string> {
  const set = new Set<string>();
  if (!schemaText) return set;
  const parsed = parseSchema(schemaText);
  for (const rule of parsed.rules) {
    if (rule.secret) set.add(rule.name);
  }
  return set;
}

function describeValue(rule: SchemaRule, value: string): string {
  if (rule.secret || isSensitiveKey(rule.name)) return maskSecretString(value);
  const shown = value.length > 48 ? `${value.slice(0, 45)}...` : value;
  return `"${shown}"`;
}

function validateScalar(rule: SchemaRule, value: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const shown = describeValue(rule, value);
  const push = (code: ValidationCode, message: string) => {
    issues.push({ key: rule.name, severity: "error", code, message });
  };

  switch (rule.type) {
    case "number": {
      if (!NUMERIC_RE.test(value.trim())) {
        push("invalid-type", `"${rule.name}" must be a number (got ${shown}).`);
      } else {
        const num = Number(value);
        if (rule.min !== undefined && num < rule.min) {
          push("out-of-range", `"${rule.name}" must be >= ${rule.min} (got ${num}).`);
        }
        if (rule.max !== undefined && num > rule.max) {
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
          if (rule.min !== undefined && num < rule.min) push("out-of-range", `"${rule.name}" must be >= ${rule.min} (got ${num}).`);
          if (rule.max !== undefined && num > rule.max) push("out-of-range", `"${rule.name}" must be <= ${rule.max} (got ${num}).`);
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
      if (rule.min !== undefined && value.length < rule.min) {
        push("out-of-range", `"${rule.name}" must be at least ${rule.min} characters (got ${value.length}).`);
      }
      if (rule.max !== undefined && value.length > rule.max) {
        push("out-of-range", `"${rule.name}" must be at most ${rule.max} characters (got ${value.length}).`);
      }
      break;
    }
  }

  if (rule.pattern !== undefined) {
    try {
      const re = new RegExp(rule.pattern);
      if (!re.test(value)) {
        push("pattern-mismatch", `"${rule.name}" does not match the schema pattern /${rule.pattern}/ (got ${shown}).`);
      }
    } catch {
      // Invalid patterns are recorded as schema parse errors.
    }
  }
  return issues;
}

export function validateEnvAgainstSchema(
  envText: string,
  schemaText: string,
  options: SchemaValidationOptions = {}
): SchemaValidationResult {
  const allowEmpty = options.allowEmpty === true;
  const sourceLabel = options.sourceLabel ?? ".env";
  const parsedSchema = parseSchema(schemaText);
  const parsedEnv = parseEnv(envText);
  const issues: ValidationIssue[] = [];

  for (const rule of parsedSchema.rules) {
    const entry: EnvEntry | undefined = parsedEnv.map.get(rule.name);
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
      // In allowEmpty mode (templates) or for optional rules an empty value is accepted.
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

/** Builds a starter .env.schema from the keys in an .env file (types guessed from values). */
export function generateSchemaFromEnv(envText: string): string {
  const parsed = parseEnv(envText);
  const keys = [...parsed.map.keys()];
  const out: string[] = [
    "# EnvLens schema — generated from .env",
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
