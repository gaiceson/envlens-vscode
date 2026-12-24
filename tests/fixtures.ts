/** Synthetic test values are assembled at runtime so the repository contains no token-shaped literals. */

export function fakeStripeKey(): string {
  return ["sk", "_live_", "TestAbCdEfGhIjKlMnOpQrStUv", "0123456789"].join("");
}

export function fakeDbUrl(): string {
  return ["postgres", "://", "app", ":", "Sup3rS3cretPw", "@db.internal:5432/app"].join("");
}

export function sampleEnv(): string {
  return [
    "# Application settings",
    "NODE_ENV=development",
    "PORT=3000",
    "API_URL=https://api.example.com",
    `DATABASE_URL=${fakeDbUrl()}`,
    `STRIPE_SECRET_KEY=${fakeStripeKey()}`,
    'APP_NAME="My App"',
    "DEBUG=true",
    "FEATURE_NEW_UI=",
    "UNUSED_LOCAL=hello",
    ""
  ].join("\n");
}

export function sampleExample(): string {
  return [
    "NODE_ENV=development",
    "PORT=3000",
    "API_URL=https://api.example.com",
    "DATABASE_URL=",
    "STRIPE_SECRET_KEY=",
    "APP_NAME=",
    "DEBUG=true",
    "FEATURE_NEW_UI=true",
    "MISSING_IN_ENV=foo",
    ""
  ].join("\n");
}

export function sampleSchema(): string {
  return [
    "# EnvLens schema",
    "# @strict false",
    "NODE_ENV = enum(development,staging,production) required",
    "PORT = port required min=1 max=65535",
    "API_URL = url required",
    "DATABASE_URL = url required secret",
    "STRIPE_SECRET_KEY = string required secret pattern=/^sk_/",
    "APP_NAME = string required",
    "DEBUG = boolean",
    "FEATURE_NEW_UI = boolean",
    ""
  ].join("\n");
}

export function sampleCode(): string {
  return [
    "// process.env.COMMENTED_OUT should be ignored",
    "const apiUrl = process.env.API_URL;",
    "const port = process.env['PORT'];",
    "const redis = process.env.REDIS_URL;",
    "const mode = import.meta.env.VITE_MODE;",
    "const denoKey = Deno.env.get('DENO_API_KEY');",
    "const bunFlag = Bun.env.BUN_FLAG;",
    "const { DB_HOST, DB_PORT = '5432' } = process.env;",
    "const py = os.environ.get('PY_SECRET');",
    ""
  ].join("\n");
}
