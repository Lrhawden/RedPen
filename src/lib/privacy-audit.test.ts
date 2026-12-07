import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(join(__dirname, p), "utf8");
const serverJobs = readdirSync(join(__dirname, "jobs")).filter((f) => f.endsWith(".server.ts"));

describe("privacy audit", () => {
  it("marking, referee and feedback never load student names", () => {
    const src = read("jobs/mark-script.server.ts");
    expect(src).not.toMatch(/first_name|last_name/);
    // The random check of 6-mark answers reads the class's student ids, and nothing else, from students.
    expect(src.replace(/from\("students"\)\.select\("id"\)/g, "")).not.toMatch(/from\("students"\)/);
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

  // Students must not be identifiable to the AI (anonymity.ts): only cleaned images ever reach it.
  const aiModules = [...serverJobs.map((x) => `jobs/${x}`), ...readdirSync(__dirname).filter((f) => f.endsWith(".server.ts"))]
    .filter((f) => /callModel/.test(read(f)) && !f.startsWith("ai/"));
  it("nothing that calls the AI reads an original scan: only answer images and cleaned pages, or the blank paper", () => {
    expect(aiModules.length).toBeGreaterThan(5);
    for (const f of aiModules) expect(read(f), f).not.toMatch(/from\("scans"\)/);
  });
  it("nothing that calls the AI loads a student's name, except reading, which only blanks names out of what it writes", () => {
    for (const f of aiModules.filter((x) => x !== "jobs/read-page.server.ts")) expect(read(f), f).not.toMatch(/first_name|last_name/);
  });
  it("there is no way to send a name or a whole page to the AI to read names or put pages in order", () => {
    for (const f of ["name-read.server.ts", "name-read.functions.ts", "name-strip.browser.ts", "page-order.server.ts", "page-order.functions.ts"]) expect(existsSync(join(__dirname, f)), f).toBe(false);
    expect(read("../routes/_authenticated/settings.tsx")).toMatch(/read_names_with_ai: false/);
  });
  it("confirming the split cleans front pages and never sends a whole-page paper's first page", () => {
    const src = read("split-confirm.browser.ts");
    expect(src).toMatch(/frontPages\(/);
    expect(src).toMatch(/cleanFrontPage\(/);
    expect(src).toMatch(/s\.id === firstPage/);
    expect(src).toMatch(/if \(!front\) r = fittedRegion/);
  });
  it("printed papers carry the student's code, not their name, on every page", () => {
    const src = read("printables.browser.ts");
    const stamps = src.split("\n").filter((l) => /stampPage\(p(age)?,/.test(l));
    expect(stamps.length).toBe(2);
    for (const l of stamps) { expect(l).toMatch(/codeOf\(ctx, s\)/); expect(l).not.toMatch(/fullName/); }
  });
});
