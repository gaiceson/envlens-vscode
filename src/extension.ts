import * as vscode from "vscode";
import * as fs from "node:fs";
import * as path from "node:path";
import * as https from "node:https";
import {
  CI_WORKFLOW_RELATIVE_PATH,
  CODE_EXTENSIONS,
  DEFAULT_ENVIRONMENT_FILES,
  DIAGNOSTIC_SOURCE,
  ENV_FILE_NAME,
  EXAMPLE_FILE_NAME,
  GUMROAD_PRODUCT_URL,
  LICENSE_REQUEST_TIMEOUT_MS,
  MAX_SCAN_FILE_BYTES,
  MAX_SCAN_FILES,
  PRODUCT_NAME,
  PRODUCT_VERSION,
  REFRESH_DEBOUNCE_MS,
  REPORT_FILE_PREFIX,
  SCHEMA_FILE_NAME,
  SECRET_LICENSE_KEY,
  SKIPPED_DIRS,
  STATE_LICENSE
} from "./config";
import { scanEnvUsages, distinctUsageNames, type EnvUsage } from "./core/codeScan";
import { buildGithubActionsWorkflow } from "./core/ciWorkflow";
import { lastLineIndex, parseEnv } from "./core/dotenv";
import { generateEnvExample, type ExampleGenResult } from "./core/exampleGen";
import {
  applyLicenseVerification,
  createEmptyLicenseState,
  describeLicenseState,
  isLicenseActive,
  normalizeLicenseKey,
  shouldReverify,
  verifyGumroadLicense,
  type LicenseFetcher,
  type LicenseHttpResponse,
  type LicenseRequest,
  type LicenseState
} from "./core/license";
import { buildMatrix, discoverEnvFileNames, type EnvMatrix } from "./core/matrix";
import { buildMatrixHtml } from "./core/matrixHtml";
import { buildEnvReport, reportToJson, reportToMarkdown, timestampForFile, type EnvReportData } from "./core/report";
import {
  generateSchemaFromEnv,
  parseSchema,
  secretKeysFromSchema,
  validateEnvAgainstSchema,
  type SchemaValidationResult
} from "./core/schema";
import { compareEnvFiles, summarizeSync, type SyncReport } from "./core/sync";

interface EnvLensSettings {
  enabled: boolean;
  environmentFiles: string[];
  ignoredVariables: string[];
  schemaFile: string;
  schemaReportUndeclared: boolean;
}

interface DiagnosticsSummary {
  missingInEnv: number;
  missingInExample: number;
  codeMissing: number;
  schemaErrors: number;
}

interface Runtime {
  context: vscode.ExtensionContext;
  statusBar: vscode.StatusBarItem;
  diagnostics: vscode.DiagnosticCollection;
  output: vscode.OutputChannel;
  licenseState: LicenseState;
  matrixPanel: vscode.WebviewPanel | undefined;
  refreshTimer: ReturnType<typeof setTimeout> | undefined;
  managedUris: Set<string>;
  lastSummary: DiagnosticsSummary;
}

let runtime: Runtime | null = null;

export interface EnvLensApi {
  refresh(): void;
  getLicenseState(): LicenseState;
  isPro(): boolean;
}

/* ------------------------------------------------------------------ */
/* Licensing transport                                                 */
/* ------------------------------------------------------------------ */

export const httpsFetcher: LicenseFetcher = (request: LicenseRequest) =>
  new Promise<LicenseHttpResponse>((resolve, reject) => {
    let settled = false;
    try {
      const url = new URL(request.url);
      const req = https.request(
        {
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port || 443,
          path: `${url.pathname}${url.search}`,
          method: request.method,
          headers: {
            ...request.headers,
            "Content-Length": Buffer.byteLength(request.body),
            Accept: "application/json",
            "User-Agent": `${PRODUCT_NAME}/${PRODUCT_VERSION} (VS Code extension)`
          }
        },
        (res) => {
          let body = "";
          res.setEncoding("utf8");
          res.on("data", (chunk: string) => {
            body += chunk;
          });
          res.on("end", () => {
            if (settled) return;
            settled = true;
            let json: unknown;
            try {
              json = JSON.parse(body);
            } catch {
              json = undefined;
            }
            resolve({ status: res.statusCode ?? 0, text: body, json });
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
      req.write(request.body);
      req.end();
    } catch (error) {
      if (!settled) {
        settled = true;
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    }
  });

/* ------------------------------------------------------------------ */
/* Settings helpers                                                    */
/* ------------------------------------------------------------------ */

function getConfig(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration("envlens");
}

function readSettings(): EnvLensSettings {
  const cfg = getConfig();
  const enabled = cfg.get<boolean>("enabled", true) !== false;
  const rawFiles = cfg.get<unknown>("environmentFiles", DEFAULT_ENVIRONMENT_FILES);
  const environmentFiles = Array.isArray(rawFiles)
    ? rawFiles.map((item) => String(item).trim()).filter(Boolean)
    : DEFAULT_ENVIRONMENT_FILES;
  const rawIgnored = cfg.get<unknown>("ignoredVariables", []);
  const ignoredVariables = Array.isArray(rawIgnored)
    ? rawIgnored.map((item) => String(item).trim()).filter(Boolean)
    : [];
  const rawSchemaFile = String(cfg.get<string>("schemaFile", SCHEMA_FILE_NAME) ?? SCHEMA_FILE_NAME).trim() || SCHEMA_FILE_NAME;
  const schemaReportUndeclared = cfg.get<boolean>("schemaReportUndeclared", false) === true;
  return {
    enabled,
    environmentFiles: environmentFiles.length > 0 ? environmentFiles : DEFAULT_ENVIRONMENT_FILES,
    ignoredVariables,
    schemaFile: rawSchemaFile,
    schemaReportUndeclared
  };
}

/* ------------------------------------------------------------------ */
/* Workspace file helpers                                              */
/* ------------------------------------------------------------------ */

function workspaceRoot(): string | undefined {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) return undefined;
  return folders[0].uri.fsPath;
}

function requireWorkspaceRoot(): string | undefined {
  const root = workspaceRoot();
  if (!root) {
    void vscode.window.showWarningMessage(`${PRODUCT_NAME}: open a workspace folder first.`);
    return undefined;
  }
  return root;
}

function readFileText(root: string, name: string): string | null {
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

async function writeWorkspaceText(absPath: string, text: string): Promise<void> {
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

function isEnvRelatedName(base: string): boolean {
  return /^\.env(\..+)?$/.test(base);
}

function isEnvRelatedPath(fsPath: string): boolean {
  return isEnvRelatedName(path.basename(fsPath));
}

function isCodeDocument(doc: vscode.TextDocument): boolean {
  if (!doc || !doc.uri || doc.uri.scheme !== "file") return false;
  if ((doc as unknown as { isClosed?: boolean }).isClosed === true) return false;
  const base = path.basename(doc.uri.fsPath);
  if (isEnvRelatedName(base)) return false;
  if (base.endsWith(".d.ts")) return false;
  const ext = path.extname(base).toLowerCase();
  return CODE_EXTENSIONS.has(ext);
}

function matrixFileNames(root: string, settings: EnvLensSettings): string[] {
  let names: string[] = [];
  try {
    names = fs.readdirSync(root);
  } catch {
    return [];
  }
  return discoverEnvFileNames(names, settings.environmentFiles);
}

/* ------------------------------------------------------------------ */
/* Status bar & logging                                                */
/* ------------------------------------------------------------------ */

function isProNow(): boolean {
  return runtime ? isLicenseActive(runtime.licenseState, Date.now()) : false;
}

function refreshStatusBar(): void {
  if (!runtime) return;
  const pro = isProNow();
  const summary = runtime.lastSummary;
  const issues = summary.missingInEnv + summary.codeMissing + summary.schemaErrors;
  runtime.statusBar.text = `$(layers) ${PRODUCT_NAME}${pro ? " Pro" : ""}${issues > 0 ? ` $(warning) ${issues}` : ""}`;
  runtime.statusBar.tooltip = `${PRODUCT_NAME} ${PRODUCT_VERSION} — ${describeLicenseState(
    runtime.licenseState,
    Date.now()
  )}\nClick for status.`;
  runtime.statusBar.command = "envlens.showStatus";
  runtime.statusBar.show();
}

function logLine(line: string): void {
  runtime?.output.appendLine(line);
}

/* ------------------------------------------------------------------ */
/* License commands                                                    */
/* ------------------------------------------------------------------ */

async function runVerification(key: string, now: number = Date.now()): Promise<LicenseState> {
  if (!runtime) throw new Error("EnvLens is not activated");
  const result = await verifyGumroadLicense(key, httpsFetcher, now);
  const next = applyLicenseVerification(runtime.licenseState, key, result, now);
  runtime.licenseState = next;
  await runtime.context.globalState.update(STATE_LICENSE, next);
  refreshStatusBar();
  return next;
}

async function maybeReverifyInBackground(now: number): Promise<void> {
  if (!runtime) return;
  const state = runtime.licenseState;
  if (!shouldReverify(state, now)) return;
  try {
    await runVerification(state.key, now);
    refreshAll();
  } catch {
    // Network errors are already covered by the 7-day offline grace cache.
  }
}

async function activateLicenseCommand(): Promise<void> {
  if (!runtime) return;
  const input = await vscode.window.showInputBox({
    title: "EnvLens Pro — Activate License",
    prompt: `Paste the Gumroad license key from your ${PRODUCT_NAME} Pro receipt (${GUMROAD_PRODUCT_URL}).`,
    placeHolder: "XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX",
    ignoreFocusOut: true,
    password: true,
    validateInput: (value) =>
      value && value.trim().length < 8 ? "That looks too short for a Gumroad license key." : undefined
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
      "Get Pro — $19",
      "Try Another Key"
    );
    if (choice === "Get Pro — $19") {
      await vscode.env.openExternal(vscode.Uri.parse(GUMROAD_PRODUCT_URL));
    } else if (choice === "Try Another Key") {
      await vscode.commands.executeCommand("envlens.activateLicense");
    }
  }
}

async function verifyLicenseCommand(): Promise<void> {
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
      next.offline
        ? "Gumroad is unreachable right now — Pro stays active during the 7-day offline grace period."
        : `License verified. ${describeLicenseState(next, now)}`
    );
  } else {
    refreshAll();
    void vscode.window.showWarningMessage(`${PRODUCT_NAME} Pro is not active: ${next.message}`);
  }
}

async function removeLicenseCommand(): Promise<void> {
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

async function promptUpgrade(reasonText?: string): Promise<void> {
  const choice = await vscode.window.showWarningMessage(
    reasonText ??
      `${PRODUCT_NAME} Pro ($19 one-time lifetime license) unlocks the multi-environment matrix view, .env.schema validation, masked reports and GitHub Actions workflow generation.`,
    "Get Pro — $19",
    "Enter License Key"
  );
  if (choice === "Get Pro — $19") {
    await vscode.env.openExternal(vscode.Uri.parse(GUMROAD_PRODUCT_URL));
  } else if (choice === "Enter License Key") {
    await vscode.commands.executeCommand("envlens.activateLicense");
  }
}

async function openUpgradeCommand(): Promise<void> {
  await vscode.env.openExternal(vscode.Uri.parse(GUMROAD_PRODUCT_URL));
}

function ensurePro(featureLabel: string): boolean {
  if (isProNow()) return true;
  void promptUpgrade(`${featureLabel} is a ${PRODUCT_NAME} Pro feature ($19 one-time lifetime license).`);
  return false;
}

/* ------------------------------------------------------------------ */
/* Diagnostics                                                         */
/* ------------------------------------------------------------------ */

function pointRange(line: number, column: number, length: number): vscode.Range {
  const start = new vscode.Position(Math.max(0, line), Math.max(0, column));
  const end = new vscode.Position(Math.max(0, line), Math.max(0, column) + Math.max(1, length));
  return new vscode.Range(start, end);
}

function makeDiagnostic(
  range: vscode.Range,
  message: string,
  severity: vscode.DiagnosticSeverity,
  code: string
): vscode.Diagnostic {
  const diag = new vscode.Diagnostic(range, message, severity);
  diag.source = DIAGNOSTIC_SOURCE;
  diag.code = code;
  return diag;
}

function setManaged(uriString: string, diagnostics: vscode.Diagnostic[]): void {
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

function clearManaged(): void {
  if (!runtime) return;
  for (const uriString of runtime.managedUris) {
    runtime.diagnostics.delete(vscode.Uri.parse(uriString));
  }
  runtime.managedUris.clear();
}

function refreshOpenCodeDocuments(root: string): number {
  const envText = readFileText(root, ENV_FILE_NAME);
  const envKeys = envText === null ? new Set<string>() : new Set(parseEnv(envText).map.keys());
  const ignored = new Set(readSettings().ignoredVariables);
  const docs = (vscode.workspace.textDocuments ?? []).filter((doc) => isCodeDocument(doc));
  let missingTotal = 0;
  for (const doc of docs) {
    if ((doc as unknown as { isClosed?: boolean }).isClosed === true) continue;
    const usages = scanEnvUsages(doc.getText());
    const first = new Map<string, EnvUsage>();
    for (const usage of usages) {
      if (envKeys.has(usage.name) || ignored.has(usage.name)) continue;
      if (!first.has(usage.name)) first.set(usage.name, usage);
    }
    missingTotal += first.size;
    const diags: vscode.Diagnostic[] = [];
    for (const [name, usage] of first) {
      const message =
        envText === null
          ? `${PRODUCT_NAME}: no .env file found — "${name}" is used here.`
          : `${PRODUCT_NAME}: "${name}" is used here but missing from .env.`;
      diags.push(makeDiagnostic(pointRange(usage.line, usage.column, usage.end - usage.start), message, vscode.DiagnosticSeverity.Warning, "missing-env-var"));
    }
    setManaged(doc.uri.toString(), diags);
  }
  return missingTotal;
}

function refreshAll(): void {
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

  /* .env diagnostics */
  if (envText !== null) {
    const envParsed = parseEnv(envText);
    const envUri = vscode.Uri.file(path.resolve(root, ENV_FILE_NAME)).toString();
    const diags: vscode.Diagnostic[] = [];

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
          `${PRODUCT_NAME}: "${dup.key}" is defined more than once in .env (lines ${dup.lines
            .map((l) => l + 1)
            .join(", ")}); the last value wins.`,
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
          const range =
            issue.line !== undefined
              ? pointRange(issue.line, issue.keyColumn ?? 0, issue.keyLength ?? issue.key.length)
              : pointRange(0, 0, 1);
          const severity =
            issue.severity === "error" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning;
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
            const range =
              issue.line !== undefined
                ? pointRange(issue.line, issue.keyColumn ?? 0, issue.keyLength ?? issue.key.length)
                : pointRange(0, 0, 1);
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
            `${PRODUCT_NAME}: .env.schema found — validate .env against the schema with EnvLens Pro ($19 lifetime).`,
            vscode.DiagnosticSeverity.Hint,
            "pro-schema"
          )
        );
      }
    }
    setManaged(envUri, diags);
  }

  /* .env.example diagnostics */
  if (exampleText !== null) {
    const exParsed = parseEnv(exampleText);
    const exUri = vscode.Uri.file(path.resolve(root, EXAMPLE_FILE_NAME)).toString();
    const endLine = lastLineIndex(exampleText);
    const diags: vscode.Diagnostic[] = [];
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
          `${PRODUCT_NAME}: "${dup.key}" is defined more than once in .env.example (lines ${dup.lines
            .map((l) => l + 1)
            .join(", ")}).`,
          vscode.DiagnosticSeverity.Warning,
          "duplicate-key"
        )
      );
    }
    setManaged(exUri, diags);
  }

  /* .env.schema syntax errors */
  if (schemaText !== null) {
    const parsed = parseSchema(schemaText);
    if (parsed.errors.length > 0) {
      const schemaUri = vscode.Uri.file(path.resolve(root, settings.schemaFile)).toString();
      const diags = parsed.errors.map((err) =>
        makeDiagnostic(pointRange(err.line, 0, 1), `${PRODUCT_NAME} schema: ${err.message}`, vscode.DiagnosticSeverity.Error, "schema-syntax")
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

function scheduleRefresh(delay: number = REFRESH_DEBOUNCE_MS): void {
  if (!runtime) return;
  if (runtime.refreshTimer) clearTimeout(runtime.refreshTimer);
  runtime.refreshTimer = setTimeout(() => {
    if (!runtime) return;
    runtime.refreshTimer = undefined;
    try {
      refreshAll();
    } catch (error) {
      logLine(`[error] ${error instanceof Error ? error.message : String(error)}`);
    }
  }, delay);
  (runtime.refreshTimer as unknown as { unref?: () => void }).unref?.();
}

/* ------------------------------------------------------------------ */
/* Workspace code usage scan                                           */
/* ------------------------------------------------------------------ */

function collectCodeUsage(root: string): { used: Array<{ name: string; files: string[] }>; fileCount: number } {
  const files: string[] = [];
  const stack: string[] = [root];
  while (stack.length > 0 && files.length < MAX_SCAN_FILES) {
    const dir = stack.pop() as string;
    let entries: fs.Dirent[];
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
  const byName = new Map<string, string[]>();
  for (const file of files) {
    let text: string;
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

/* ------------------------------------------------------------------ */
/* Free commands                                                       */
/* ------------------------------------------------------------------ */

async function compareCommand(): Promise<SyncReport | undefined> {
  const root = requireWorkspaceRoot();
  if (!root) return undefined;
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

async function generateEnvExampleCommand(): Promise<ExampleGenResult | undefined> {
  const root = requireWorkspaceRoot();
  if (!root) return undefined;
  const envText = readFileText(root, ENV_FILE_NAME);
  if (envText === null) {
    void vscode.window.showWarningMessage(`${PRODUCT_NAME}: no .env file found in the workspace root.`);
    return undefined;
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
    if (answer !== "Overwrite") return undefined;
  }
  await writeWorkspaceText(examplePath, result.text);
  refreshAll();
  await vscode.window.showTextDocument(vscode.Uri.file(examplePath));
  void vscode.window.showInformationMessage(
    `${PRODUCT_NAME}: generated .env.example — ${result.totalKeys} variable(s), ${result.strippedValues} sensitive value(s) stripped${
      result.addedCommentedKeys.length > 0
        ? `, ${result.addedCommentedKeys.length} code-only variable(s) added as comments`
        : ""
    }.`
  );
  return result;
}

function scanCurrentFileCommand(): { usages: number; names: string[]; missing: string[] } | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    void vscode.window.showWarningMessage(`${PRODUCT_NAME}: open a file in the editor first.`);
    return undefined;
  }
  const doc = editor.document;
  const root = workspaceRoot();
  const envText = root ? readFileText(root, ENV_FILE_NAME) : null;
  const envKeys = envText === null ? new Set<string>() : new Set(parseEnv(envText).map.keys());
  const ignored = new Set(readSettings().ignoredVariables);
  const usages = scanEnvUsages(doc.getText());
  const names = distinctUsageNames(usages);
  const missing = names.filter((name) => !envKeys.has(name) && !ignored.has(name));
  const base = path.basename(doc.uri.fsPath || "current file");
  logLine(
    `[scan] ${base}: ${usages.length} usage(s), ${names.length} variable(s), ${missing.length} missing from .env${
      missing.length > 0 ? ` (${missing.join(", ")})` : ""
    }`
  );
  if (names.length === 0) {
    void vscode.window.showInformationMessage(
      `${PRODUCT_NAME}: no process.env / import.meta.env / Deno.env usage found in ${base}.`
    );
  } else if (missing.length > 0) {
    void vscode.window.showWarningMessage(
      `${PRODUCT_NAME}: ${missing.length} variable(s) used in ${base} but missing from .env: ${missing.slice(0, 5).join(", ")}${
        missing.length > 5 ? "…" : ""
      }.`
    );
  } else {
    void vscode.window.showInformationMessage(
      `${PRODUCT_NAME}: ${names.length} env variable(s) used in ${base} — all defined in .env.`
    );
  }
  refreshAll();
  return { usages: usages.length, names, missing };
}

/* ------------------------------------------------------------------ */
/* Pro commands                                                        */
/* ------------------------------------------------------------------ */

function buildWorkspaceMatrix(root: string, settings: EnvLensSettings): EnvMatrix {
  const names = matrixFileNames(root, settings);
  const files = names.map((name) => ({ name, text: readFileText(root, name) }));
  const schemaText = readFileText(root, settings.schemaFile);
  return buildMatrix(files, {
    schemaSecretKeys: secretKeysFromSchema(schemaText),
    generatedAt: new Date().toISOString()
  });
}

function refreshMatrixPanel(root: string, settings: EnvLensSettings): void {
  if (!runtime?.matrixPanel) return;
  const matrix = buildWorkspaceMatrix(root, settings);
  runtime.matrixPanel.webview.html = buildMatrixHtml(matrix);
}

function showMatrixPanel(matrix: EnvMatrix): void {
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
      if (runtime) runtime.matrixPanel = undefined;
    });
  }
  runtime.matrixPanel.webview.html = buildMatrixHtml(matrix);
}

async function openMatrixCommand(): Promise<EnvMatrix | undefined> {
  if (!ensurePro("The multi-environment matrix view")) return undefined;
  const root = requireWorkspaceRoot();
  if (!root) return undefined;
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

async function validateSchemaCommand(): Promise<SchemaValidationResult | { created: true; schemaText: string } | undefined> {
  if (!ensurePro("Schema validation (.env.schema)")) return undefined;
  const root = requireWorkspaceRoot();
  if (!root) return undefined;
  const settings = readSettings();
  const schemaPath = path.resolve(root, settings.schemaFile);
  let schemaText = readFileText(root, settings.schemaFile);
  if (schemaText === null) {
    const choice = await vscode.window.showWarningMessage(
      `${PRODUCT_NAME}: no ${settings.schemaFile} found. Create a starter schema from .env?`,
      "Create Schema",
      "Cancel"
    );
    if (choice !== "Create Schema") return undefined;
    const envText = readFileText(root, ENV_FILE_NAME);
    if (envText === null) {
      void vscode.window.showWarningMessage(`${PRODUCT_NAME}: no .env file found to build a schema from.`);
      return undefined;
    }
    schemaText = generateSchemaFromEnv(envText);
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
    return undefined;
  }
  const result = validateEnvAgainstSchema(envText, schemaText, {
    allowEmpty: false,
    reportUndeclared: settings.schemaReportUndeclared,
    sourceLabel: ".env"
  });
  logLine(
    `[schema] ${settings.schemaFile}: ${result.rules.length} rule(s) — ${result.counts.errors} error(s), ${result.counts.warnings} warning(s)`
  );
  for (const issue of result.issues) {
    logLine(
      `  [${issue.severity}] ${issue.key}: ${issue.message}${issue.line !== undefined ? ` (line ${issue.line + 1})` : ""}`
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
      `${PRODUCT_NAME}: .env schema check — ${result.counts.errors} error(s), ${result.counts.warnings} warning(s). See the Problems panel and Output.`
    );
  }
  refreshAll();
  return result;
}

async function exportReportCommand(): Promise<{ path: string; format: string; data: EnvReportData } | undefined> {
  if (!ensurePro("The safe masking report")) return undefined;
  const root = requireWorkspaceRoot();
  if (!root) return undefined;
  const settings = readSettings();
  const names = matrixFileNames(root, settings);
  const files: Array<{ name: string; text: string | null }> = names.map((name) => ({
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
  if (!pick) return undefined;
  const format = (pick as { id?: string }).id === "json" ? "json" : "md";
  const stamp = timestampForFile(new Date());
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

async function generateCiWorkflowCommand(): Promise<{ path: string; workflow: string } | undefined> {
  if (!ensurePro("The GitHub Actions workflow generator")) return undefined;
  const root = requireWorkspaceRoot();
  if (!root) return undefined;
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
    if (answer !== "Overwrite") return undefined;
  }
  await writeWorkspaceText(outPath, workflow);
  await vscode.window.showTextDocument(vscode.Uri.file(outPath));
  void vscode.window.showInformationMessage(
    `${PRODUCT_NAME}: wrote ${CI_WORKFLOW_RELATIVE_PATH}. Commit it to validate env files on every push and pull request.`
  );
  return { path: outPath, workflow };
}

async function showStatusCommand(): Promise<{
  pro: boolean;
  license: LicenseState;
  summary: DiagnosticsSummary;
  root: string | undefined;
}> {
  if (!runtime) throw new Error("EnvLens is not activated");
  const now = Date.now();
  const stateText = describeLicenseState(runtime.licenseState, now);
  const summary = runtime.lastSummary;
  const pro = isProNow();
  const message = `${PRODUCT_NAME} ${PRODUCT_VERSION} — ${stateText} · .env drift: ${summary.missingInEnv} missing, ${summary.missingInExample} undocumented, ${summary.codeMissing} code variable(s) missing${summary.schemaErrors > 0 ? `, ${summary.schemaErrors} schema error(s)` : ""}`;
  logLine(message);
  void vscode.window.showInformationMessage(message);
  return { pro, license: runtime.licenseState, summary, root: workspaceRoot() };
}

/* ------------------------------------------------------------------ */
/* Activation                                                          */
/* ------------------------------------------------------------------ */

function onDocumentEvent(doc: vscode.TextDocument | undefined): void {
  if (!doc || !doc.uri || doc.uri.scheme !== "file") return;
  if (isEnvRelatedPath(doc.uri.fsPath) || isCodeDocument(doc)) {
    scheduleRefresh();
  }
}

export function activate(context: vscode.ExtensionContext): EnvLensApi {
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 90);
  const diagnostics = vscode.languages.createDiagnosticCollection("envlens");
  const output = vscode.window.createOutputChannel(PRODUCT_NAME);

  runtime = {
    context,
    statusBar,
    diagnostics,
    output,
    licenseState: createEmptyLicenseState(),
    matrixPanel: undefined,
    refreshTimer: undefined,
    managedUris: new Set(),
    lastSummary: { missingInEnv: 0, missingInExample: 0, codeMissing: 0, schemaErrors: 0 }
  };

  const stored = context.globalState.get<LicenseState>(STATE_LICENSE);
  if (stored && typeof stored === "object" && typeof (stored as LicenseState).status === "string") {
    runtime.licenseState = stored;
  }

  const register = (id: string, handler: (...args: unknown[]) => unknown): void => {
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

  const workspaceAny = vscode.workspace as unknown as {
    onDidChangeConfiguration?: (listener: (event: { affectsConfiguration(section: string): boolean }) => void) => { dispose(): void };
  };
  const configListener = workspaceAny.onDidChangeConfiguration?.((event) => {
    if (event?.affectsConfiguration?.("envlens")) scheduleRefresh(0);
  });
  if (configListener) context.subscriptions.push(configListener);

  logLine(`${PRODUCT_NAME} ${PRODUCT_VERSION} activated — ${describeLicenseState(runtime.licenseState, Date.now())}`);
  refreshAll();
  void maybeReverifyInBackground(Date.now());

  const timer = setInterval(() => {
    void maybeReverifyInBackground(Date.now());
  }, 60 * 60 * 1000);
  (timer as unknown as { unref?: () => void }).unref?.();
  context.subscriptions.push({ dispose: () => clearInterval(timer) });

  return {
    refresh: () => refreshAll(),
    getLicenseState: () => (runtime ? runtime.licenseState : createEmptyLicenseState()),
    isPro: () => isProNow()
  };
}

export function deactivate(): void {
  if (runtime?.refreshTimer) clearTimeout(runtime.refreshTimer);
  if (runtime?.matrixPanel) {
    try {
      runtime.matrixPanel.dispose?.();
    } catch {
      // ignore
    }
  }
  runtime = null;
}
