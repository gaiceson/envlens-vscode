/**
 * EnvLens CI CLI — validates .env files against .env.schema and
 * scans source code for environment variables missing from the templates.
 *
 * Usage:
 *   node envlens-cli.js check --schema .env.schema --env .env.example [--env .env] \
 *        [--scan-code .] [--strict] [--strict-warnings] [--json]
 *   node envlens-cli.js --version | --help
 *
 * Exit codes: 0 = pass, 1 = check failed, 2 = usage / missing file error.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import {
  CODE_EXTENSIONS,
  MAX_SCAN_FILE_BYTES,
  MAX_SCAN_FILES,
  PRODUCT_NAME,
  PRODUCT_VERSION,
  SKIPPED_DIRS,
  TEMPLATE_SUFFIXES
} from "./config";
import { scanEnvUsages } from "./core/codeScan";
import { parseEnv } from "./core/dotenv";
import { validateEnvAgainstSchema, type ValidationIssue } from "./core/schema";

interface CliFileResult {
  name: string;
  issues: ValidationIssue[];
}

interface CliJsonOutput {
  tool: string;
  version: string;
  ok: boolean;
  schema: { file: string; rules: number; parseErrors: Array<{ line: number; message: string }> } | null;
  files: CliFileResult[];
  code: { scanned: boolean; directory: string; used: string[]; missing: Array<{ name: string; files: string[] }> };
  counts: { errors: number; warnings: number };
}

const HELP = `${PRODUCT_NAME} CLI ${PRODUCT_VERSION} — CI validation for .env files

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
  0 pass · 1 check failed · 2 usage or missing-file error
`;

function isTemplateFile(name: string): boolean {
  const lower = path.basename(name).toLowerCase();
  return TEMPLATE_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

function walkCodeFiles(rootDir: string): string[] {
  const results: string[] = [];
  const stack: string[] = [rootDir];
  while (stack.length > 0 && results.length < MAX_SCAN_FILES) {
    const dir = stack.pop() as string;
    let entries: fs.Dirent[];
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

function scanCode(rootDir: string): { used: string[]; byName: Map<string, string[]>; files: number } {
  const files = walkCodeFiles(rootDir);
  const byName = new Map<string, string[]>();
  for (const file of files) {
    let text: string;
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

function parseArgs(argv: string[]): {
  command: string;
  schema?: string;
  envFiles: string[];
  scanCode?: string;
  strict: boolean;
  strictWarnings: boolean;
  json: boolean;
  quiet: boolean;
  help: boolean;
  version: boolean;
} {
  const args = [...argv];
  const command = args[0] && !args[0].startsWith("-") ? args.shift() as string : "check";
  const out = {
    command,
    schema: undefined as string | undefined,
    envFiles: [] as string[],
    scanCode: undefined as string | undefined,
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

function main(): number {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (opts.version) {
    process.stdout.write(`${PRODUCT_VERSION}\n`);
    return 0;
  }
  if (opts.command !== "check") {
    process.stderr.write(`Unknown command "${opts.command}". Run with --help.\n`);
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

  let schemaText: string;
  try {
    schemaText = fs.readFileSync(opts.schema, "utf8");
  } catch {
    process.stderr.write(`Cannot read schema file: ${opts.schema}\n`);
    return 2;
  }

  const fileResults: CliFileResult[] = [];
  const declaredKeys = new Set<string>();
  let ruleCount = 0;
  let parseErrors: Array<{ line: number; message: string }> = [];
  let templateCount = 0;

  for (const envFile of opts.envFiles) {
    let text: string;
    try {
      text = fs.readFileSync(envFile, "utf8");
    } catch {
      process.stderr.write(`Cannot read env file: ${envFile}\n`);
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

  // Schema parse errors always fail the check.
  const allIssues: Array<{ file: string; issue: ValidationIssue }> = [];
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

  let codeInfo: CliJsonOutput["code"] = { scanned: false, directory: "", used: [], missing: [] };
  if (opts.scanCode) {
    const scan = scanCode(opts.scanCode);
    const missing = scan.used
      .filter((name) => !declaredKeys.has(name))
      .map((name) => ({ name, files: scan.byName.get(name) ?? [] }));
    for (const item of missing) {
      allIssues.push({
        file: item.files[0] ?? opts.scanCode,
        issue: {
          key: item.name,
          severity: "warning",
          code: "missing-required",
          message: `"${item.name}" is used in code but not defined in ${opts.envFiles.join(", ")}.`,
          line: undefined
        }
      });
    }
    codeInfo = { scanned: true, directory: opts.scanCode, used: scan.used, missing };
  }

  const errors = allIssues.filter((entry) => entry.issue.severity === "error").length;
  const warnings = allIssues.filter((entry) => entry.issue.severity === "warning").length;
  const ok = errors === 0 && (!opts.strictWarnings || warnings === 0);

  const jsonOutput: CliJsonOutput = {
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
    process.stdout.write(`${PRODUCT_NAME} CLI ${PRODUCT_VERSION} — check\n`);
    process.stdout.write(`Schema: ${opts.schema} (${ruleCount} rule(s))\n`);
    process.stdout.write(`Env files: ${opts.envFiles.join(", ")}${templateCount > 0 ? " (template mode: empty values allowed)" : ""}\n`);
    if (codeInfo.scanned) {
      process.stdout.write(`Code scan: ${codeInfo.directory} — ${codeInfo.used.length} variable(s) used, ${codeInfo.missing.length} not defined in env files\n`);
    }
    for (const entry of allIssues) {
      const label = entry.issue.severity === "error" ? "ERROR" : "WARN";
      const lineInfo = entry.issue.line !== undefined ? ` line ${entry.issue.line + 1}` : "";
      process.stdout.write(`[${label}] ${entry.file}${lineInfo}: ${entry.issue.message}\n`);
    }
  }
  process.stdout.write(
    `Result: ${ok ? "PASS" : "FAIL"} — ${errors} error(s), ${warnings} warning(s)\n`
  );
  return ok ? 0 : 1;
}

const exitCode = main();
if (exitCode !== 0) process.exit(exitCode);
