/**
 * Scans source code for environment variable usage:
 *   process.env.NAME / process.env["NAME"] / const { NAME } = process.env
 *   import.meta.env.NAME / import.meta.env["NAME"]
 *   Deno.env.get("NAME") / Bun.env.NAME
 *   os.environ["NAME"] / os.environ.get("NAME") / os.getenv("NAME")
 */

export type EnvAccessKind =
  | "process.env"
  | "process.env.destructure"
  | "import.meta.env"
  | "Deno.env.get"
  | "Bun.env"
  | "os.environ";

export interface EnvUsage {
  name: string;
  kind: EnvAccessKind;
  /** Character offsets of the variable name (or access expression) within the text. */
  start: number;
  end: number;
  line: number;
  column: number;
}

interface LineInfo {
  text: string;
  /** Offset of the start of the line. */
  offset: number;
  /** True if the line is a comment line. */
  comment: boolean;
}

function splitLines(text: string): LineInfo[] {
  const result: LineInfo[] = [];
  let offset = 0;
  const rawLines = text.split("\n");
  for (const raw of rawLines) {
    const lineText = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    const trimmed = lineText.trimStart();
    const comment =
      trimmed.startsWith("//") ||
      trimmed.startsWith("#") ||
      trimmed.startsWith("*") ||
      trimmed.startsWith("/*") ||
      trimmed.startsWith("<!--");
    result.push({ text: lineText, offset, comment });
    offset += raw.length + 1;
  }
  return result;
}

/** Strips // line comments (outside of quotes) so usages in trailing comments are ignored. */
function stripLineComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "'" && !inDouble && !inTemplate) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && !inTemplate) inDouble = !inDouble;
    else if (ch === "`" && !inSingle && !inDouble) inTemplate = !inTemplate;
    else if (ch === "/" && line[i + 1] === "/" && !inSingle && !inDouble && !inTemplate) {
      return line.slice(0, i);
    }
  }
  return line;
}

const IDENT = "[A-Za-z_][A-Za-z0-9_]*";

const ACCESS_PATTERNS: Array<{ kind: EnvAccessKind; regex: RegExp; nameGroup: number }> = [
  {
    kind: "process.env",
    regex: new RegExp(`\\bprocess\\s*\\.\\s*env\\s*\\??\\.\\s*(${IDENT})`, "g"),
    nameGroup: 1
  },
  {
    kind: "process.env",
    regex: new RegExp(`\\bprocess\\s*\\.\\s*env\\s*\\[\\s*["'\`](${IDENT})["'\`]\\s*\\]`, "g"),
    nameGroup: 1
  },
  {
    kind: "import.meta.env",
    regex: new RegExp(`\\bimport\\s*\\.\\s*meta\\s*\\.\\s*env\\s*\\??\\.\\s*(${IDENT})`, "g"),
    nameGroup: 1
  },
  {
    kind: "import.meta.env",
    regex: new RegExp(`\\bimport\\s*\\.\\s*meta\\s*\\.\\s*env\\s*\\[\\s*["'\`](${IDENT})["'\`]\\s*\\]`, "g"),
    nameGroup: 1
  },
  {
    kind: "Deno.env.get",
    regex: new RegExp(`\\bDeno\\s*\\.\\s*env\\s*\\.\\s*get\\s*\\(\\s*["'\`](${IDENT})["'\`]`, "g"),
    nameGroup: 1
  },
  {
    kind: "Bun.env",
    regex: new RegExp(`\\bBun\\s*\\.\\s*env\\s*\\??\\.\\s*(${IDENT})`, "g"),
    nameGroup: 1
  },
  {
    kind: "os.environ",
    regex: new RegExp(`\\bos\\s*\\.\\s*environ\\s*\\.\\s*get\\s*\\(\\s*["'](${IDENT})["']`, "g"),
    nameGroup: 1
  },
  {
    kind: "os.environ",
    regex: new RegExp(`\\bos\\s*\\.\\s*environ\\s*\\[\\s*["'](${IDENT})["']\\s*\\]`, "g"),
    nameGroup: 1
  },
  {
    kind: "os.environ",
    regex: new RegExp(`\\bos\\s*\\.\\s*getenv\\s*\\(\\s*["'](${IDENT})["']`, "g"),
    nameGroup: 1
  },
  {
    kind: "Bun.env",
    regex: new RegExp(`\\bBun\\s*\\.\\s*env\\s*\\[\\s*["'\`](${IDENT})["'\`]\\s*\\]`, "g"),
    nameGroup: 1
  }
];

const DESTRUCTURE_RE = new RegExp(
  `\\b(?:const|let|var)\\s*\\{([^}]*)\\}\\s*=\\s*process\\s*\\.\\s*env\\b`,
  "g"
);

const RESERVED_NAMES = new Set(["length", "toString", "valueOf", "constructor", "hasOwnProperty"]);

export function scanEnvUsages(text: string): EnvUsage[] {
  const usages: EnvUsage[] = [];
  const lines = splitLines(text);

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const info = lines[lineIndex];
    if (info.comment) continue;
    const line = stripLineComment(info.text);
    if (!line) continue;

    for (const pattern of ACCESS_PATTERNS) {
      pattern.regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.regex.exec(line)) !== null) {
        const name = match[pattern.nameGroup];
        if (!name || RESERVED_NAMES.has(name)) continue;
        const groupStart = match.index + match[0].lastIndexOf(name);
        usages.push({
          name,
          kind: pattern.kind,
          start: info.offset + groupStart,
          end: info.offset + groupStart + name.length,
          line: lineIndex,
          column: groupStart
        });
      }
    }

    DESTRUCTURE_RE.lastIndex = 0;
    let destruct: RegExpExecArray | null;
    while ((destruct = DESTRUCTURE_RE.exec(line)) !== null) {
      const body = destruct[1] ?? "";
      const bodyOffset = destruct.index + destruct[0].indexOf("{") + 1;
      // Blank out string default values so words inside quotes are not treated as names.
      const cleanBody = body.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, (m) => " ".repeat(m.length));
      const identRe = new RegExp(`(${IDENT})`, "g");
      let ident: RegExpExecArray | null;
      while ((ident = identRe.exec(cleanBody)) !== null) {
        const name = ident[1];
        if (RESERVED_NAMES.has(name)) continue;
        // Skip identifiers after ":" (they are aliases) when not the key itself.
        const before = cleanBody.slice(0, ident.index);
        if (/:\s*$/.test(before)) continue;
        usages.push({
          name,
          kind: "process.env.destructure",
          start: info.offset + bodyOffset + ident.index,
          end: info.offset + bodyOffset + ident.index + name.length,
          line: lineIndex,
          column: bodyOffset + ident.index
        });
      }
    }
  }

  return usages;
}

/** Distinct variable names in first-usage order. */
export function distinctUsageNames(usages: EnvUsage[]): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const usage of usages) {
    if (!seen.has(usage.name)) {
      seen.add(usage.name);
      names.push(usage.name);
    }
  }
  return names;
}
