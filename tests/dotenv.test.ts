import { describe, expect, it } from "vitest";
import { envKeys, lastLineIndex, parseEnv, parseEnvValue } from "../src/core/dotenv";

describe("dotenv parser", () => {
  it("parses comments, export prefix and blank lines", () => {
    const parsed = parseEnv("# comment\nexport API_URL=https://api.example.com\n\nPORT=3000\n");
    expect(envKeys(parsed)).toEqual(["API_URL", "PORT"]);
    expect(parsed.map.get("API_URL")?.value).toBe("https://api.example.com");
    expect(parsed.map.get("API_URL")?.exportPrefix).toBe(true);
    expect(parsed.map.get("PORT")?.line).toBe(3);
    expect(parsed.map.get("PORT")?.keyColumn).toBe(0);
  });

  it("handles quoted values and escapes", () => {
    const parsed = parseEnv('A="hello world"\nB=\'single # not comment\'\nC="line1\\nline2"\nD=`tick`\n');
    expect(parsed.map.get("A")?.value).toBe("hello world");
    expect(parsed.map.get("A")?.quote).toBe("double");
    expect(parsed.map.get("B")?.value).toBe("single # not comment");
    expect(parsed.map.get("C")?.value).toBe("line1\nline2");
    expect(parsed.map.get("D")?.value).toBe("tick");
  });

  it("strips inline comments on unquoted values", () => {
    const parsed = parseEnv("DEBUG=true # enable debug\nURL=https://x.test/#frag\n");
    expect(parsed.map.get("DEBUG")?.value).toBe("true");
    expect(parsed.map.get("URL")?.value).toBe("https://x.test/#frag");
  });

  it("keeps empty values", () => {
    const parsed = parseEnv("EMPTY=\nSPACED=   \n");
    expect(parsed.map.get("EMPTY")?.value).toBe("");
    expect(parsed.map.get("SPACED")?.value).toBe("");
    expect(parsed.map.get("EMPTY")?.quote).toBe("none");
  });

  it("reports duplicates and uses the last value", () => {
    const parsed = parseEnv("PORT=3000\nPORT=4000\n");
    expect(parsed.duplicates).toEqual([{ key: "PORT", lines: [0, 1] }]);
    expect(parsed.map.get("PORT")?.value).toBe("4000");
    expect(parsed.map.get("PORT")?.line).toBe(1);
  });

  it("ignores lines without a valid assignment", () => {
    const parsed = parseEnv("not a line\n123BAD=x\nGOOD=1\n");
    expect(envKeys(parsed)).toEqual(["GOOD"]);
    expect(parseEnvValue("plain").value).toBe("plain");
  });

  it("computes the last line index", () => {
    expect(lastLineIndex("A=1\nB=2")).toBe(1);
    expect(lastLineIndex("A=1\n")).toBe(1);
    expect(lastLineIndex("")).toBe(0);
  });
});
