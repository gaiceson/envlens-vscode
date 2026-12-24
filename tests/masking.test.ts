import { describe, expect, it } from "vitest";
import {
  isSensitiveKey,
  looksLikePlaceholder,
  maskSecretString,
  maskUrlCredentials,
  maskValue,
  shouldStripExampleValue,
  valueLooksSensitive
} from "../src/core/masking";
import { fakeDbUrl, fakeStripeKey } from "./fixtures";

describe("masking — key sensitivity", () => {
  it("flags secret-like key names", () => {
    for (const key of [
      "STRIPE_SECRET_KEY",
      "DATABASE_URL",
      "API_TOKEN",
      "PASSWORD",
      "JWT_SECRET",
      "AWS_ACCESS_KEY_ID",
      "PRIVATE_KEY",
      "SENTRY_DSN",
      "WEBHOOK_SECRET",
      "DB_PASSWORD"
    ]) {
      expect(isSensitiveKey(key), key).toBe(true);
    }
  });

  it("leaves ordinary configuration keys alone", () => {
    for (const key of ["NODE_ENV", "PORT", "API_URL", "APP_NAME", "DEBUG", "LOG_LEVEL", "TIMEZONE"]) {
      expect(isSensitiveKey(key), key).toBe(false);
    }
  });
});

describe("masking — value heuristics", () => {
  it("detects credential URLs, provider tokens and long tokens", () => {
    expect(valueLooksSensitive(fakeDbUrl())).toBe(true);
    expect(valueLooksSensitive(fakeStripeKey())).toBe(true);
    expect(valueLooksSensitive("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc")).toBe(true);
    expect(valueLooksSensitive("https://api.example.com")).toBe(false);
    expect(valueLooksSensitive("development")).toBe(false);
    expect(valueLooksSensitive("")).toBe(false);
  });

  it("recognises placeholders", () => {
    for (const value of ["", "your-api-key", "<token>", "changeme", "example-value", "${API_KEY}", "xxx", "..."]) {
      expect(looksLikePlaceholder(value), value).toBe(true);
    }
    expect(looksLikePlaceholder(fakeStripeKey())).toBe(false);
    expect(looksLikePlaceholder(fakeDbUrl())).toBe(false);
  });
});

describe("masking — output", () => {
  it("masks URL userinfo while keeping the host readable", () => {
    expect(maskUrlCredentials(fakeDbUrl())).toBe("postgres://•••@db.internal:5432/app");
    expect(maskUrlCredentials("https://api.example.com")).toBe("https://api.example.com");
  });

  it("masks secret strings with first/last characters only", () => {
    const key = fakeStripeKey();
    const masked = maskSecretString(key);
    expect(masked.startsWith("sk")).toBe(true);
    expect(masked).not.toContain("TestAbCdEf");
    expect(masked).toContain(`(${key.length} chars)`);
    expect(maskSecretString("abc")).toBe("••••••");
    expect(maskSecretString("")).toBe("");
  });

  it("masks sensitive values and keeps ordinary ones", () => {
    expect(maskValue(fakeStripeKey(), "STRIPE_SECRET_KEY")).not.toContain("TestAbCd");
    expect(maskValue(fakeDbUrl(), "DATABASE_URL")).toBe("postgres://•••@db.internal:5432/app");
    expect(maskValue("development", "NODE_ENV")).toBe("development");
    expect(maskValue(fakeStripeKey(), "SOME_FLAG", true)).not.toContain("TestAbCd");
    expect(maskValue("", "STRIPE_SECRET_KEY")).toBe("");
  });

  it("decides which .env values to strip from .env.example", () => {
    expect(shouldStripExampleValue("STRIPE_SECRET_KEY", fakeStripeKey())).toBe(true);
    expect(shouldStripExampleValue("NODE_ENV", "development")).toBe(false);
    expect(shouldStripExampleValue("API_KEY", "your-api-key")).toBe(false);
    expect(shouldStripExampleValue("CUSTOM", "s3cr3tFromSchema", true)).toBe(true);
    expect(shouldStripExampleValue("API_URL", "https://api.example.com")).toBe(false);
    expect(shouldStripExampleValue("EMPTY", "")).toBe(false);
  });
});
