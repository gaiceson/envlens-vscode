import { describe, expect, it } from "vitest";
import { buildEnvReport, reportToJson, reportToMarkdown, timestampForFile } from "../src/core/report";
import { fakeDbUrl, fakeStripeKey, sampleEnv, sampleExample, sampleSchema } from "./fixtures";

const INPUT = {
  rootName: "demo-app",
  generatedAt: "2026-12-24T01:02:03.000Z",
  files: [
    { name: ".env", text: sampleEnv() + "PORT=99999\n" },
    { name: ".env.example", text: sampleExample() },
    { name: ".env.local", text: "NODE_ENV=development\nREDIS_URL=redis://:pw@cache:6379\n" },
    { name: ".env.production", text: null }
  ],
  schemaText: sampleSchema(),
  usedKeys: [
    { name: "REDIS_URL", files: ["src/cache.ts"] },
    { name: "SENTRY_DSN", files: ["src/app.ts", "src/worker.ts"] }
  ]
};

describe("safe masking report", () => {
  const data = buildEnvReport(INPUT);

  it("summarises files, drift, schema and code usage", () => {
    expect(data.project).toBe("demo-app");
    expect(data.product.name).toBe("EnvLens");
    expect(data.summary.existingFiles).toBe(3);
    expect(data.summary.driftedRows).toBeGreaterThan(0);
    expect(data.schema.present).toBe(true);
    expect(data.schema.rules).toBe(8);
    expect(data.summary.codeUsed).toBe(2);
    // REDIS_URL is declared in .env.local, so only SENTRY_DSN is missing from all env files.
    expect(data.code.missing.map((m) => m.name)).toEqual(["SENTRY_DSN"]);
  });

  it("never includes raw secret values in markdown or JSON", () => {
    const md = reportToMarkdown(data);
    const json = reportToJson(data);
    for (const output of [md, json]) {
      expect(output).not.toContain(fakeStripeKey());
      expect(output).not.toContain("Sup3rS3cretPw");
      expect(output).not.toContain(fakeDbUrl());
      expect(output).not.toContain("redis://:pw@cache");
    }
    expect(md).toContain("postgres://•••@db.internal");
    expect(md).toContain("🔒");
    expect(md).toContain("No raw secret values are included in this report");
    expect(JSON.parse(json).summary.variables).toBe(data.summary.variables);
  });

  it("contains matrix, schema and code sections", () => {
    const md = reportToMarkdown(data);
    expect(md).toContain("# EnvLens Environment Report — demo-app");
    expect(md).toContain("## Environment Matrix (sensitive values masked)");
    expect(md).toContain("## Schema Validation");
    expect(md).toContain("## Variables used in code but missing from all env files");
    expect(md).toContain("`SENTRY_DSN` — src/app.ts, src/worker.ts");
  });

  it("handles a project without schema or code scan", () => {
    const simple = buildEnvReport({ rootName: "x", files: [{ name: ".env", text: "A=1\n" }], generatedAt: "2026-01-01T00:00:00.000Z" });
    const md = reportToMarkdown(simple);
    expect(md).toContain("No `.env.schema` file found");
    expect(md).toContain("Code scan was not run.");
    expect(simple.summary.schemaErrors).toBe(0);
  });

  it("formats file timestamps", () => {
    const stamp = timestampForFile(new Date(2026, 11, 24, 9, 5, 7));
    expect(stamp).toBe("20261224-090507");
  });
});
