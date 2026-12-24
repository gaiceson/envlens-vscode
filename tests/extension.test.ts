import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { __mock, Uri, createMockContext, DiagnosticSeverity } from "./mocks/vscode";
import * as envlens from "../src/extension";
import { fakeDbUrl, fakeStripeKey } from "./fixtures";

const tempDirs: string[] = [];
const contexts: Array<{ dispose?: () => void }> = [];

function makeWorkspace(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "envlens-test-"));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

function activate(dir: string, options: { preLicense?: boolean; configure?: Record<string, unknown> } = {}) {
  __mock.reset();
  __mock.setWorkspace(dir);
  for (const [key, value] of Object.entries(options.configure ?? {})) {
    __mock.config.set(key, value);
  }
  const ctx = createMockContext(dir);
  if (options.preLicense) {
    (ctx as { __globalState: Map<string, unknown> }).__globalState.set("envlens.licenseState", {
      key: "ABCD-1234-EFGH-5678",
      status: "active",
      lastVerifiedAt: Date.now(),
      lastAttemptAt: Date.now(),
      email: "buyer@example.com",
      purchaseId: "purchase-1",
      productName: "EnvLens Pro",
      reason: "none",
      message: "Pro is active.",
      offline: false
    });
  }
  contexts.push(ctx);
  const api = envlens.activate(ctx);
  const collection = __mock.diagnosticCollections[__mock.diagnosticCollections.length - 1];
  return { ctx, api, collection };
}

function diagsFor(collection: { get(uri: Uri | string): Array<{ code?: unknown; message: string; severity: number }> | undefined }, dir: string, name: string) {
  return collection.get(Uri.file(path.join(dir, name))) ?? [];
}

afterEach(() => {
  envlens.deactivate();
  for (const dir of tempDirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe("EnvLens extension — free diagnostics", () => {
  it("reports .env / .env.example drift in the Problems panel", () => {
    const dir = makeWorkspace({
      ".env": "NODE_ENV=development\nPORT=3000\nEMPTY_ME=\nLOCAL_ONLY=1\n",
      ".env.example": "NODE_ENV=development\nPORT=3000\nEMPTY_ME=placeholder\nMISSING_KEY=something\n"
    });
    const { collection } = activate(dir);
    const envDiags = diagsFor(collection, dir, ".env");
    const codes = envDiags.map((d) => d.code);
    expect(codes).toContain("missing-in-env");
    expect(codes).toContain("empty-in-env");
    expect(codes).toContain("missing-in-example");
    expect(envDiags.find((d) => d.code === "missing-in-env")?.message).toContain("MISSING_KEY");
    expect(envDiags.find((d) => d.code === "empty-in-env")?.message).toContain("EMPTY_ME");
    expect(envDiags.find((d) => d.code === "empty-in-env")?.severity).toBe(DiagnosticSeverity.Warning);

    const exampleDiags = diagsFor(collection, dir, ".env.example");
    expect(exampleDiags.map((d) => d.code)).toContain("missing-in-example");
    expect(exampleDiags.find((d) => d.code === "missing-in-example")?.message).toContain("LOCAL_ONLY");
  });

  it("flags real-looking secrets left in .env.example", () => {
    const dir = makeWorkspace({
      ".env": "NODE_ENV=development\n",
      ".env.example": `NODE_ENV=development\nSTRIPE_SECRET_KEY=${fakeStripeKey()}\nAPI_KEY=your-api-key\n`
    });
    const { collection } = activate(dir);
    const exampleDiags = diagsFor(collection, dir, ".env.example");
    const secret = exampleDiags.find((d) => d.code === "secret-in-example");
    expect(secret).toBeTruthy();
    expect(secret?.message).toContain("STRIPE_SECRET_KEY");
    expect(secret?.message).not.toContain("TestAbCd");
  });

  it("adds an informational nudge when .env.example is missing", () => {
    const dir = makeWorkspace({ ".env": "PORT=3000\n" });
    const { collection } = activate(dir);
    const envDiags = diagsFor(collection, dir, ".env");
    expect(envDiags.some((d) => d.code === "no-example")).toBe(true);
  });

  it("reports duplicate keys", () => {
    const dir = makeWorkspace({ ".env": "PORT=3000\nPORT=4000\n", ".env.example": "PORT=3000\n" });
    const { collection } = activate(dir);
    const envDiags = diagsFor(collection, dir, ".env");
    const dup = envDiags.find((d) => d.code === "duplicate-key");
    expect(dup).toBeTruthy();
    expect(dup?.message).toContain("lines 1, 2");
  });

  it("warns on code usages missing from .env", () => {
    const dir = makeWorkspace({ ".env": "API_URL=https://api.example.com\n", ".env.example": "API_URL=https://api.example.com\n" });
    const { collection } = activate(dir);
    const doc = __mock.openDocument(
      path.join(dir, "src/app.ts"),
      "const a = process.env.API_URL;\nconst b = process.env.REDIS_URL;\nconst c = import.meta.env.VITE_MODE;\n",
      "typescript"
    );
    __mock.activeTextEditor = { document: doc };
    const result = __mock.commands.get("envlens.scanCurrentFile")!({});
    expect(result).toEqual({ usages: 3, names: ["API_URL", "REDIS_URL", "VITE_MODE"], missing: ["REDIS_URL", "VITE_MODE"] });
    const diags = collection.get(doc.uri) ?? [];
    expect(diags.map((d) => d.code)).toEqual(["missing-env-var", "missing-env-var"]);
    expect(diags[0].message).toContain("REDIS_URL");
    expect(diags[0].severity).toBe(DiagnosticSeverity.Warning);
    void __mock.messages;
  });

  it("warns when no .env file exists at all", () => {
    const dir = makeWorkspace({ "README.md": "# demo" });
    const { collection } = activate(dir);
    const doc = __mock.openDocument(path.join(dir, "index.js"), "const x = process.env.SOME_VAR;\n", "javascript");
    __mock.fireDidChange(doc);
    __mock.commands.get("envlens.refreshDiagnostics")!({});
    const diags = collection.get(doc.uri) ?? [];
    expect(diags).toHaveLength(1);
    expect(diags[0].message).toContain("no .env file found");
  });

  it("respects ignoredVariables and enabled=false", () => {
    const dir = makeWorkspace({ ".env": "API_URL=https://api.example.com\n", ".env.example": "API_URL=https://api.example.com\n" });
    const first = activate(dir, { configure: { "envlens.ignoredVariables": ["REDIS_URL"] } });
    const doc = __mock.openDocument(path.join(dir, "a.ts"), "const r = process.env.REDIS_URL;\n", "typescript");
    __mock.commands.get("envlens.refreshDiagnostics")!({});
    expect(first.collection.get(doc.uri) ?? []).toHaveLength(0);

    envlens.deactivate();
    const second = activate(dir, { configure: { "envlens.enabled": false } });
    expect(second.collection.entries.size).toBe(0);
  });

  it("shows a Pro hint diagnostic when .env.schema exists on the Free tier", () => {
    const dir = makeWorkspace({
      ".env": "PORT=3000\n",
      ".env.example": "PORT=3000\n",
      ".env.schema": "PORT = port required\n"
    });
    const { collection } = activate(dir);
    const envDiags = diagsFor(collection, dir, ".env");
    const hint = envDiags.find((d) => d.code === "pro-schema");
    expect(hint).toBeTruthy();
    expect(hint?.severity).toBe(DiagnosticSeverity.Hint);
  });
});

describe("EnvLens extension — free commands", () => {
  it("compares .env and .env.example", async () => {
    const syncDir = makeWorkspace({ ".env": "A=1\n", ".env.example": "A=1\n" });
    activate(syncDir);
    const syncReport = await __mock.commands.get("envlens.compare")!({});
    expect(syncReport.inSync).toBe(true);
    expect(__mock.messages[__mock.messages.length - 1].message).toContain("in sync");

    const driftDir = makeWorkspace({ ".env": "A=1\n", ".env.example": "A=1\nB=2\n" });
    __mock.reset();
    __mock.setWorkspace(driftDir);
    envlens.activate(createMockContext(driftDir));
    const driftReport = await __mock.commands.get("envlens.compare")!({});
    expect(driftReport.missingInEnv).toEqual(["B"]);
    expect(__mock.messages[__mock.messages.length - 1].level).toBe("warning");
    expect(__mock.messages[__mock.messages.length - 1].message).toContain("missing in .env");
  });

  it("generates a stripped .env.example from .env in one click", async () => {
    const stripe = fakeStripeKey();
    const dbUrl = fakeDbUrl();
    const dir = makeWorkspace({
      ".env": [
        "NODE_ENV=development",
        "PORT=3000",
        `STRIPE_SECRET_KEY=${stripe}`,
        `DATABASE_URL=${dbUrl}`,
        "APP_NAME=\"My App\"",
        ""
      ].join("\n"),
      "src/index.ts": "const r = process.env.REDIS_URL;\n"
    });
    activate(dir);
    const result = await __mock.commands.get("envlens.generateEnvExample")!({});
    expect(result.strippedValues).toBe(2);
    expect(result.addedCommentedKeys).toEqual(["REDIS_URL"]);
    const examplePath = path.join(dir, ".env.example");
    const text = fs.readFileSync(examplePath, "utf8");
    expect(text).toContain("NODE_ENV=development");
    expect(text).toContain("STRIPE_SECRET_KEY=");
    expect(text).not.toContain("TestAbCdEf");
    expect(text).not.toContain("Sup3rS3cretPw");
    expect(text).toContain("# REDIS_URL=");
    expect(__mock.shownDocuments.some((u) => u.includes(".env.example"))).toBe(true);
    expect(__mock.messages[__mock.messages.length - 1].message).toContain("generated .env.example");

    // Overwrite protection: Cancel keeps the file.
    fs.writeFileSync(path.join(dir, ".env"), "ONLY_SETTING=1\n", "utf8");
    __mock.responses.warning.push("Cancel");
    const cancelled = await __mock.commands.get("envlens.generateEnvExample")!({});
    expect(cancelled).toBeUndefined();
    expect(fs.readFileSync(examplePath, "utf8")).toBe(text);

    __mock.responses.warning.push("Overwrite");
    const overwritten = await __mock.commands.get("envlens.generateEnvExample")!({});
    expect(overwritten.text).toContain("ONLY_SETTING=1");
    expect(fs.readFileSync(examplePath, "utf8")).toContain("ONLY_SETTING=1");
  });

  it("scans the current file via the command and via active editor", () => {
    const dir = makeWorkspace({ ".env": "API_URL=https://api.example.com\n" });
    activate(dir);
    __mock.activeTextEditor = undefined;
    expect(__mock.commands.get("envlens.scanCurrentFile")!({})).toBeUndefined();
    expect(__mock.messages[__mock.messages.length - 1].message).toContain("open a file");
  });

  it("reports status and upgrades URL", async () => {
    const dir = makeWorkspace({ ".env": "PORT=3000\n", ".env.example": "PORT=3000\n" });
    activate(dir);
    const status = await __mock.commands.get("envlens.showStatus")!({});
    expect(status.pro).toBe(false);
    expect(status.license.status).toBe("free");
    await __mock.commands.get("envlens.openUpgrade")!({});
    expect(__mock.openedUrls[0]).toContain("gaiceson.gumroad.com/l/envlens-pro");
  });

  it("refreshes diagnostics when documents are saved or opened", () => {
    const dir = makeWorkspace({ ".env": "API_URL=https://api.example.com\n", ".env.example": "API_URL=https://api.example.com\n" });
    const { collection } = activate(dir);
    const doc = __mock.openDocument(path.join(dir, "app.ts"), "const k = process.env.NEW_KEY;\n", "typescript");
    __mock.fireDidSave(doc);
    __mock.commands.get("envlens.refreshDiagnostics")!({});
    expect((collection.get(doc.uri) ?? []).length).toBe(1);
    __mock.fireDidClose(doc);
    __mock.commands.get("envlens.refreshDiagnostics")!({});
    expect((collection.get(doc.uri) ?? []).length).toBe(0);
  });
});

describe("EnvLens extension — Pro gating", () => {
  it("blocks Pro commands on the Free tier with an upgrade prompt", async () => {
    const dir = makeWorkspace({
      ".env": "PORT=3000\n",
      ".env.example": "PORT=3000\n",
      ".env.schema": "PORT = port required\n"
    });
    activate(dir);
    for (const command of ["envlens.openMatrix", "envlens.validateSchema", "envlens.exportReport", "envlens.generateCiWorkflow"]) {
      const before = __mock.messages.length;
      const result = await __mock.commands.get(command)!({});
      expect(result).toBeUndefined();
      const last = __mock.messages[__mock.messages.length - 1];
      expect(__mock.messages.length).toBeGreaterThan(before - 1);
      expect(last.message).toContain("Pro feature");
    }
    expect(__mock.webviewPanels).toHaveLength(0);
    expect(fs.existsSync(path.join(dir, ".github"))).toBe(false);
    expect(fs.readdirSync(dir).some((f) => f.startsWith("EnvLens-Report"))).toBe(false);
  });
});

describe("EnvLens extension — Pro features", () => {
  it("opens the environment matrix webview with masked values and drift", async () => {
    const dir = makeWorkspace({
      ".env": `NODE_ENV=development\nPORT=3000\nSTRIPE_SECRET_KEY=${fakeStripeKey()}\n`,
      ".env.local": "NODE_ENV=development\nPORT=3000\nLOCAL_FLAG=1\n",
      ".env.production": "NODE_ENV=production\nPORT=\nSTRIPE_SECRET_KEY=\n"
    });
    const { api } = activate(dir, { preLicense: true });
    expect(api.isPro()).toBe(true);
    const matrix = await __mock.commands.get("envlens.openMatrix")!({});
    expect(matrix.summary.existingFiles).toBe(3);
    expect(matrix.driftedKeys).toEqual(expect.arrayContaining(["PORT", "STRIPE_SECRET_KEY", "LOCAL_FLAG"]));
    expect(__mock.webviewPanels).toHaveLength(1);
    const html = __mock.webviewPanels[0].webview.html;
    expect(html).toContain("EnvLens Environment Matrix");
    expect(html).toContain("STRIPE_SECRET_KEY");
    expect(html).toContain("drift");
    expect(html).not.toContain("TestAbCdEf");

    // The open panel keeps itself current on refresh.
    fs.writeFileSync(path.join(dir, ".env.staging"), "NEW_ENV_VAR=1\n", "utf8");
    __mock.commands.get("envlens.refreshDiagnostics")!({});
    expect(__mock.webviewPanels[0].webview.html).toContain("NEW_ENV_VAR");
  });

  it("validates .env against .env.schema and paints diagnostics", async () => {
    const dir = makeWorkspace({
      ".env": "NODE_ENV=staging\nPORT=99999\nAPI_URL=not-a-url\n",
      ".env.example": "NODE_ENV=development\nPORT=3000\nAPI_URL=https://api.example.com\n",
      ".env.schema": "NODE_ENV = enum(development,staging,production) required\nPORT = port required min=1 max=65535\nAPI_URL = url required\n"
    });
    const { collection } = activate(dir, { preLicense: true });
    const result = await __mock.commands.get("envlens.validateSchema")!({});
    expect(result.counts.errors).toBe(2);
    const envDiags = diagsFor(collection, dir, ".env");
    const schemaDiags = envDiags.filter((d) => String(d.code).startsWith("schema-"));
    expect(schemaDiags.length).toBe(2);
    expect(schemaDiags.every((d) => d.severity === DiagnosticSeverity.Error)).toBe(true);
    expect(__mock.messages[__mock.messages.length - 1].message).toContain("2 error(s)");
  });

  it("reports a clean schema match", async () => {
    const dir = makeWorkspace({
      ".env": "PORT=3000\nAPI_URL=https://api.example.com\n",
      ".env.example": "PORT=3000\nAPI_URL=https://api.example.com\n",
      ".env.schema": "PORT = port required\nAPI_URL = url required\n"
    });
    activate(dir, { preLicense: true });
    const result = await __mock.commands.get("envlens.validateSchema")!({});
    expect(result.counts.errors).toBe(0);
    expect(result.parseErrors).toEqual([]);
    expect(__mock.messages[__mock.messages.length - 1].message).toContain("matches .env.schema");
  });

  it("offers to create a starter .env.schema when none exists", async () => {
    const dir = makeWorkspace({
      ".env": "NODE_ENV=development\nPORT=3000\nSTRIPE_SECRET_KEY=abc123value\n",
      ".env.example": "NODE_ENV=development\nPORT=3000\nSTRIPE_SECRET_KEY=\n"
    });
    activate(dir, { preLicense: true });
    __mock.responses.warning.push("Create Schema");
    const result = await __mock.commands.get("envlens.validateSchema")!({});
    expect(result.created).toBe(true);
    const schemaText = fs.readFileSync(path.join(dir, ".env.schema"), "utf8");
    expect(schemaText).toContain("PORT = number required");
    expect(schemaText).toContain("STRIPE_SECRET_KEY = string required secret");
  });

  it("exports a masked Markdown report and a JSON report", async () => {
    const stripe = fakeStripeKey();
    const dir = makeWorkspace({
      ".env": `NODE_ENV=development\nPORT=3000\nSTRIPE_SECRET_KEY=${stripe}\n`,
      ".env.local": "NODE_ENV=development\nPORT=\nLOCAL=1\n",
      ".env.schema": "NODE_ENV = enum(development,production) required\nPORT = number required\n",
      "src/cache.ts": "export const url = process.env.REDIS_URL;\n"
    });
    activate(dir, { preLicense: true });

    __mock.quickPickResponses.push("md");
    const md = await __mock.commands.get("envlens.exportReport")!({});
    expect(md.format).toBe("md");
    expect(fs.existsSync(md.path)).toBe(true);
    const mdText = fs.readFileSync(md.path, "utf8");
    expect(mdText).toContain("# EnvLens Environment Report");
    expect(mdText).toContain("STRIPE_SECRET_KEY");
    expect(mdText).not.toContain(stripe);
    expect(mdText).toContain("`REDIS_URL` — src/cache.ts");

    __mock.quickPickResponses.push("json");
    const json = await __mock.commands.get("envlens.exportReport")!({});
    expect(json.format).toBe("json");
    const parsed = JSON.parse(fs.readFileSync(json.path, "utf8"));
    expect(parsed.summary.variables).toBe(4);
    expect(JSON.stringify(parsed)).not.toContain(stripe);
    expect(parsed.code.missing.map((m: { name: string }) => m.name)).toEqual(["REDIS_URL"]);
  });

  it("generates a GitHub Actions workflow", async () => {
    const dir = makeWorkspace({
      ".env": "PORT=3000\n",
      ".env.example": "PORT=3000\n",
      ".env.schema": "PORT = port required\n"
    });
    activate(dir, { preLicense: true });
    const result = await __mock.commands.get("envlens.generateCiWorkflow")!({});
    expect(result.path).toBe(path.join(dir, ".github/workflows/envlens.yml"));
    const yaml = fs.readFileSync(result.path, "utf8");
    expect(yaml).toContain("name: EnvLens Schema Check");
    expect(yaml).toContain("--schema .env.schema --env .env.example --scan-code .");

    // Overwrite protection
    __mock.responses.warning.push("Cancel");
    expect(await __mock.commands.get("envlens.generateCiWorkflow")!({})).toBeUndefined();
    __mock.responses.warning.push("Overwrite");
    expect(await __mock.commands.get("envlens.generateCiWorkflow")!({})).toBeTruthy();
  });

  it("unlocks Pro commands when a valid cached license is present", async () => {
    const dir = makeWorkspace({ ".env": "PORT=3000\n", ".env.example": "PORT=3000\n" });
    const { api } = activate(dir, { preLicense: true });
    const status = await __mock.commands.get("envlens.showStatus")!({});
    expect(api.isPro()).toBe(true);
    expect(status.pro).toBe(true);
    expect(status.license.email).toBe("buyer@example.com");
    expect(__mock.statusBarItems[0].text).toContain("EnvLens Pro");
  });
});
