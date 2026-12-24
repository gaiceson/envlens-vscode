import { describe, expect, it } from "vitest";
import { compareEnvFiles, summarizeSync } from "../src/core/sync";
import { fakeStripeKey, sampleEnv, sampleExample } from "./fixtures";

describe("sync comparison", () => {
  it("reports missing, undocumented, empty and duplicate keys", () => {
    const env = sampleEnv() + "PORT=4000\n";
    const report = compareEnvFiles(env, sampleExample());
    expect(report.envPresent).toBe(true);
    expect(report.examplePresent).toBe(true);
    expect(report.missingInEnv).toContain("MISSING_IN_ENV");
    expect(report.missingInExample).toContain("UNUSED_LOCAL");
    expect(report.emptyInEnv.map((i) => i.key)).toEqual(["FEATURE_NEW_UI"]);
    expect(report.duplicatesInEnv).toEqual([{ key: "PORT", lines: [2, 10] }]);
    expect(report.inSync).toBe(false);
    expect(summarizeSync(report)).toContain("missing in .env");
  });

  it("is in sync when both files agree", () => {
    const text = "NODE_ENV=development\nPORT=3000\n";
    const report = compareEnvFiles(text, text);
    expect(report.inSync).toBe(true);
    expect(summarizeSync(report)).toContain("in sync");
  });

  it("flags real-looking secrets left in .env.example", () => {
    const example = `STRIPE_SECRET_KEY=${fakeStripeKey()}\nDATABASE_URL=postgres://user:pass@host:5432/db\nAPI_KEY=your-api-key\n`;
    const report = compareEnvFiles("", example);
    expect(report.sensitiveValuesInExample.map((i) => i.key)).toEqual([
      "STRIPE_SECRET_KEY",
      "DATABASE_URL"
    ]);
    expect(report.sensitiveValuesInExample[0].line).toBe(0);
    expect(report.sensitiveValuesInExample[0].keyColumn).toBe(0);
  });

  it("handles a missing .env or missing .env.example", () => {
    const onlyExample = compareEnvFiles(null, "A=1\nB=2\n");
    expect(onlyExample.envPresent).toBe(false);
    expect(onlyExample.missingInEnv).toEqual(["A", "B"]);
    expect(summarizeSync(onlyExample)).toContain(".env not found");

    const onlyEnv = compareEnvFiles("A=1\n", null);
    expect(onlyEnv.examplePresent).toBe(false);
    expect(onlyEnv.missingInExample).toEqual([]);
    expect(summarizeSync(onlyEnv)).toContain(".env.example not found");

    const none = compareEnvFiles(null, null);
    expect(none.inSync).toBe(false);
    expect(summarizeSync(none)).toContain("No .env or .env.example");
  });

  it("reports empty example values as documentation hints", () => {
    const report = compareEnvFiles("API_KEY=value\n", "API_KEY=\n");
    expect(report.emptyInExample).toEqual(["API_KEY"]);
    expect(report.emptyInEnv).toEqual([]);
  });
});
