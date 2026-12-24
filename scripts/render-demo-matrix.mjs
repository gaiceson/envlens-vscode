#!/usr/bin/env node
/**
 * Renders the EnvLens Pro environment matrix webview HTML for a demo project
 * and (optionally) screenshots it with headless Firefox for evidence/demo-matrix.png.
 *
 *   node scripts/render-demo-matrix.mjs
 */
import esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TMP = path.join(ROOT, ".tmp");
const EVIDENCE = path.join(ROOT, "evidence");
fs.mkdirSync(TMP, { recursive: true });
fs.mkdirSync(EVIDENCE, { recursive: true });

const entry = path.join(TMP, "demo-entry.ts");
const outfile = path.join(TMP, "demo-bundle.cjs");
fs.writeFileSync(
  entry,
  `import { buildMatrix } from "../src/core/matrix";\n` +
    `import { buildMatrixHtml } from "../src/core/matrixHtml";\n` +
    `export { buildMatrix, buildMatrixHtml };\n`
);

await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile,
  logLevel: "silent"
});

const { buildMatrix, buildMatrixHtml } = await import(`file://${outfile}?t=${Date.now()}`);

const fakeStripe = ["sk", "_live_", "DemoAbCdEfGhIjKlMnOpQrSt", "0123456789"].join("");
const fakeDb = ["postgres", "://", "app", ":", "DemoPassw0rd", "@db.prod.internal:5432/app"].join("");

const files = [
  {
    name: ".env",
    text: [
      "NODE_ENV=development",
      "PORT=3000",
      "API_URL=https://api.dev.example.com",
      "DATABASE_URL=" + fakeDb,
      "STRIPE_SECRET_KEY=" + fakeStripe,
      "APP_NAME=EnvLens Demo",
      "DEBUG=true",
      "FEATURE_NEW_UI=false"
    ].join("\n")
  },
  {
    name: ".env.local",
    text: [
      "NODE_ENV=development",
      "PORT=3000",
      "API_URL=https://localhost:4000",
      "STRIPE_SECRET_KEY=",
      "APP_NAME=EnvLens Demo",
      "DEBUG=true",
      "FEATURE_NEW_UI=true",
      "LOCAL_TUNNEL_URL=http://localhost:4040"
    ].join("\n")
  },
  {
    name: ".env.development",
    text: ["NODE_ENV=development", "PORT=3000", "API_URL=https://api.dev.example.com", "DEBUG=true"].join("\n")
  },
  {
    name: ".env.staging",
    text: [
      "NODE_ENV=staging",
      "PORT=8080",
      "API_URL=https://api.staging.example.com",
      "DATABASE_URL=" + fakeDb,
      "STRIPE_SECRET_KEY=" + fakeStripe,
      "APP_NAME=EnvLens Demo (staging)",
      "DEBUG=false"
    ].join("\n")
  },
  {
    name: ".env.production",
    text: [
      "NODE_ENV=production",
      "PORT=",
      "API_URL=https://api.example.com",
      "DATABASE_URL=" + fakeDb,
      "STRIPE_SECRET_KEY=" + fakeStripe,
      "APP_NAME=EnvLens Demo",
      "DEBUG=false"
    ].join("\n")
  }
];

const schemaSecretKeys = ["DATABASE_URL", "STRIPE_SECRET_KEY"];
const matrix = buildMatrix(files, { schemaSecretKeys, generatedAt: "2026-12-24T00:15:00.000Z" });
const html = buildMatrixHtml(matrix, { nonce: "demo" });
const htmlPath = path.join(EVIDENCE, "demo-matrix.html");
fs.writeFileSync(htmlPath, html, "utf8");
console.log("wrote", htmlPath, "— files:", matrix.summary.existingFiles, "variables:", matrix.summary.variables, "drifted:", matrix.summary.driftedRows);

const firefox = process.env.FIREFOX_BIN || "/workspace/.local/firefox/firefox";
if (fs.existsSync(firefox) && !process.argv.includes("--no-screenshot")) {
  const out = path.join(EVIDENCE, "demo-matrix.png");
  const result = spawnSync(
    firefox,
    ["--headless", "--no-remote", "--profile", path.join(TMP, "ff-profile"), `--window-size=1360,860`, "--screenshot", out, `file://${htmlPath}`],
    { encoding: "utf8", timeout: 90000, env: { ...process.env, MOZ_HEADLESS: "1", HOME: TMP } }
  );
  if (result.status === 0 && fs.existsSync(out)) {
    console.log("wrote", out, fs.statSync(out).size, "bytes");
  } else {
    console.error("firefox screenshot failed:", result.status, result.stderr?.slice(0, 400));
    process.exitCode = 1;
  }
}
