/**
 * Multi-environment matrix: every variable across every env file,
 * with sensitive values masked and drift between environments flagged.
 */

import { DEFAULT_ENVIRONMENT_FILES, SCHEMA_FILE_NAME, TEMPLATE_SUFFIXES } from "../config";
import { parseEnv } from "./dotenv";
import { isSensitiveKey, maskValue } from "./masking";

export interface MatrixInputFile {
  name: string;
  /** File text, or null when the file does not exist. */
  text: string | null;
}

export interface MatrixCell {
  present: boolean;
  empty: boolean;
  /** Display value: masked for sensitive keys, original for non-sensitive keys. */
  display: string;
  state: "set" | "empty" | "missing";
}

export interface MatrixRow {
  key: string;
  sensitive: boolean;
  cells: Record<string, MatrixCell>;
  /** True when existing files disagree on set / empty / missing for this key. */
  drift: boolean;
}

export interface EnvMatrix {
  files: string[];
  existingFiles: string[];
  rows: MatrixRow[];
  driftedKeys: string[];
  summary: {
    files: number;
    existingFiles: number;
    variables: number;
    driftedRows: number;
    perFile: Record<string, { set: number; empty: number; missing: number }>;
  };
  generatedAt: string;
}

export function discoverEnvFileNames(
  rootFileNames: string[],
  configured: string[] = DEFAULT_ENVIRONMENT_FILES
): string[] {
  const candidates = rootFileNames.filter((name) => {
    if (name === SCHEMA_FILE_NAME) return false;
    if (!/^\.env(\..+)?$/.test(name)) return false;
    const lower = name.toLowerCase();
    if (TEMPLATE_SUFFIXES.some((suffix) => lower.endsWith(suffix))) return false;
    return true;
  });
  const set = new Set(candidates);
  const ordered: string[] = [];
  for (const name of configured) {
    if (set.has(name) && !ordered.includes(name)) ordered.push(name);
  }
  if (set.has(".env") && !ordered.includes(".env")) ordered.unshift(".env");
  for (const name of [...set].sort()) {
    if (!ordered.includes(name)) ordered.push(name);
  }
  return ordered;
}

export function buildMatrix(
  files: MatrixInputFile[],
  options: {
    schemaSecretKeys?: Set<string> | string[];
    generatedAt?: string;
  } = {}
): EnvMatrix {
  const secretSet = new Set<string>(
    options.schemaSecretKeys ? Array.from(options.schemaSecretKeys) : []
  );
  const fileNames = files.map((file) => file.name);
  const existingFiles = files.filter((file) => file.text !== null).map((file) => file.name);
  const parsed = new Map<string, ReturnType<typeof parseEnv> | null>();
  for (const file of files) {
    parsed.set(file.name, file.text === null ? null : parseEnv(file.text));
  }

  const keyOrder: string[] = [];
  const seen = new Set<string>();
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

  const perFile: Record<string, { set: number; empty: number; missing: number }> = {};
  for (const name of fileNames) perFile[name] = { set: 0, empty: 0, missing: 0 };

  const rows: MatrixRow[] = [];
  const driftedKeys: string[] = [];

  for (const key of keyOrder) {
    const sensitive = secretSet.has(key) || isSensitiveKey(key);
    const cells: Record<string, MatrixCell> = {};
    const states = new Set<string>();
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
    generatedAt: options.generatedAt ?? new Date().toISOString()
  };
}
