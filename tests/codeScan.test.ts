import { describe, expect, it } from "vitest";
import { distinctUsageNames, scanEnvUsages } from "../src/core/codeScan";
import { sampleCode } from "./fixtures";

describe("code usage scanner", () => {
  it("finds process.env, import.meta.env, Deno.env.get, Bun.env, destructuring and Python usages", () => {
    const usages = scanEnvUsages(sampleCode());
    const names = distinctUsageNames(usages);
    expect(names).toEqual([
      "API_URL",
      "PORT",
      "REDIS_URL",
      "VITE_MODE",
      "DENO_API_KEY",
      "BUN_FLAG",
      "DB_HOST",
      "DB_PORT",
      "PY_SECRET"
    ]);
    expect(usages.some((u) => u.name === "COMMENTED_OUT")).toBe(false);
    const api = usages.find((u) => u.name === "API_URL")!;
    expect(api.kind).toBe("process.env");
    expect(api.line).toBe(1);
    expect(api.column).toBe(sampleCode().split("\n")[1].indexOf("API_URL"));
  });

  it("supports bracket access, optional chaining and default values", () => {
    const text = [
      'const a = process.env["BRACKET_A"];',
      "const b = process.env?.OPTIONAL_B;",
      "const c = import.meta.env['VITE_C'];",
      "const { D_KEY: alias, E_KEY = 'not-a-key' } = process.env;",
      ""
    ].join("\n");
    const names = distinctUsageNames(scanEnvUsages(text));
    expect(names).toEqual(["BRACKET_A", "OPTIONAL_B", "VITE_C", "D_KEY", "E_KEY"]);
  });

  it("ignores trailing comments and reserved property names", () => {
    const text = [
      "const x = foo(); // process.env.IN_COMMENT",
      "const len = process.env.length;",
      "if (process.env.NODE_ENV === 'test') {}",
      ""
    ].join("\n");
    const names = distinctUsageNames(scanEnvUsages(text));
    expect(names).toEqual(["NODE_ENV"]);
  });

  it("returns offsets that map to the usage", () => {
    const text = "const v = process.env.MY_VAR;\n";
    const [usage] = scanEnvUsages(text);
    expect(text.slice(usage.start, usage.end)).toBe("MY_VAR");
  });
});
