import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { EXTENSION_ID, GUMROAD_PRODUCT_ID, GUMROAD_PRODUCT_URL, OFFLINE_GRACE_MS, PRODUCT_VERSION } from "../src/config";

const ROOT = path.resolve(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
const extensionSource = fs.readFileSync(path.join(ROOT, "src/extension.ts"), "utf8");

describe("manifest — package.json", () => {
  it("declares identity, publisher and license", () => {
    expect(pkg.name).toBe("envlens-pro");
    expect(EXTENSION_ID).toBe("ohtoson.envlens-pro");
    expect(pkg.displayName).toContain("EnvLens");
    expect(pkg.displayName).toContain(".env Sync");
    expect(pkg.publisher).toBe("ohtoson");
    expect(pkg.version).toBe("1.0.0");
    expect(pkg.version).toBe(PRODUCT_VERSION);
    expect(pkg.license).toBe("MIT");
    expect(pkg.pricing).toBe("Free");
    expect(pkg.icon).toBe("assets/icon.png");
    expect(fs.existsSync(path.join(ROOT, pkg.icon))).toBe(true);
  });

  it("targets VS Code engines and bundles with esbuild", () => {
    expect(pkg.engines.vscode).toBe("^1.85.0");
    expect(pkg.main).toBe("./dist/extension.js");
    expect(pkg.activationEvents).toContain("onStartupFinished");
  });

  it("points to the public GitHub repository and lists the Pro checkout page in the README", () => {
    expect(pkg.repository.url).toBe("https://github.com/gaiceson/envlens-vscode.git");
    expect(pkg.homepage).toBe("https://github.com/gaiceson/envlens-vscode");
    expect(pkg.bugs.url).toContain("github.com/gaiceson/envlens-vscode");
    expect(readme).toContain(GUMROAD_PRODUCT_URL);
  });

  it("keeps the manifest metadata marketplace-safe", () => {
    const manifestText = JSON.stringify({
      displayName: pkg.displayName,
      description: pkg.description,
      keywords: pkg.keywords
    }).toLowerCase();
    expect(manifestText).not.toContain("license key");
    expect(pkg.keywords.length).toBeLessThanOrEqual(5);
    for (const brand of ["openai", "anthropic", "github", "aws", "stripe", "slack", "claude", "gpt"]) {
      expect(pkg.keywords.join(" ").toLowerCase()).not.toContain(brand);
    }
    expect(pkg.homepage).not.toContain("gumroad");
  });

  it("has no runtime dependencies (zero supply-chain surface)", () => {
    expect(pkg.dependencies).toBeUndefined();
  });

  it("contributes commands that are all registered by the extension", () => {
    const commandIds: string[] = pkg.contributes.commands.map((c: { command: string }) => c.command);
    expect(commandIds).toHaveLength(13);
    for (const id of [
      "envlens.compare",
      "envlens.refreshDiagnostics",
      "envlens.generateEnvExample",
      "envlens.scanCurrentFile",
      "envlens.openMatrix",
      "envlens.validateSchema",
      "envlens.exportReport",
      "envlens.generateCiWorkflow",
      "envlens.showStatus",
      "envlens.activateLicense",
      "envlens.verifyLicense",
      "envlens.removeLicense",
      "envlens.openUpgrade"
    ]) {
      expect(commandIds).toContain(id);
      expect(extensionSource).toContain(`register("${id}"`);
    }
    const compare = pkg.contributes.commands.find((c: { command: string }) => c.command === "envlens.compare");
    expect(compare.title).toBe("Compare .env and .env.example");
    expect(compare.category).toBe("EnvLens");
  });

  it("contributes all settings with sensible defaults", () => {
    const props = pkg.contributes.configuration.properties;
    expect(props["envlens.enabled"].default).toBe(true);
    expect(props["envlens.environmentFiles"].default).toEqual([
      ".env",
      ".env.local",
      ".env.development",
      ".env.staging",
      ".env.production"
    ]);
    expect(props["envlens.ignoredVariables"].default).toEqual([]);
    expect(props["envlens.schemaFile"].default).toBe(".env.schema");
    expect(props["envlens.schemaReportUndeclared"].default).toBe(false);
  });
});

describe("manifest — licensing & product config", () => {
  it("has a real Gumroad product id wired in (not a placeholder)", () => {
    expect(GUMROAD_PRODUCT_ID).not.toBe("ENVLENS_GUMROAD_PRODUCT_ID");
    expect(GUMROAD_PRODUCT_ID.length).toBeGreaterThan(8);
    expect(GUMROAD_PRODUCT_ID.endsWith("==")).toBe(true);
  });

  it("uses the $19 one-time lifetime product URL and 7-day offline grace", () => {
    expect(GUMROAD_PRODUCT_URL).toBe("https://gaiceson.gumroad.com/l/envlens-pro");
    expect(OFFLINE_GRACE_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });
});

describe("manifest — policy compliance (docs, license, network, no obfuscation)", () => {
  it("ships MIT LICENSE", () => {
    const license = fs.readFileSync(path.join(ROOT, "LICENSE"), "utf8");
    expect(license).toContain("MIT License");
    expect(license).toContain("Permission is hereby granted");
  });

  it("README documents Free vs Pro, price, network use and no telemetry", () => {
    expect(readme).toContain("Free");
    expect(readme).toContain("Pro");
    expect(readme).toContain("$19");
    expect(readme).toContain("api.gumroad.com");
    expect(readme).toMatch(/no telemetry/i);
    expect(readme).toContain("MIT");
    expect(readme).toContain("process.env.*");
    expect(readme).toContain(".env.schema");
    expect(readme).toContain(".env.example");
  });

  it("README avoids literal token-prefix examples", () => {
    for (const prefix of ["sk-", "ghp_", "gho_", "AKIA", "AIza", "xoxb-", "github_pat_", "sk_live_"]) {
      expect(readme.includes(prefix), `README should not contain ${prefix}`).toBe(false);
    }
  });

  it("CHANGELOG exists", () => {
    expect(fs.existsSync(path.join(ROOT, "CHANGELOG.md"))).toBe(true);
  });

  it("esbuild config is unminified (no obfuscation) and externalizes only vscode", () => {
    const cfg = fs.readFileSync(path.join(ROOT, "esbuild.config.mjs"), "utf8");
    expect(cfg).toContain("minify: false");
    expect(cfg).toContain('external: ["vscode"]');
  });

  it("source code only references the allowed network endpoints", () => {
    const allowed = [
      "api.gumroad.com",
      "gaiceson.gumroad.com",
      "github.com/gaiceson",
      "raw.githubusercontent.com/gaiceson"
    ];
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".ts")) files.push(full);
      }
    };
    walk(path.join(ROOT, "src"));
    expect(files.length).toBeGreaterThan(8);
    let urls = 0;
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      const matches = text.match(/https?:\/\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]+/g) ?? [];
      for (const url of matches) {
        urls++;
        expect(allowed.some((host) => url.includes(host)), `Unexpected URL in ${path.relative(ROOT, file)}: ${url}`).toBe(true);
      }
      expect(/telemetry|analytics\.|posthog|mixpanel|sentry/i.test(text.replace(/no telemetry/gi, ""))).toBe(false);
    }
    expect(urls).toBeGreaterThan(0);
  });
});
