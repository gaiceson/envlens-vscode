/**
 * Static HTML for the Pro environment matrix webview (no scripts, strict CSP).
 */

import { PRODUCT_NAME, PRODUCT_VERSION } from "../config";
import type { EnvMatrix } from "./matrix";

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildMatrixHtml(
  matrix: EnvMatrix,
  options: { nonce?: string; cspSource?: string } = {}
): string {
  const nonce = options.nonce ?? "envlens";
  const csp = `default-src 'none'; style-src 'nonce-${nonce}'; img-src data:;`;

  const headerCells = matrix.files
    .map((name) => {
      const exists = matrix.existingFiles.includes(name);
      return `<th class="${exists ? "" : "missing-file"}">${escapeHtml(name)}${exists ? "" : " <span class=\"tag\">not found</span>"}</th>`;
    })
    .join("");

  const bodyRows = matrix.rows
    .map((row) => {
      const cells = matrix.files
        .map((name) => {
          const cell = row.cells[name];
          const exists = matrix.existingFiles.includes(name);
          if (!exists) return `<td class="cell missing-file">—</td>`;
          if (cell.state === "missing") return `<td class="cell missing">— missing</td>`;
          if (cell.state === "empty") return `<td class="cell empty">(empty)</td>`;
          return `<td class="cell set">${escapeHtml(cell.display)}</td>`;
        })
        .join("");
      const lock = row.sensitive ? `<span class="lock" title="sensitive value masked">&#128274;</span> ` : "";
      const driftBadge = row.drift ? ` <span class="drift-badge">drift</span>` : "";
      return `<tr class="${row.drift ? "drift" : ""}"><th scope="row" class="key">${lock}${escapeHtml(row.key)}${driftBadge}</th>${cells}</tr>`;
    })
    .join("\n");

  const perFileSummary = matrix.files
    .filter((name) => matrix.existingFiles.includes(name))
    .map((name) => {
      const s = matrix.summary.perFile[name];
      return `<div class="file-card"><div class="file-name">${escapeHtml(name)}</div><div class="file-stats"><span class="ok">${s.set} set</span><span class="warn">${s.empty} empty</span><span class="muted">${s.missing} missing</span></div></div>`;
    })
    .join("");

  const emptyState =
    matrix.rows.length === 0
      ? `<div class="empty-state">No environment files with variables were found in the workspace root.</div>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${PRODUCT_NAME} — Environment Matrix</title>
<style nonce="${nonce}">
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px 28px 40px; background: #0f172a; color: #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Malgun Gothic", sans-serif; font-size: 13px; }
  h1 { font-size: 22px; margin: 0 0 4px; letter-spacing: -0.01em; }
  .sub { color: #94a3b8; margin-bottom: 18px; font-size: 12.5px; }
  .badge { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #064e3b; color: #6ee7b7; border: 1px solid #059669; vertical-align: middle; margin-left: 8px; }
  .cards { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 18px; }
  .stat { background: #111c2e; border: 1px solid #1e3a5f; border-radius: 10px; padding: 12px 16px; min-width: 140px; }
  .stat .num { font-size: 22px; font-weight: 800; color: #38bdf8; }
  .stat .label { color: #94a3b8; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.05em; }
  .stat.drift .num { color: #fbbf24; }
  .file-card { background: #111c2e; border: 1px solid #1e3a5f; border-radius: 10px; padding: 10px 14px; min-width: 170px; }
  .file-name { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 700; color: #e2e8f0; margin-bottom: 4px; }
  .file-stats { display: flex; gap: 10px; font-size: 11.5px; }
  .ok { color: #34d399; } .warn { color: #fbbf24; } .muted { color: #64748b; }
  table { width: 100%; border-collapse: separate; border-spacing: 0; background: #111c2e; border: 1px solid #1e3a5f; border-radius: 12px; overflow: hidden; }
  th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid #1e293b; vertical-align: top; }
  thead th { background: #16233a; color: #93c5fd; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; position: sticky; top: 0; }
  tbody th.key { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 600; color: #f1f5f9; white-space: nowrap; }
  tbody tr:last-child th, tbody tr:last-child td { border-bottom: none; }
  td.cell { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; color: #cbd5e1; word-break: break-all; max-width: 340px; }
  td.set { color: #a7f3d0; }
  td.empty { color: #fbbf24; font-style: italic; }
  td.missing { color: #64748b; }
  .missing-file { color: #475569 !important; }
  tr.drift th.key { box-shadow: inset 3px 0 0 #fbbf24; }
  .drift-badge { font-size: 10px; font-weight: 700; color: #78350f; background: #fbbf24; border-radius: 999px; padding: 1px 7px; margin-left: 6px; text-transform: uppercase; letter-spacing: 0.03em; }
  .tag { font-family: inherit; font-size: 10px; color: #64748b; font-weight: 400; }
  .lock { font-size: 11px; }
  .legend { margin-top: 14px; color: #94a3b8; font-size: 11.5px; display: flex; gap: 18px; flex-wrap: wrap; }
  .legend b { color: #cbd5e1; }
  .empty-state { padding: 28px; text-align: center; color: #94a3b8; }
  footer { margin-top: 18px; color: #64748b; font-size: 11px; }
</style>
</head>
<body>
  <h1>${escapeHtml(PRODUCT_NAME)} Environment Matrix <span class="badge">PRO</span></h1>
  <div class="sub">${matrix.summary.existingFiles} environment file(s) · ${matrix.summary.variables} variable(s) · generated ${escapeHtml(matrix.generatedAt.replace("T", " ").slice(0, 19))} UTC</div>
  <div class="cards">
    <div class="stat"><div class="num">${matrix.summary.variables}</div><div class="label">Variables</div></div>
    <div class="stat"><div class="num">${matrix.summary.existingFiles}</div><div class="label">Env files found</div></div>
    <div class="stat ${matrix.summary.driftedRows > 0 ? "drift" : ""}"><div class="num">${matrix.summary.driftedRows}</div><div class="label">Drifted variables</div></div>
    ${perFileSummary}
  </div>
  ${emptyState}
  ${
    matrix.rows.length > 0
      ? `<table>
    <thead><tr><th>Variable</th>${headerCells}</tr></thead>
    <tbody>
${bodyRows}
    </tbody>
  </table>`
      : ""
  }
  <div class="legend">
    <span><b>— missing</b> not defined in that file</span>
    <span><b>(empty)</b> defined with an empty value</span>
    <span><b>&#128274;</b> sensitive value masked</span>
    <span><b>drift</b> environments disagree</span>
  </div>
  <footer>${escapeHtml(PRODUCT_NAME)} ${escapeHtml(PRODUCT_VERSION)} · sensitive values are masked — no raw secrets are shown or embedded.</footer>
</body>
</html>`;
}
