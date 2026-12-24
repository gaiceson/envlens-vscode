/**
 * Team-shareable, safe masked environment report (Markdown + JSON).
 * Raw secret values never leave the workspace: sensitive values are masked
 * and non-sensitive values are truncated.
 */

import { PRODUCT_NAME, PRODUCT_VERSION } from "../config";
import { parseEnv } from "./dotenv";
import { buildMatrix, type EnvMatrix, type MatrixInputFile } from "./matrix";
import { secretKeysFromSchema, validateEnvAgainstSchema, type ValidationIssue } from "./schema";

export interface EnvReportInput {
  rootName: string;
  files: MatrixInputFile[];
  schemaText?: string | null;
  /** Variables used in code: name -> relative file paths. */
  usedKeys?: Array<{ name: string; files: string[] }>;
  generatedAt?: string;
}

export interface EnvReportData {
  product: { name: string; version: string };
  generatedAt: string;
  project: string;
  summary: {
    files: number;
    existingFiles: number;
    variables: number;
    driftedRows: number;
    schemaErrors: number;
    schemaWarnings: number;
    codeUsed: number;
    codeMissing: number;
  };
  files: Array<{ name: string; present: boolean; variables: number; empty: number }>;
  matrix: EnvMatrix;
  schema: {
    present: boolean;
    rules: number;
    issues: ValidationIssue[];
  };
  code: {
    scanned: boolean;
    used: number;
    missing: Array<{ name: string; files: string[] }>;
  };
}

export function buildEnvReport(input: EnvReportInput): EnvReportData {
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const schemaText = input.schemaText ?? null;
  const secretKeys = secretKeysFromSchema(schemaText);
  const matrix = buildMatrix(input.files, { schemaSecretKeys: secretKeys, generatedAt });

  const issues: ValidationIssue[] = [];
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

  const existingParsed = new Set<string>();
  for (const file of input.files) {
    if (file.text !== null && !file.name.toLowerCase().endsWith(".example")) existingParsed.add(file.name);
  }
  const allKnownKeys = new Set<string>();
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

function mdCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

export function reportToMarkdown(data: EnvReportData): string {
  const lines: string[] = [];
  lines.push(`# ${data.product.name} Environment Report — ${data.project}`);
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
    const label = row.sensitive ? `🔒 \`${row.key}\`` : `\`${row.key}\``;
    const cells = data.matrix.files.map((name) => {
      if (!data.matrix.existingFiles.includes(name)) return "—";
      const cell = row.cells[name];
      if (cell.state === "missing") return "— missing";
      if (cell.state === "empty") return "(empty)";
      return mdCell(cell.display);
    });
    lines.push(`| ${label}${row.drift ? " ⚠ drift" : ""} | ${cells.join(" | ")} |`);
  }
  lines.push("");
  lines.push("Legend: `—` file not found · `— missing` not defined in that file · `(empty)` defined with an empty value · 🔒 sensitive value masked.");
  lines.push("");
  lines.push("## Schema Validation");
  lines.push("");
  if (!data.schema.present) {
    lines.push("No `.env.schema` file found. Add one to enable type, required, URL, number, enum and pattern validation.");
  } else if (data.schema.issues.length === 0) {
    lines.push(`No issues — ${data.schema.rules} rule(s) validated.`);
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
    lines.push(data.code.scanned ? "None — every variable referenced in code is declared in at least one env file." : "Code scan was not run.");
  } else {
    for (const item of data.code.missing) {
      const files = item.files.length > 0 ? ` — ${item.files.join(", ")}` : "";
      lines.push(`- \`${item.name}\`${files}`);
    }
  }
  lines.push("");
  lines.push("---");
  lines.push("_No raw secret values are included in this report. Sensitive values are masked._");
  lines.push("");
  return lines.join("\n");
}

export function reportToJson(data: EnvReportData): string {
  return JSON.stringify(data, null, 2) + "\n";
}

export function timestampForFile(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}
