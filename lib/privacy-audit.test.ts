import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(join(__dirname, p), "utf8");
const serverJobs = readdirSync(join(__dirname, "jobs")).filter((f) => f.endsWith(".server.ts"));

describe("privacy audit", () => {
  it("marking, referee and feedback never load student names", () => {
    const src = read("jobs/mark-script.server.ts");
    expect(src).not.toMatch(/first_name|last_name|from\("students"\)/);
  });
  it("reading loads names only to redact them, never into a prompt", () => {
    const src = read("jobs/read-page.server.ts");
    const prompt = src.slice(src.indexOf("const PROMPT"), src.indexOf("const norm"));
    expect(prompt).not.toMatch(/name\b.*\$\{/);
    expect(src).toMatch(/redact\(/);
    expect(src).not.toMatch(/parts:.*names/);
  });
  it("no server job or AI helper logs content", () => {
    for (const f of [...serverJobs.map((x) => `jobs/${x}`), "ai/call-model.server.ts", "inbound.server.ts", "retention.server.ts"]) {
      const logs = read(f).match(/console\.\w+\(([^)]*)\)/g) ?? [];
      for (const l of logs) expect(l, `${f}: ${l}`).not.toMatch(/transcription|text|image|base64|prompt|parts|content|messages|\bdata\b/i);
    }
  });
});
