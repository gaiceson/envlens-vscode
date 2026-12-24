import { describe, expect, it } from "vitest";
import { buildGithubActionsWorkflow } from "../src/core/ciWorkflow";

describe("GitHub Actions workflow generator", () => {
  it("builds a valid workflow that downloads the CLI and validates the env template", () => {
    const yaml = buildGithubActionsWorkflow();
    expect(yaml).toContain("name: EnvLens Schema Check");
    expect(yaml).toContain("on:");
    expect(yaml).toContain("pull_request:");
    expect(yaml).toContain("actions/checkout@v4");
    expect(yaml).toContain("actions/setup-node@v4");
    expect(yaml).toContain('node-version: "20"');
    expect(yaml).toContain("https://raw.githubusercontent.com/gaiceson/envlens-vscode/main/dist/envlens-cli.js");
    expect(yaml).toContain('node "$RUNNER_TEMP/envlens-cli.js" check --schema .env.schema --env .env.example --scan-code .');
    expect(yaml).toContain("permissions:");
    expect(yaml).toContain("contents: read");
  });

  it("honours custom options", () => {
    const yaml = buildGithubActionsWorkflow({
      nodeVersion: "22",
      schemaFile: "config/env.schema",
      envFile: ".env.sample",
      cliUrl: "https://example.com/envlens-cli.js",
      workflowName: "Custom Check"
    });
    expect(yaml).toContain("name: Custom Check");
    expect(yaml).toContain('node-version: "22"');
    expect(yaml).toContain("--schema config/env.schema --env .env.sample");
    expect(yaml).toContain("https://example.com/envlens-cli.js");
  });
});
