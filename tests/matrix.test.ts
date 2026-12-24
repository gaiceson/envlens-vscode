import { describe, expect, it } from "vitest";
import { buildMatrix, discoverEnvFileNames } from "../src/core/matrix";
import { buildMatrixHtml } from "../src/core/matrixHtml";
import { fakeStripeKey } from "./fixtures";

const FILES = [
  { name: ".env", text: "NODE_ENV=development\nPORT=3000\nAPI_URL=https://api.example.com\nSTRIPE_SECRET_KEY=" + fakeStripeKey() + "\n" },
  { name: ".env.local", text: "NODE_ENV=development\nPORT=3000\nSTRIPE_SECRET_KEY=\nLOCAL_ONLY=yes\n" },
  { name: ".env.production", text: "NODE_ENV=production\nPORT=\nAPI_URL=https://api.example.com\nSTRIPE_SECRET_KEY=" + fakeStripeKey() + "\n" },
  { name: ".env.staging", text: null }
];

describe("env file discovery", () => {
  it("orders configured files first and excludes templates/schema", () => {
    const names = discoverEnvFileNames(
      [".env", ".env.local", ".env.example", ".env.schema", ".env.production", ".env.production.example", ".env.staging", ".env.template", "README.md", "foo.env"],
      [".env", ".env.local", ".env.development", ".env.staging", ".env.production"]
    );
    expect(names).toEqual([".env", ".env.local", ".env.staging", ".env.production"]);
  });

  it("appends unconfigured .env.* files alphabetically", () => {
    const names = discoverEnvFileNames([".env.test", ".env", ".env.ci"], [".env"]);
    expect(names).toEqual([".env", ".env.ci", ".env.test"]);
  });
});

describe("matrix build", () => {
  const matrix = buildMatrix(FILES, { generatedAt: "2026-12-24T00:00:00.000Z", schemaSecretKeys: ["STRIPE_SECRET_KEY"] });

  it("tracks files, variables and existing files", () => {
    expect(matrix.files).toEqual([".env", ".env.local", ".env.production", ".env.staging"]);
    expect(matrix.existingFiles).toEqual([".env", ".env.local", ".env.production"]);
    expect(matrix.rows.map((r) => r.key)).toEqual(["NODE_ENV", "PORT", "API_URL", "STRIPE_SECRET_KEY", "LOCAL_ONLY"]);
    expect(matrix.summary.variables).toBe(5);
    expect(matrix.summary.existingFiles).toBe(3);
  });

  it("marks cells set/empty/missing and masks sensitive values", () => {
    const port = matrix.rows.find((r) => r.key === "PORT")!;
    expect(port.cells[".env"].display).toBe("3000");
    expect(port.cells[".env.production"].state).toBe("empty");
    expect(port.cells[".env.production"].display).toBe("(empty)");
    expect(port.cells[".env.staging"].state).toBe("missing");
    expect(port.drift).toBe(true);

    const stripe = matrix.rows.find((r) => r.key === "STRIPE_SECRET_KEY")!;
    expect(stripe.sensitive).toBe(true);
    expect(stripe.cells[".env"].display).not.toContain("TestAbCd");
    expect(stripe.cells[".env"].display.startsWith("sk")).toBe(true);
    expect(stripe.cells[".env.local"].state).toBe("empty");
    expect(stripe.drift).toBe(true);
  });

  it("flags drifted keys and computes per-file stats", () => {
    expect(matrix.driftedKeys).toEqual(expect.arrayContaining(["PORT", "API_URL", "STRIPE_SECRET_KEY", "LOCAL_ONLY"]));
    expect(matrix.driftedKeys).not.toContain("NODE_ENV");
    expect(matrix.summary.perFile[".env"]).toEqual({ set: 4, empty: 0, missing: 1 });
    expect(matrix.summary.perFile[".env.local"]).toEqual({ set: 3, empty: 1, missing: 1 });
    expect(matrix.summary.perFile[".env.staging"]).toEqual({ set: 0, empty: 0, missing: 5 });
  });

  it("does not flag drift when only one env file exists", () => {
    const single = buildMatrix([{ name: ".env", text: "A=1\nB=\n" }]);
    expect(single.driftedKeys).toEqual([]);
    expect(single.rows.every((r) => r.drift === false)).toBe(true);
  });

  it("renders a script-free webview HTML with masked values and drift badges", () => {
    const html = buildMatrixHtml(matrix, { nonce: "testnonce" });
    expect(html).toContain("Content-Security-Policy");
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("testnonce");
    expect(html).not.toContain("<script");
    expect(html).toContain("STRIPE_SECRET_KEY");
    expect(html).not.toContain("TestAbCdEf");
    expect(html).toContain("drift");
    expect(html).toContain("not found");
    expect(html).toContain("— missing");
    expect(html).toContain("(empty)");
    expect(html).toContain("https://api.example.com");
    expect(html).toContain("5</div><div class=\"label\">Variables");
  });

  it("escapes HTML in keys and values", () => {
    const evil = buildMatrix([{ name: ".env", text: 'XSS=<script>alert(1)</script>\n' }]);
    const html = buildMatrixHtml(evil);
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("renders an empty state when there are no variables", () => {
    const html = buildMatrixHtml(buildMatrix([{ name: ".env", text: null }]));
    expect(html).toContain("No environment files with variables were found");
  });
});
