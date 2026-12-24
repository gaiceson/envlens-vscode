#!/usr/bin/env node
/**
 * Smoke test for the BUILT VSIX package (envlens-1.0.0.vsix).
 *
 * Extracts the packaged VSIX, verifies the manifest, loads the bundled
 * extension/dist/extension.js into a stubbed VS Code host and exercises the
 * real commands against a temporary workspace:
 *
 *   Free: drift diagnostics, code usage warnings, compare, one-click .env.example.
 *   Pro:  matrix webview, .env.schema validation, masked Markdown/JSON reports,
 *         GitHub Actions workflow generation, Pro gating on the Free tier.
 *   CLI:  runs the extracted dist/envlens-cli.js (template pass, failing env,
 *         code scan, JSON output, exit codes).
 *
 * Writes evidence/smoke-built-extension.json and exits non-zero on any failure.
 */
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const EVIDENCE = path.join(ROOT, "evidence/smoke-built-extension.json");
const VSIX = path.join(ROOT, "envlens-1.0.0.vsix");

// Synthetic secret assembled at runtime so the source has no token-shaped literal.
const FAKE_STRIPE = ["sk", "_live_", "SmokeTestAbCdEfGhIjKlMnOp", "0123456789"].join("");
const FAKE_DB_URL = ["postgres", "://", "app", ":", "SmokePassw0rd", "@db.internal:5432/app"].join("");

/* ---------------------------- vscode stub ---------------------------- */

const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 };
const StatusBarAlignment = { Left: 1, Right: 2 };
const ConfigurationTarget = { Global: 1, Workspace: 2, WorkspaceFolder: 3 };
const DiagnosticSeverity = { Error: 0, Warning: 1, Information: 2, Hint: 3 };
const ViewColumn = { Active: -1, Beside: -2, One: 1, Two: 2 };

class Uri {
  constructor(scheme, fsPath) {
    this.scheme = scheme;
    this.fsPath = fsPath;
  }
  get path() {
    return this.fsPath.replace(/\\/g, "/");
  }
  static file(p) {
    return new Uri("file", path.resolve(p));
  }
  static parse(value) {
    if (value.startsWith("file://")) return new Uri("file", value.slice("file://".length));
    return new Uri("https", value);
  }
  static joinPath(base, ...segments) {
    return new Uri(base.scheme, path.join(base.fsPath, ...segments));
  }
  toString() {
    return this.scheme === "file" ? `file://${this.fsPath}` : this.fsPath;
  }
}

class Position {
  constructor(line, character) {
    this.line = line;
    this.character = character;
  }
}

class Range {
  constructor(start, end) {
    this.start = start;
    this.end = end;
  }
}

class Diagnostic {
  constructor(range, message, severity) {
    this.range = range;
    this.message = message;
    this.severity = severity;
    this.source = undefined;
    this.code = undefined;
  }
}

class WorkspaceEdit {
  constructor() {
    this.entries = [];
  }
  replace(uri, range, newText) {
    this.entries.push({ uri, range, newText });
  }
}

function createDoc(uri, text, languageId = "plaintext") {
  let content = text;
  const doc = {
    uri,
    fileName: uri.fsPath,
    languageId,
    version: 1,
    isClosed: false,
    getText() {
      return content;
    },
    setText(next) {
      content = next;
      doc.version++;
    },
    positionAt(offset) {
      const clamped = Math.max(0, Math.min(content.length, offset));
      let line = 0;
      let lineStart = 0;
      for (let i = 0; i < clamped; i++) {
        if (content.charCodeAt(i) === 10) {
          line++;
          lineStart = i + 1;
        }
      }
      return new Position(line, clamped - lineStart);
    },
    offsetAt(position) {
      let line = 0;
      let index = 0;
      while (line < position.line && index < content.length) {
        if (content.charCodeAt(index) === 10) line++;
        index++;
      }
      if (line < position.line) return content.length;
      return Math.max(0, Math.min(content.length, index + position.character));
    }
  };
  return doc;
}

function createHost(extensionPath) {
  const state = {
    config: new Map(),
    messages: [],
    responses: { info: [], warning: [] },
    inputBoxResponses: [],
    quickPickResponses: [],
    openedUrls: [],
    commands: new Map(),
    workspaceFolders: [],
    statusBarItems: [],
    diagnostics: [],
    outputLines: [],
    textDocuments: [],
    shownDocuments: [],
    webviewPanels: [],
    listeners: { didOpen: [], didChange: [], didSave: [], didClose: [] }
  };

  const handleMessage = (level, args) => {
    const message = String(args[0]);
    let rest = args.slice(1);
    let modal = false;
    if (rest[0] && typeof rest[0] === "object" && !(rest[0] instanceof String)) {
      modal = Boolean(rest[0].modal);
      rest = rest.slice(1);
    }
    const items = rest.map(String);
    state.messages.push({ level, message, items, modal });
    const queue = state.responses[level];
    return Promise.resolve(queue.length ? queue.shift() : undefined);
  };

  const makeCollection = (name) => {
    const entries = new Map();
    const keyOf = (uri) => (typeof uri === "string" ? uri : uri.toString());
    const collection = {
      name,
      entries,
      set(uri, diagnostics) {
        entries.set(keyOf(uri), diagnostics);
      },
      get(uri) {
        return entries.get(keyOf(uri));
      },
      delete(uri) {
        entries.delete(keyOf(uri));
      },
      clear() {
        entries.clear();
      },
      forEach(cb) {
        for (const [key, diags] of entries) cb(Uri.parse(key), diags);
      },
      dispose() {
        entries.clear();
      }
    };
    state.diagnostics.push(collection);
    return collection;
  };

  const vscode = {
    FileType,
    StatusBarAlignment,
    ConfigurationTarget,
    DiagnosticSeverity,
    ViewColumn,
    Diagnostic,
    Range,
    Position,
    Uri,
    WorkspaceEdit,
    workspace: {
      get workspaceFolders() {
        return state.workspaceFolders.length ? state.workspaceFolders : undefined;
      },
      get textDocuments() {
        return state.textDocuments;
      },
      getWorkspaceFolder(uri) {
        return state.workspaceFolders.find((f) => {
          const rel = path.relative(f.uri.fsPath, uri.fsPath);
          return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
        });
      },
      getConfiguration(section) {
        const full = (key) => (section ? `${section}.${key}` : key);
        return {
          get(key, defaultValue) {
            return state.config.has(full(key)) ? state.config.get(full(key)) : defaultValue;
          },
          async update(key, value) {
            state.config.set(full(key), value);
          }
        };
      },
      async applyEdit(edit) {
        for (const entry of edit.entries) {
          const doc = state.textDocuments.find((d) => d.uri.toString() === entry.uri.toString());
          if (!doc) continue;
          const start = doc.offsetAt(entry.range.start);
          const end = doc.offsetAt(entry.range.end);
          const text = doc.getText();
          doc.setText(text.slice(0, start) + entry.newText + text.slice(end));
        }
        return true;
      },
      onDidOpenTextDocument(listener) {
        state.listeners.didOpen.push(listener);
        return { dispose() {} };
      },
      onDidChangeTextDocument(listener) {
        state.listeners.didChange.push(listener);
        return { dispose() {} };
      },
      onDidSaveTextDocument(listener) {
        state.listeners.didSave.push(listener);
        return { dispose() {} };
      },
      onDidCloseTextDocument(listener) {
        state.listeners.didClose.push(listener);
        return { dispose() {} };
      }
    },
    window: {
      get activeTextEditor() {
        return state.activeTextEditor;
      },
      createStatusBarItem() {
        const item = {
          text: "",
          tooltip: "",
          command: "",
          visible: false,
          show() {
            this.visible = true;
          },
          hide() {
            this.visible = false;
          },
          dispose() {
            this.visible = false;
          }
        };
        state.statusBarItems.push(item);
        return item;
      },
      createOutputChannel(name) {
        return {
          name,
          appendLine(line) {
            state.outputLines.push(line);
          },
          append(text) {
            state.outputLines.push(text);
          },
          show() {},
          dispose() {}
        };
      },
      createWebviewPanel(viewType, title) {
        const disposeListeners = [];
        const panel = {
          viewType,
          title,
          webview: { html: "" },
          disposed: false,
          dispose() {
            panel.disposed = true;
            for (const listener of disposeListeners) listener();
          },
          onDidDispose(cb) {
            disposeListeners.push(cb);
            return { dispose() {} };
          }
        };
        state.webviewPanels.push(panel);
        return panel;
      },
      showInformationMessage(...args) {
        return handleMessage("info", args);
      },
      showWarningMessage(...args) {
        return handleMessage("warning", args);
      },
      async showInputBox() {
        if (!state.inputBoxResponses.length) return undefined;
        const responder = state.inputBoxResponses.shift();
        return typeof responder === "function" ? responder({}) : responder;
      },
      async showQuickPick(items) {
        if (!state.quickPickResponses.length) return undefined;
        const responder = state.quickPickResponses.shift();
        if (typeof responder === "function") return responder(items);
        if (typeof responder === "string") {
          return items.find((item) => item.id === responder || String(item.label ?? "").includes(responder));
        }
        return responder;
      },
      async showTextDocument(uriOrDoc) {
        const uri = uriOrDoc && uriOrDoc.uri ? uriOrDoc.uri : uriOrDoc;
        if (uri && typeof uri.toString === "function") state.shownDocuments.push(uri.toString());
        return { document: uriOrDoc };
      }
    },
    commands: {
      registerCommand(id, handler) {
        state.commands.set(id, handler);
        return { dispose() {} };
      },
      async executeCommand(id, ...args) {
        const h = state.commands.get(id);
        if (!h) throw new Error(`command not registered: ${id}`);
        return h(...args);
      }
    },
    languages: {
      createDiagnosticCollection: makeCollection
    },
    env: {
      clipboard: {
        async writeText() {},
        async readText() {
          return "";
        }
      },
      async openExternal(uri) {
        state.openedUrls.push(uri.toString());
        return true;
      }
    }
  };

  const secrets = new Map();
  const globalState = new Map();
  const context = {
    subscriptions: [],
    extensionPath,
    extensionUri: Uri.file(extensionPath),
    secrets: {
      async get(k) {
        return secrets.get(k);
      },
      async store(k, v) {
        secrets.set(k, v);
      },
      async delete(k) {
        secrets.delete(k);
      }
    },
    globalState: {
      get(k, d) {
        return globalState.has(k) ? globalState.get(k) : d;
      },
      async update(k, v) {
        globalState.set(k, v);
      }
    },
    __globalState: globalState,
    __secrets: secrets
  };

  return { vscode, state, context };
}

/* ------------------------------ harness ------------------------------ */

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push({ name, pass: true });
    console.log(`  PASS  ${name}`);
  } catch (error) {
    results.push({ name, pass: false, error: String(error && error.stack ? error.stack : error) });
    console.log(`  FAIL  ${name}: ${error.message ?? error}`);
  }
}

async function writeFiles(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    await fsp.mkdir(path.dirname(full), { recursive: true });
    await fsp.writeFile(full, content);
  }
}

function loadExtension(bundlePath, host) {
  const originalLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === "vscode") return host.vscode;
    return originalLoad.apply(this, arguments);
  };
  delete require.cache[require.resolve(bundlePath)];
  try {
    return require(bundlePath);
  } finally {
    Module._load = originalLoad;
  }
}

async function main() {
  assert.ok(fs.existsSync(VSIX), `${VSIX} must exist before the smoke test`);
  const vsixBytes = fs.statSync(VSIX).size;

  const work = await fsp.mkdtemp(path.join(os.tmpdir(), "envlens-smoke-"));
  const extractDir = path.join(work, "vsix");
  await fsp.mkdir(extractDir, { recursive: true });
  execFileSync("python3", ["-m", "zipfile", "-e", VSIX, extractDir], { stdio: "pipe" });

  const extDir = path.join(extractDir, "extension");
  const bundlePath = path.join(extDir, "dist/extension.js");
  const cliPath = path.join(extDir, "dist/envlens-cli.js");
  const manifestXml = await fsp.readFile(path.join(extractDir, "extension.vsixmanifest"), "utf8");
  const pkg = JSON.parse(await fsp.readFile(path.join(extDir, "package.json"), "utf8"));
  const bundleSource = await fsp.readFile(bundlePath, "utf8");
  const cliSource = await fsp.readFile(cliPath, "utf8");

  const report = {
    generatedAt: new Date().toISOString(),
    vsix: {
      file: path.basename(VSIX),
      bytes: vsixBytes,
      manifest: { id: pkg.publisher + "." + pkg.name, version: pkg.version, displayName: pkg.displayName },
      files: []
    },
    bundle: {
      path: "extension/dist/extension.js",
      bytes: Buffer.byteLength(bundleSource),
      requires: [...new Set([...bundleSource.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1]))].sort()
    },
    cli: { bytes: Buffer.byteLength(cliSource), requires: [...new Set([...cliSource.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1]))].sort() },
    checks: results
  };

  const { execFileSync: listZip } = require("node:child_process");
  report.vsix.files = listZip("python3", ["-m", "zipfile", "-l", VSIX], { encoding: "utf8" })
    .split("\n")
    .slice(1)
    .map((line) => line.trim().split(/\s{2,}/))
    .filter((cols) => cols.length >= 3)
    .map((cols) => cols[0]);

  await check("VSIX manifest has the expected identity", async () => {
    assert.equal(pkg.publisher, "ohtoson");
    assert.equal(pkg.name, "envlens-pro");
    assert.equal(pkg.version, "1.0.0");
    assert.ok(pkg.displayName.includes("EnvLens"));
    assert.ok(manifestXml.includes('Id="envlens-pro"'));
    assert.ok(manifestXml.includes('Publisher="ohtoson"'));
    assert.ok(manifestXml.includes('Version="1.0.0"'));
    assert.ok(report.vsix.files.includes("extension/dist/extension.js"));
    assert.ok(report.vsix.files.includes("extension/dist/envlens-cli.js"));
    assert.ok(report.vsix.files.includes("extension/assets/icon.png"));
  });

  await check("bundles only require node builtins (+ vscode for the extension)", async () => {
    const builtins = new Set(Module.builtinModules.map((m) => m.replace(/^node:/, "")));
    for (const req of report.bundle.requires) {
      if (req === "vscode") continue;
      assert.ok(builtins.has(req.replace(/^node:/, "")), `unexpected extension require: ${req}`);
    }
    for (const req of report.cli.requires) {
      assert.ok(builtins.has(req.replace(/^node:/, "")), `unexpected CLI require: ${req}`);
    }
  });

  /* ------------------------------ workspace ------------------------------ */
  const project = path.join(work, "demo-project");
  await writeFiles(project, {
    ".env": [
      "# demo environment",
      "NODE_ENV=development",
      "PORT=3000",
      "API_URL=https://api.example.com",
      `DATABASE_URL=${FAKE_DB_URL}`,
      `STRIPE_SECRET_KEY=${FAKE_STRIPE}`,
      "APP_NAME=\"Demo App\"",
      "DEBUG=true",
      "EMPTY_ME=",
      "LOCAL_ONLY=hello",
      ""
    ].join("\n"),
    ".env.example": [
      "NODE_ENV=development",
      "PORT=3000",
      "API_URL=https://api.example.com",
      "DATABASE_URL=",
      "STRIPE_SECRET_KEY=",
      "APP_NAME=",
      "DEBUG=true",
      "EMPTY_ME=fill-me",
      "MISSING_IN_ENV=something",
      ""
    ].join("\n"),
    ".env.local": ["NODE_ENV=development", "PORT=3000", "LOCAL_ONLY=hello", "API_URL=https://localhost:4000", ""].join("\n"),
    ".env.production": ["NODE_ENV=production", "PORT=", "API_URL=https://api.example.com", "STRIPE_SECRET_KEY=" + FAKE_STRIPE, ""].join("\n"),
    ".env.schema": [
      "# EnvLens schema",
      "NODE_ENV = enum(development,staging,production) required",
      "PORT = port required min=1 max=65535",
      "API_URL = url required",
      "DATABASE_URL = url required secret",
      "STRIPE_SECRET_KEY = string required secret pattern=/^sk_/",
      "APP_NAME = string required",
      "DEBUG = boolean",
      ""
    ].join("\n"),
    "src/app.ts": [
      "// Demo source with env usages",
      "const apiUrl = process.env.API_URL;",
      "const redis = process.env.REDIS_URL;",
      "const mode = import.meta.env.VITE_MODE;",
      "const denoKey = Deno.env.get('DENO_API_KEY');",
      "const { DB_HOST } = process.env;",
      ""
    ].join("\n")
  });

  /* ------------------------------ free host ------------------------------ */
  const freeHost = createHost(extDir);
  freeHost.state.workspaceFolders = [{ uri: Uri.file(project), name: "demo-project", index: 0 }];
  const freeExtension = loadExtension(bundlePath, freeHost);
  const freeApi = freeExtension.activate(freeHost.context);
  const collection = freeHost.state.diagnostics[0];

  await check("activation registers all 13 commands", async () => {
    for (const id of pkg.contributes.commands.map((c) => c.command)) {
      assert.ok(freeHost.state.commands.has(id), `missing command ${id}`);
    }
    assert.equal(freeHost.state.commands.size, 13);
    assert.ok(freeHost.state.statusBarItems[0].text.includes("EnvLens"));
    assert.ok(freeHost.state.statusBarItems[0].text.includes("warning"));
  });

  await check("Free: .env drift diagnostics appear in the Problems panel", async () => {
    const envDiags = collection.get(Uri.file(path.join(project, ".env"))) || [];
    const codes = envDiags.map((d) => d.code);
    assert.ok(codes.includes("missing-in-env"), "missing-in-env expected");
    assert.ok(codes.includes("empty-in-env"), "empty-in-env expected");
    assert.ok(codes.includes("missing-in-example"), "missing-in-example expected");
    const missing = envDiags.find((d) => d.code === "missing-in-env");
    assert.ok(missing.message.includes("MISSING_IN_ENV"));
    const empty = envDiags.find((d) => d.code === "empty-in-env");
    assert.ok(empty.message.includes("EMPTY_ME"));
    assert.equal(empty.severity, DiagnosticSeverity.Warning);
    // schema exists but the Free tier only shows a Pro hint
    assert.ok(codes.includes("pro-schema"));

    const exampleDiags = collection.get(Uri.file(path.join(project, ".env.example"))) || [];
    assert.ok(exampleDiags.some((d) => d.code === "missing-in-example" && d.message.includes("LOCAL_ONLY")));
  });

  await check("Free: code usage scan flags variables missing from .env", async () => {
    const doc = createDoc(Uri.file(path.join(project, "src/app.ts")), await fsp.readFile(path.join(project, "src/app.ts"), "utf8"), "typescript");
    freeHost.state.textDocuments.push(doc);
    freeHost.state.activeTextEditor = { document: doc };
    await freeHost.vscode.commands.executeCommand("envlens.refreshDiagnostics");
    const codeDiags = collection.get(doc.uri) || [];
    const missing = codeDiags.filter((d) => d.code === "missing-env-var").map((d) => d.message);
    assert.equal(missing.length, 4);
    assert.ok(missing.some((m) => m.includes("REDIS_URL")));
    assert.ok(missing.some((m) => m.includes("VITE_MODE")));
    assert.ok(missing.some((m) => m.includes("DENO_API_KEY")));
    assert.ok(missing.some((m) => m.includes("DB_HOST")));
    const scan = await freeHost.vscode.commands.executeCommand("envlens.scanCurrentFile");
    assert.deepEqual(scan.missing, ["REDIS_URL", "VITE_MODE", "DENO_API_KEY", "DB_HOST"]);
  });

  await check("Free: compare command summarizes drift", async () => {
    const before = freeHost.state.messages.length;
    const report = await freeHost.vscode.commands.executeCommand("envlens.compare");
    assert.ok(report.missingInEnv.includes("MISSING_IN_ENV"));
    assert.ok(report.emptyInEnv.some((i) => i.key === "EMPTY_ME"));
    const last = freeHost.state.messages[freeHost.state.messages.length - 1];
    assert.ok(freeHost.state.messages.length > before);
    assert.equal(last.level, "warning");
    assert.ok(last.message.includes("missing in .env"));
  });

  await check("Free: Pro commands are gated with an upgrade prompt", async () => {
    for (const command of ["envlens.openMatrix", "envlens.validateSchema", "envlens.exportReport", "envlens.generateCiWorkflow"]) {
      const before = freeHost.state.messages.length;
      const result = await freeHost.vscode.commands.executeCommand(command);
      assert.equal(result, undefined, `${command} should be blocked on Free`);
      const last = freeHost.state.messages[freeHost.state.messages.length - 1];
      assert.ok(freeHost.state.messages.length > before);
      assert.ok(last.message.includes("Pro feature"));
    }
    assert.equal(freeHost.state.webviewPanels.length, 0);
    assert.equal(fs.existsSync(path.join(project, ".github")), false);
    assert.equal(freeApi.isPro(), false);
  });

  await check("Free: one-click .env.example generation strips sensitive values", async () => {
    const before = await fsp.readFile(path.join(project, ".env.example"), "utf8");
    freeHost.state.responses.warning.push("Overwrite");
    const result = await freeHost.vscode.commands.executeCommand("envlens.generateEnvExample");
    assert.equal(result.strippedValues, 2);
    const text = await fsp.readFile(path.join(project, ".env.example"), "utf8");
    assert.notEqual(text, before);
    assert.ok(text.includes("NODE_ENV=development"));
    assert.ok(text.includes("API_URL=https://api.example.com"));
    assert.ok(text.includes("STRIPE_SECRET_KEY=\n"));
    assert.ok(text.includes("DATABASE_URL=\n"));
    assert.ok(!text.includes("SmokeTestAbCd"));
    assert.ok(!text.includes("SmokePassw0rd"));
    assert.ok(text.includes("# REDIS_URL="), "code-only variables should be appended as comments");
    const envDiags = collection.get(Uri.file(path.join(project, ".env"))) || [];
    assert.ok(!envDiags.some((d) => d.code === "missing-in-env"), "drift should clear after regeneration");
  });

  freeExtension.deactivate();
  await fsp.writeFile(path.join(project, ".env.example"), [
    "NODE_ENV=development",
    "PORT=3000",
    "API_URL=https://api.example.com",
    "DATABASE_URL=",
    "STRIPE_SECRET_KEY=",
    "APP_NAME=",
    "DEBUG=true",
    "EMPTY_ME=",
    "LOCAL_ONLY=",
    ""
  ].join("\n"));

  /* ------------------------------ pro host ------------------------------ */
  const proHost = createHost(extDir);
  proHost.state.workspaceFolders = [{ uri: Uri.file(project), name: "demo-project", index: 0 }];
  proHost.context.__globalState.set("envlens.licenseState", {
    key: "SMOKE-TEST-KEY-0001",
    status: "active",
    lastVerifiedAt: Date.now(),
    lastAttemptAt: Date.now(),
    email: "smoke@example.com",
    purchaseId: "smoke-purchase",
    productName: "EnvLens Pro",
    reason: "none",
    message: "Pro is active.",
    offline: false
  });
  const proExtension = loadExtension(bundlePath, proHost);
  const proApi = proExtension.activate(proHost.context);
  const proCollection = proHost.state.diagnostics[0];

  await check("Pro: cached license unlocks Pro features", async () => {
    assert.equal(proApi.isPro(), true);
    const status = await proHost.vscode.commands.executeCommand("envlens.showStatus");
    assert.equal(status.pro, true);
    assert.equal(status.license.email, "smoke@example.com");
    assert.ok(proHost.state.statusBarItems[0].text.includes("EnvLens Pro"));
  });

  await check("Pro: schema validation reports errors in the Problems panel", async () => {
    // Make .env violate the schema deliberately.
    await fsp.writeFile(
      path.join(project, ".env"),
      "NODE_ENV=staging\nPORT=99999\nAPI_URL=not-a-url\nDEBUG=maybe\n",
      "utf8"
    );
    await proHost.vscode.commands.executeCommand("envlens.refreshDiagnostics");
    const envDiags = proCollection.get(Uri.file(path.join(project, ".env"))) || [];
    const schemaDiags = envDiags.filter((d) => String(d.code).startsWith("schema-"));
    assert.ok(schemaDiags.length >= 4, `expected schema diagnostics, got ${schemaDiags.map((d) => d.code)}`);
    assert.ok(schemaDiags.some((d) => d.code === "schema-missing-required" && d.message.includes("STRIPE_SECRET_KEY")));
    assert.ok(schemaDiags.some((d) => d.code === "schema-out-of-range" && d.message.includes("PORT")));
    assert.ok(schemaDiags.some((d) => d.code === "schema-invalid-type" && d.message.includes("API_URL")));
    assert.ok(schemaDiags.every((d) => d.severity === DiagnosticSeverity.Error));

    const result = await proHost.vscode.commands.executeCommand("envlens.validateSchema");
    assert.ok(result.counts.errors >= 4);
  });

  await check("Pro: environment matrix webview renders masked values and drift", async () => {
    await fsp.writeFile(
      path.join(project, ".env"),
      [
        "NODE_ENV=development",
        "PORT=3000",
        "API_URL=https://api.example.com",
        `DATABASE_URL=${FAKE_DB_URL}`,
        `STRIPE_SECRET_KEY=${FAKE_STRIPE}`,
        "APP_NAME=\"Demo App\"",
        "DEBUG=true",
        "LOCAL_ONLY=hello",
        ""
      ].join("\n"),
      "utf8"
    );
    const matrix = await proHost.vscode.commands.executeCommand("envlens.openMatrix");
    assert.deepEqual(matrix.existingFiles, [".env", ".env.local", ".env.production"]);
    assert.ok(matrix.driftedKeys.includes("PORT"));
    assert.ok(matrix.driftedKeys.includes("STRIPE_SECRET_KEY"));
    assert.ok(matrix.driftedKeys.includes("LOCAL_ONLY"));
    assert.equal(proHost.state.webviewPanels.length, 1);
    const html = proHost.state.webviewPanels[0].webview.html;
    assert.ok(html.includes("EnvLens Environment Matrix"));
    assert.ok(html.includes("STRIPE_SECRET_KEY"));
    assert.ok(html.includes("drift"));
    assert.ok(html.includes("postgres://•••@db.internal:5432/app"));
    assert.ok(!html.includes("SmokeTestAbCd"));
    assert.ok(!html.includes("SmokePassw0rd"));
    assert.ok(!html.includes("<script"));
    assert.ok(html.includes("default-src 'none'"));
  });

  await check("Pro: masked Markdown and JSON reports contain no raw secrets", async () => {
    proHost.state.quickPickResponses.push("md");
    const md = await proHost.vscode.commands.executeCommand("envlens.exportReport");
    const mdText = await fsp.readFile(md.path, "utf8");
    assert.ok(mdText.includes("# EnvLens Environment Report — demo-project"));
    assert.ok(mdText.includes("## Environment Matrix (sensitive values masked)"));
    assert.ok(mdText.includes("## Schema Validation"));
    assert.ok(mdText.includes("`REDIS_URL` — src/app.ts"));
    assert.ok(!mdText.includes("SmokeTestAbCd"));
    assert.ok(!mdText.includes("SmokePassw0rd"));
    assert.ok(mdText.includes("🔒"));

    proHost.state.quickPickResponses.push("json");
    const json = await proHost.vscode.commands.executeCommand("envlens.exportReport");
    const jsonText = await fsp.readFile(json.path, "utf8");
    const parsed = JSON.parse(jsonText);
    assert.ok(parsed.summary.variables >= 8);
    assert.ok(parsed.code.missing.some((m) => m.name === "REDIS_URL"));
    assert.ok(!jsonText.includes("SmokeTestAbCd"));
    assert.ok(!jsonText.includes("SmokePassw0rd"));
  });

  await check("Pro: GitHub Actions workflow is generated and the extracted CLI passes on the workspace", async () => {
    const result = await proHost.vscode.commands.executeCommand("envlens.generateCiWorkflow");
    const yaml = await fsp.readFile(result.path, "utf8");
    assert.ok(yaml.includes("name: EnvLens Schema Check"));
    assert.ok(yaml.includes("https://raw.githubusercontent.com/gaiceson/envlens-vscode/main/dist/envlens-cli.js"));
    assert.ok(yaml.includes("--schema .env.schema --env .env.example --scan-code ."));

    // Verify the extracted CLI accepts a clean template workspace and flags a broken one.
    const cliPass = spawnSync(process.execPath, [cliPath, "check", "--schema", ".env.schema", "--env", ".env.example", "--scan-code", "."], {
      cwd: project,
      encoding: "utf8"
    });
    assert.equal(cliPass.status, 0, cliPass.stdout + cliPass.stderr);
    assert.ok(cliPass.stdout.includes("Result: PASS"));

    await fsp.writeFile(
      path.join(project, ".env.bad"),
      "NODE_ENV=staging\nPORT=99999\nAPI_URL=not-a-url\nDEBUG=maybe\n",
      "utf8"
    );
    const cliFail = spawnSync(process.execPath, [cliPath, "check", "--schema", ".env.schema", "--env", ".env.bad", "--json"], {
      cwd: project,
      encoding: "utf8"
    });
    assert.equal(cliFail.status, 1);
    const parsed = JSON.parse(cliFail.stdout);
    assert.equal(parsed.ok, false);
    assert.ok(parsed.counts.errors >= 1);
  });

  await check("Pro: license commands are registered and handle no-key verify", async () => {
    await proHost.vscode.commands.executeCommand("envlens.verifyLicense");
    // Has a key in state, but the key is fake; the live Gumroad call must fail closed (invalid/network),
    // never throw. Either way, execution resolves.
    assert.equal(typeof proApi.getLicenseState().status, "string");
  });

  proExtension.deactivate();

  report.summary = {
    total: results.length,
    passed: results.filter((r) => r.pass).length,
    failed: results.filter((r) => !r.pass).length
  };
  await fsp.mkdir(path.dirname(EVIDENCE), { recursive: true });
  await fsp.writeFile(EVIDENCE, JSON.stringify(report, null, 2) + "\n");
  try {
    await fsp.rm(work, { recursive: true, force: true });
  } catch {
    /* ignore */
  }

  console.log(`\n${report.summary.passed}/${report.summary.total} checks passed`);
  if (report.summary.failed > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
