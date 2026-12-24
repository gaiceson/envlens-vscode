/**
 * Compares .env against .env.example: missing keys, undocumented keys,
 * empty values, duplicates and real-looking secrets left in the example file.
 */

import { envKeys, parseEnv, type EnvDuplicate, type EnvEntry } from "./dotenv";
import { isSensitiveKey, looksLikePlaceholder, valueLooksSensitive } from "./masking";

export interface EmptyInEnvIssue {
  key: string;
  line: number;
  keyColumn: number;
  keyLength: number;
}

export interface SensitiveExampleIssue {
  key: string;
  line: number;
  keyColumn: number;
  keyLength: number;
}

export interface SyncReport {
  envPresent: boolean;
  examplePresent: boolean;
  envKeys: string[];
  exampleKeys: string[];
  /** Defined in .env.example but missing from .env. */
  missingInEnv: string[];
  /** Defined in .env but not documented in .env.example. */
  missingInExample: string[];
  /** Present in .env with an empty value while .env.example has a non-empty value. */
  emptyInEnv: EmptyInEnvIssue[];
  duplicatesInEnv: EnvDuplicate[];
  duplicatesInExample: EnvDuplicate[];
  /** Non-placeholder values that look like real secrets in .env.example. */
  sensitiveValuesInExample: SensitiveExampleIssue[];
  /** Variables in .env.example with an empty value while .env has a value (documentation hint). */
  emptyInExample: string[];
  inSync: boolean;
}

function findExampleEntries(entries: EnvEntry[]): SensitiveExampleIssue[] {
  const issues: SensitiveExampleIssue[] = [];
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

export function compareEnvFiles(envText: string | null, exampleText: string | null): SyncReport {
  const envPresent = envText !== null;
  const examplePresent = exampleText !== null;
  const envParsed = parseEnv(envText ?? "");
  const exampleParsed = parseEnv(exampleText ?? "");
  const envKeyList = envKeys(envParsed);
  const exampleKeyList = envKeys(exampleParsed);
  const envSet = new Set(envKeyList);
  const exampleSet = new Set(exampleKeyList);

  const missingInEnv = examplePresent
    ? exampleKeyList.filter((key) => !envSet.has(key))
    : [];
  const missingInExample = envPresent && examplePresent
    ? envKeyList.filter((key) => !exampleSet.has(key))
    : [];

  const emptyInEnv: EmptyInEnvIssue[] = [];
  const emptyInExample: string[] = [];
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

  const inSync =
    envPresent &&
    examplePresent &&
    missingInEnv.length === 0 &&
    missingInExample.length === 0 &&
    emptyInEnv.length === 0 &&
    envParsed.duplicates.length === 0 &&
    exampleParsed.duplicates.length === 0 &&
    sensitiveValuesInExample.length === 0;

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

/** One-line human summary of a sync report. */
export function summarizeSync(report: SyncReport): string {
  if (!report.envPresent && !report.examplePresent) {
    return "No .env or .env.example found in the workspace root.";
  }
  if (!report.envPresent) {
    return `.env not found — ${report.exampleKeys.length} variable(s) documented in .env.example.`;
  }
  if (!report.examplePresent) {
    return `.env.example not found — ${report.envKeys.length} variable(s) in .env are undocumented.`;
  }
  if (report.inSync) {
    return `.env and .env.example are in sync (${report.envKeys.length} variables).`;
  }
  const parts: string[] = [];
  if (report.missingInEnv.length > 0) parts.push(`${report.missingInEnv.length} missing in .env`);
  if (report.missingInExample.length > 0) parts.push(`${report.missingInExample.length} undocumented in .env.example`);
  if (report.emptyInEnv.length > 0) parts.push(`${report.emptyInEnv.length} empty in .env`);
  if (report.sensitiveValuesInExample.length > 0) {
    parts.push(`${report.sensitiveValuesInExample.length} real-looking secret(s) in .env.example`);
  }
  if (report.duplicatesInEnv.length > 0) parts.push(`${report.duplicatesInEnv.length} duplicate key(s) in .env`);
  return `.env vs .env.example drift: ${parts.join(", ")}.`;
}
