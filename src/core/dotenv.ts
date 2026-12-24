/**
 * Minimal, dependency-free .env parser.
 * Supports comments, `export KEY=value`, single/double/backtick quoted values,
 * inline comments on unquoted values and escape sequences in double quotes.
 */

export type QuoteStyle = "none" | "single" | "double" | "backtick";

export interface EnvEntry {
  key: string;
  /** Effective value (unquoted, escapes decoded). */
  value: string;
  /** Value as written between quotes (or raw for unquoted). */
  rawValue: string;
  quote: QuoteStyle;
  /** 0-based line index. */
  line: number;
  /** 0-based column of the key in the line. */
  keyColumn: number;
  keyLength: number;
  exportPrefix: boolean;
  lineText: string;
}

export interface EnvDuplicate {
  key: string;
  lines: number[];
}

export interface ParsedEnv {
  entries: EnvEntry[];
  /** Key -> effective entry (the last occurrence wins). */
  map: Map<string, EnvEntry>;
  duplicates: EnvDuplicate[];
  lines: string[];
}

const ENTRY_RE = /^(\s*)(export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;

function decodeDoubleQuoted(inner: string): string {
  return inner.replace(/\\(n|r|t|\\|"|\$|`)/g, (_m, ch: string) => {
    switch (ch) {
      case "n":
        return "\n";
      case "r":
        return "\r";
      case "t":
        return "\t";
      default:
        return ch;
    }
  });
}

function findClosing(text: string, quoteChar: string, start: number): number {
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quoteChar === '"' && ch === "\\") {
      i++;
      continue;
    }
    if (ch === quoteChar) return i;
  }
  return -1;
}

export function parseEnvValue(rest: string): { value: string; rawValue: string; quote: QuoteStyle } {
  if (rest.startsWith('"')) {
    const close = findClosing(rest, '"', 1);
    if (close !== -1) {
      const inner = rest.slice(1, close);
      return { value: decodeDoubleQuoted(inner), rawValue: inner, quote: "double" };
    }
    return { value: rest.slice(1), rawValue: rest.slice(1), quote: "double" };
  }
  if (rest.startsWith("'")) {
    const close = findClosing(rest, "'", 1);
    if (close !== -1) {
      const inner = rest.slice(1, close);
      return { value: inner, rawValue: inner, quote: "single" };
    }
    return { value: rest.slice(1), rawValue: rest.slice(1), quote: "single" };
  }
  if (rest.startsWith("`")) {
    const close = findClosing(rest, "`", 1);
    if (close !== -1) {
      const inner = rest.slice(1, close);
      return { value: inner, rawValue: inner, quote: "backtick" };
    }
    return { value: rest.slice(1), rawValue: rest.slice(1), quote: "backtick" };
  }
  // Unquoted: strip an inline comment introduced by whitespace + '#'.
  let end = rest.length;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "#" && i > 0 && /\s/.test(rest[i - 1])) {
      end = i;
      break;
    }
  }
  const value = rest.slice(0, end).trimEnd();
  return { value, rawValue: value, quote: "none" };
}

export function parseEnv(text: string): ParsedEnv {
  const normalized = text.replace(/^\uFEFF/, "");
  const lines = normalized.split(/\r?\n/);
  const entries: EnvEntry[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = ENTRY_RE.exec(line);
    if (!match) continue;
    const indent = match[1] ?? "";
    const exportPrefix = Boolean(match[2]);
    const key = match[3];
    const rest = match[4] ?? "";
    const keyColumn = indent.length + (match[2] ? match[2].length : 0);
    const parsed = parseEnvValue(rest);
    entries.push({
      key,
      value: parsed.value,
      rawValue: parsed.rawValue,
      quote: parsed.quote,
      line: i,
      keyColumn,
      keyLength: key.length,
      exportPrefix,
      lineText: line
    });
  }

  const map = new Map<string, EnvEntry>();
  const linesByKey = new Map<string, number[]>();
  for (const entry of entries) {
    map.set(entry.key, entry);
    const list = linesByKey.get(entry.key);
    if (list) list.push(entry.line);
    else linesByKey.set(entry.key, [entry.line]);
  }
  const duplicates: EnvDuplicate[] = [];
  for (const [key, lineList] of linesByKey) {
    if (lineList.length > 1) duplicates.push({ key, lines: lineList });
  }

  return { entries, map, duplicates, lines };
}

/** Keys in first-appearance order. */
export function envKeys(parsed: ParsedEnv): string[] {
  return [...parsed.map.keys()];
}

/** Last line index of a text (for end-of-file diagnostics). */
export function lastLineIndex(text: string): number {
  return Math.max(0, text.replace(/^\uFEFF/, "").split(/\r?\n/).length - 1);
}
