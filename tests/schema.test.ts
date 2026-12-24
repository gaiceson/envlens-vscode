import { describe, expect, it } from "vitest";
import {
  generateSchemaFromEnv,
  parseSchema,
  secretKeysFromSchema,
  validateEnvAgainstSchema
} from "../src/core/schema";
import { fakeDbUrl, fakeStripeKey, sampleEnv, sampleSchema } from "./fixtures";

describe("schema parser", () => {
  it("parses types, modifiers, enums and patterns", () => {
    const parsed = parseSchema(sampleSchema());
    expect(parsed.errors).toEqual([]);
    expect(parsed.rules.map((r) => r.name)).toEqual([
      "NODE_ENV",
      "PORT",
      "API_URL",
      "DATABASE_URL",
      "STRIPE_SECRET_KEY",
      "APP_NAME",
      "DEBUG",
      "FEATURE_NEW_UI"
    ]);
    const nodeEnv = parsed.ruleMap.get("NODE_ENV")!;
    expect(nodeEnv.type).toBe("enum");
    expect(nodeEnv.enumValues).toEqual(["development", "staging", "production"]);
    expect(nodeEnv.required).toBe(true);
    const port = parsed.ruleMap.get("PORT")!;
    expect(port.type).toBe("port");
    expect(port.min).toBe(1);
    expect(port.max).toBe(65535);
    const stripe = parsed.ruleMap.get("STRIPE_SECRET_KEY")!;
    expect(stripe.pattern).toBe("^sk_");
    expect(stripe.secret).toBe(true);
  });

  it("supports slashed patterns containing spaces and inline comments-free lines", () => {
    const parsed = parseSchema('GREETING = string pattern=/^hello world$/i\nMODE = enum=a,b,c\n');
    expect(parsed.errors).toEqual([]);
    expect(parsed.ruleMap.get("GREETING")?.pattern).toBe("^hello world$");
    expect(parsed.ruleMap.get("MODE")?.enumValues).toEqual(["a", "b", "c"]);
  });

  it("reads the @strict directive and reports syntax errors", () => {
    const parsed = parseSchema("# @strict true\nPORT = porty\nBAD NAME = string\nX = number bogus=1\n");
    expect(parsed.strict).toBe(true);
    expect(parsed.errors.length).toBeGreaterThanOrEqual(3);
    expect(parsed.errors[0].line).toBe(1);
  });

  it("handles bare names and invalid name characters", () => {
    const parsed = parseSchema("SIMPLE\n1BAD = string\n");
    expect(parsed.ruleMap.get("SIMPLE")?.type).toBe("string");
    expect(parsed.ruleMap.get("SIMPLE")?.required).toBe(false);
    expect(parsed.errors.some((e) => e.line === 1)).toBe(true);
  });

  it("collects secret keys from a schema", () => {
    const keys = secretKeysFromSchema(sampleSchema());
    expect(keys.has("DATABASE_URL")).toBe(true);
    expect(keys.has("STRIPE_SECRET_KEY")).toBe(true);
    expect(keys.has("PORT")).toBe(false);
  });
});

describe("schema validation", () => {
  it("validates a correct .env", () => {
    const result = validateEnvAgainstSchema(sampleEnv(), sampleSchema(), { allowEmpty: false });
    // FEATURE_NEW_UI is empty but optional -> only invalid enum/type issues should exist for it; DEV is valid.
    const errors = result.issues.filter((i) => i.severity === "error");
    expect(errors).toEqual([]);
  });

  it("reports missing required, empty required, bad type, enum, pattern and range", () => {
    const env = [
      "NODE_ENV=dev",
      "PORT=70000",
      "API_URL=not-a-url",
      "DEBUG=maybe",
      "FEATURE_NEW_UI=true",
      ""
    ].join("\n");
    const schema = [
      "NODE_ENV = enum(development,staging,production) required",
      "PORT = port required min=1 max=65535",
      "API_URL = url required",
      "DATABASE_URL = url required secret",
      "STRIPE_SECRET_KEY = string required secret pattern=/^sk_/",
      "DEBUG = boolean",
      "FEATURE_NEW_UI = boolean required",
      "MISSING_ONE = string required",
      ""
    ].join("\n");
    const result = validateEnvAgainstSchema(env, schema, { allowEmpty: false, sourceLabel: ".env" });
    const byCode = (code: string) => result.issues.filter((i) => i.code === code).map((i) => i.key);
    expect(byCode("invalid-enum")).toContain("NODE_ENV");
    expect(byCode("out-of-range")).toContain("PORT");
    expect(byCode("invalid-type")).toEqual(expect.arrayContaining(["API_URL", "DEBUG"]));
    expect(byCode("missing-required")).toEqual(expect.arrayContaining(["MISSING_ONE", "STRIPE_SECRET_KEY", "DATABASE_URL"]));
    expect(result.counts.errors).toBeGreaterThan(0);
    const portIssue = result.issues.find((i) => i.key === "PORT" && i.code === "out-of-range")!;
    expect(portIssue.line).toBe(1);
    expect(portIssue.message).toContain("in .env");
  });

  it("reports empty required values and pattern mismatches without leaking secrets", () => {
    const env = `API_KEY=\nSTRIPE_SECRET_KEY=${fakeStripeKey().replace("sk_", "pk_")}\n`;
    const schema = `API_KEY = string required\nSTRIPE_SECRET_KEY = string required secret pattern=/^sk_/\n`;
    const result = validateEnvAgainstSchema(env, schema, { allowEmpty: false });
    expect(result.issues.some((i) => i.code === "empty-required" && i.key === "API_KEY")).toBe(true);
    const pattern = result.issues.find((i) => i.code === "pattern-mismatch")!;
    expect(pattern.key).toBe("STRIPE_SECRET_KEY");
    expect(pattern.message).not.toContain("TestAbCd");
  });

  it("allowEmpty mode accepts empty required values (template mode) but still checks values that exist", () => {
    const env = "NODE_ENV=\nPORT=\nAPI_URL=\nDATABASE_URL=\nSTRIPE_SECRET_KEY=\n";
    const schema = "NODE_ENV = enum(development,production) required\nPORT = port required\nAPI_URL = url required\nDATABASE_URL = url required secret\nSTRIPE_SECRET_KEY = string required secret\n";
    const ok = validateEnvAgainstSchema(env, schema, { allowEmpty: true });
    expect(ok.counts.errors).toBe(0);

    const bad = validateEnvAgainstSchema("PORT=abc\n", schema, { allowEmpty: true });
    expect(bad.issues.map((i) => i.code)).toContain("invalid-type");
  });

  it("validates json, email and string length limits", () => {
    const env = 'JSON_VAL={bad\nEMAIL_VAL=nope\nSHORT=ab\n';
    const schema = "JSON_VAL = json\nEMAIL_VAL = email\nSHORT = string min=3\n";
    const result = validateEnvAgainstSchema(env, schema);
    expect(result.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(["invalid-json", "invalid-type", "out-of-range"])
    );
  });

  it("reports undeclared variables when requested or strict", () => {
    const env = "PORT=3000\nUNKNOWN=1\n";
    const schema = "PORT = port\n# @strict false\n";
    expect(validateEnvAgainstSchema(env, schema).issues.some((i) => i.code === "undeclared")).toBe(false);
    const strictResult = validateEnvAgainstSchema(env, schema, { reportUndeclared: true });
    expect(strictResult.issues.some((i) => i.code === "undeclared" && i.key === "UNKNOWN")).toBe(true);

    const strictSchema = "# @strict true\nPORT = port\n";
    expect(validateEnvAgainstSchema(env, strictSchema).issues.some((i) => i.code === "undeclared")).toBe(true);
  });

  it("generates a starter schema from .env guessing types", () => {
    const schema = generateSchemaFromEnv(sampleEnv());
    expect(schema).toContain("NODE_ENV = string required");
    expect(schema).toContain("PORT = number required");
    expect(schema).toContain("API_URL = url required");
    expect(schema).toContain("DATABASE_URL = url required secret");
    expect(schema).toContain("STRIPE_SECRET_KEY = string required secret");
    expect(schema).toContain("DEBUG = boolean required");
  });

  it("validates the generated schema parses cleanly", () => {
    const schema = generateSchemaFromEnv(sampleEnv());
    const parsed = parseSchema(schema);
    expect(parsed.errors).toEqual([]);
    const result = validateEnvAgainstSchema(sampleEnv(), schema, { allowEmpty: false });
    expect(result.parseErrors).toEqual([]);
    expect(result.counts.errors).toBe(0);
    void fakeDbUrl;
  });
});
