/**
 * One-click GitHub Actions workflow for CI env validation.
 * Runs the bundled EnvLens CLI against the committed .env.example template.
 */

import { CI_CLI_DOWNLOAD_URL, SCHEMA_FILE_NAME, EXAMPLE_FILE_NAME } from "../config";

export interface CiWorkflowOptions {
  nodeVersion?: string;
  schemaFile?: string;
  envFile?: string;
  cliUrl?: string;
  workflowName?: string;
}

export function buildGithubActionsWorkflow(options: CiWorkflowOptions = {}): string {
  const nodeVersion = options.nodeVersion ?? "20";
  const schemaFile = options.schemaFile ?? SCHEMA_FILE_NAME;
  const envFile = options.envFile ?? EXAMPLE_FILE_NAME;
  const cliUrl = options.cliUrl ?? CI_CLI_DOWNLOAD_URL;
  const workflowName = options.workflowName ?? "EnvLens Schema Check";

  return `name: ${workflowName}

on:
  push:
    branches: ["**"]
  pull_request:

permissions:
  contents: read

jobs:
  envlens:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: "${nodeVersion}"

      - name: Download EnvLens CLI
        run: curl -fsSL -o "$RUNNER_TEMP/envlens-cli.js" "${cliUrl}"

      - name: Validate env template against ${schemaFile}
        run: node "$RUNNER_TEMP/envlens-cli.js" check --schema ${schemaFile} --env ${envFile} --scan-code .
`;
}
