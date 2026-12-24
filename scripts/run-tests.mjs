import { spawnSync } from "node:child_process";
import dns from "node:dns";
import { fileURLToPath } from "node:url";

function localhostResolves() {
  return new Promise((resolve) => {
    dns.lookup("localhost", (error) => resolve(!error));
  });
}

const ok = await localhostResolves();
const env = { ...process.env };
if (!ok) {
  const shim = fileURLToPath(new URL("./localhost-shim.cjs", import.meta.url));
  env.NODE_OPTIONS = `${env.NODE_OPTIONS ? `${env.NODE_OPTIONS} ` : ""}--require ${JSON.stringify(shim)}`;
}

const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const result = spawnSync(npx, ["vitest", "run", ...process.argv.slice(2)], {
  stdio: "inherit",
  env
});
process.exit(result.status ?? 1);
