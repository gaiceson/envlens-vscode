import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const CLI = path.join(ROOT, "dist/envlens-cli.js");
let dir = "";

function run(args: string[]) {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

beforeAll(() => {
  if (!fs.existsSync(CLI)) {
    throw new Error("dist/envlens-cli.js missing — run `npm run build` before the tests");
  }
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "envlens-cli-"));
  fs.writeFileSync(
    path.join(dir, ".env.schema"),
    "PORT = port required\nAPI_URL = url required\nAPI_KEY = string required secret pattern=/^[a-z_]+$/\n"
  );
  fs.writeFileSync(path.join(dir, ".env.example"), "PORT=\nAPI_URL=\nAPI_KEY=\n");
  fs.writeFileSync(path.join(dir, ".env.bad"), "PORT=abc\nAPI_URL=not-a-url\nAPI_KEY=valid_key\n");
  fs.writeFileSync(path.join(dir, ".env.real"), "PORT=3000\nAPI_URL=https://api.example.com\nAPI_KEY=live_key\n");
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  fs.writeFileSync(path.join(dir, "src/app.ts"), "const p = process.env.PORT;\nconst u = process.env.UNDOCUMENTED_VAR;\n");
  fs.mkdirSync(path.join(dir, "node_modules/pkg"), { recursive: true });
  fs.writeFileSync(path.join(dir, "node_modules/pkg/index.js"), "process.env.IGNORED_IN_NODE_MODULES;\n");
});

afterAll(() => {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // ignore
  }
});

describe("EnvLens CLI", () => {
  it("prints help and version", () => {
    const help = run(["--help"]);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("USAGE");
    const version = run(["--version"]);
    expect(version.status).toBe(0);
    expect(version.stdout.trim()).toBe("1.0.0");
  });

  it("exits 2 on usage errors and missing files", () => {
    expect(run([]).status).toBe(2);
    expect(run(["check"]).status).toBe(2);
    expect(run(["check", "--schema", ".env.schema"]).status).toBe(2);
    expect(run(["check", "--schema", "missing.schema", "--env", ".env.example"]).status).toBe(2);
    expect(run(["check", "--schema", ".env.schema", "--env", "missing.env"]).status).toBe(2);
    expect(run(["bogus"]).status).toBe(2);
  });

  it("passes a template in template mode (empty values allowed)", () => {
    const result = run(["check", "--schema", ".env.schema", "--env", ".env.example"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("template mode: empty values allowed");
    expect(result.stdout).toContain("Result: PASS — 0 error(s), 0 warning(s)");
  });

  it("fails a template with invalid values and reports each error", () => {
    const result = run(["check", "--schema", ".env.schema", "--env", ".env.bad"]);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("[ERROR] .env.bad line 1: \"PORT\" must be a port number");
    expect(result.stdout).toContain("[ERROR] .env.bad line 2: \"API_URL\" must be a valid URL");
    expect(result.stdout).toContain("Result: FAIL");
  });

  it("requires non-empty required values for a real .env file", () => {
    const result = run(["check", "--schema", ".env.schema", "--env", ".env.real"]);
    expect(result.status).toBe(0);
    const emptyApiKey = path.join(dir, "empty.env");
    fs.writeFileSync(emptyApiKey, "PORT=3000\nAPI_URL=https://api.example.com\nAPI_KEY=\n");
    const failed = run(["check", "--schema", ".env.schema", "--env", emptyApiKey]);
    expect(failed.status).toBe(1);
    expect(failed.stdout).toContain('Required variable "API_KEY" is empty');
  });

  it("scans code for variables missing from the env template", () => {
    const result = run(["check", "--schema", ".env.schema", "--env", ".env.example", "--scan-code", "src"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Code scan: src — 2 variable(s) used, 1 not defined");
    expect(result.stdout).toContain("UNDOCUMENTED_VAR");
    expect(result.stdout).not.toContain("IGNORED_IN_NODE_MODULES");
    expect(result.stdout).toContain("0 error(s), 1 warning(s)");

    const strict = run(["check", "--schema", ".env.schema", "--env", ".env.example", "--scan-code", "src", "--strict-warnings"]);
    expect(strict.status).toBe(1);
  });

  it("emits JSON for automation", () => {
    const result = run(["check", "--schema", ".env.schema", "--env", ".env.bad", "--scan-code", ".", "--json"]);
    expect(result.status).toBe(1);
    const json = JSON.parse(result.stdout);
    expect(json.tool).toBe("EnvLens");
    expect(json.ok).toBe(false);
    expect(json.schema.rules).toBe(3);
    expect(json.counts.errors).toBe(2);
    expect(json.code.missing.map((m: { name: string }) => m.name)).toEqual(["UNDOCUMENTED_VAR"]);
    expect(json.code.missing[0].files).toEqual(["src/app.ts"]);
  });

  it("reports schema syntax errors as failures", () => {
    const badSchema = path.join(dir, "bad.schema");
    fs.writeFileSync(badSchema, "1BAD = string\nPORT = weirdtype\n");
    const result = run(["check", "--schema", badSchema, "--env", ".env.example"]);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("Schema line 1");
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("Invalid variable name");
  });

  it("supports --strict to flag undeclared variables", () => {
    const env = path.join(dir, "extra.env");
    fs.writeFileSync(env, "PORT=3000\nAPI_URL=https://api.example.com\nAPI_KEY=abc\nEXTRA_VAR=1\n");
    const normal = run(["check", "--schema", ".env.schema", "--env", env]);
    expect(normal.status).toBe(0);
    const strict = run(["check", "--schema", ".env.schema", "--env", env, "--strict"]);
    expect(strict.status).toBe(0);
    expect(strict.stdout).toContain("EXTRA_VAR");
    expect(strict.stdout).toContain("1 warning(s)");
  });

  it("supports --quiet", () => {
    const result = run(["check", "--schema", ".env.schema", "--env", ".env.example", "--quiet"]);
    expect(result.stdout.trim()).toBe("Result: PASS — 0 error(s), 0 warning(s)");
  });
});
