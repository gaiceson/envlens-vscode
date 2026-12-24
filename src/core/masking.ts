/**
 * Safe masking for sensitive environment values.
 * Used by .env.example generation, the matrix view and shared reports.
 */

const SENSITIVE_NAME_RE =
  /(SECRET|TOKEN|PASSWORD|PASSWD|PASSPHRASE|CREDENTIAL|PRIVATE|SIGNATURE|CERTIFICATE|ENCRYPT|AUTHORIZATION|SESSION_|_SALT|_SALT$|COOKIE|WEBHOOK|DSN|CONNECTION_?STRING)/i;
const SENSITIVE_KEY_RE = /(API_?KEY|ACCESS_?KEY|MASTER_?KEY|SIGNING_?KEY|PUBLIC_?KEY|_KEY$|^KEY$)/i;
const SENSITIVE_URL_NAME_RE =
  /^(DATABASE|DB|MONGO|MONGODB|REDIS|REDISS|AMQP|RABBITMQ|POSTGRES|POSTGRESQL|MYSQL|MSSQL|ORACLE|CLICKHOUSE)_(URL|URI)$/i;
const URL_WITH_USERINFO_RE = /^[a-z][a-z0-9+.-]*:\/\/[^/@\s]+@/i;
const PRIVATE_KEY_BLOCK_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const JWT_RE = /^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\./;
const TOKEN_LIKE_RE = /^[A-Za-z0-9+/=_-]{24,}$/;

export function isSensitiveKey(name: string): boolean {
  const n = (name ?? "").trim().toUpperCase();
  if (!n) return false;
  if (SENSITIVE_NAME_RE.test(n)) return true;
  if (SENSITIVE_KEY_RE.test(n)) return true;
  if (SENSITIVE_URL_NAME_RE.test(n)) return true;
  return false;
}

/** True when a value itself looks like a secret regardless of its key name. */
export function valueLooksSensitive(value: string): boolean {
  const v = (value ?? "").trim();
  if (!v) return false;
  if (PRIVATE_KEY_BLOCK_RE.test(v)) return true;
  if (URL_WITH_USERINFO_RE.test(v)) return true;
  if (JWT_RE.test(v)) return true;
  if (TOKEN_LIKE_RE.test(v) && /[0-9]/.test(v) && /[A-Za-z]/.test(v)) return true;
  if (/^[0-9a-fA-F]{32,}$/.test(v)) return true;
  return false;
}

/** True when a value is a harmless placeholder suitable for .env.example. */
export function looksLikePlaceholder(value: string): boolean {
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

/** Mask a URL's userinfo, keeping the scheme and host readable. */
export function maskUrlCredentials(value: string): string {
  return value.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/i, "$1•••@");
}

/**
 * Mask a single secret string.
 * Short values are fully masked; longer ones reveal only the first two and last two characters.
 */
export function maskSecretString(value: string): string {
  const v = value ?? "";
  if (!v) return "";
  if (URL_WITH_USERINFO_RE.test(v.trim())) {
    return maskUrlCredentials(v.trim());
  }
  if (PRIVATE_KEY_BLOCK_RE.test(v)) return "-----BEGIN PRIVATE KEY----- (masked)";
  if (v.length <= 6) return "••••••";
  return `${v.slice(0, 2)}…${v.slice(-2)} (${v.length} chars)`;
}

/** Mask a value using the key name, an optional schema "secret" flag, and value heuristics. */
export function maskValue(value: string, key: string, schemaSecret = false): string {
  if (value === "") return "";
  if (schemaSecret || isSensitiveKey(key) || valueLooksSensitive(value)) {
    return maskSecretString(value);
  }
  return value;
}

/** True when the value should be stripped from an .env.example file. */
export function shouldStripExampleValue(key: string, value: string, schemaSecret = false): boolean {
  if (value === "") return false;
  if (looksLikePlaceholder(value) && !valueLooksSensitive(value)) return false;
  if (schemaSecret || isSensitiveKey(key) || valueLooksSensitive(value)) return true;
  return false;
}
