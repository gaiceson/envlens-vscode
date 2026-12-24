import esbuild from "esbuild";
import process from "node:process";

const watch = process.argv.includes("--watch");

const banner = `/*
EnvLens — .env Sync, Drift Guard & Schema Validator
Built from the TypeScript source in src/ with esbuild. No minification or obfuscation.
No telemetry. Network access: api.gumroad.com (license verification only).
License: MIT (see LICENSE)
*/`;

const extensionOptions = {
  entryPoints: ["src/extension.ts"],
  bundle: true,
  external: ["vscode"],
  format: "cjs",
  platform: "node",
  target: "node18",
  logLevel: "info",
  sourcemap: watch ? "inline" : false,
  minify: false,
  treeShaking: true,
  legalComments: "inline",
  banner: { js: banner },
  outfile: "dist/extension.js"
};

const cliOptions = {
  entryPoints: ["src/cli.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  target: "node18",
  logLevel: "info",
  sourcemap: false,
  minify: false,
  treeShaking: true,
  legalComments: "inline",
  banner: {
    js: `#!/usr/bin/env node\n/*\nEnvLens CI CLI — validates .env files against .env.schema and scans code for missing variables.\nBuilt from src/cli.ts with esbuild. No telemetry. License: MIT\n*/`
  },
  outfile: "dist/envlens-cli.js"
};

if (watch) {
  const ctx = await esbuild.context(extensionOptions);
  await ctx.watch();
} else {
  await esbuild.build(extensionOptions);
  await esbuild.build(cliOptions);
}
