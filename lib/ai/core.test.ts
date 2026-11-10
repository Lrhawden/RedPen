import { describe, it, expect } from "vitest";
import { extractJson } from "./json-extract";
import { extractPaperSchema } from "./schemas";
import { nextJobState, isTransientStatus } from "../jobs/retry-policy";
import { mergeGuidance } from "../scheme-merge";

describe("extractJson", () => {
  it("strips code fences", () => expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 }));
  it("finds JSON inside prose", () => expect(extractJson('Here you go: {"a":[1]} thanks')).toEqual({ a: [1] }));
  it("throws on garbage", () => expect(() => extractJson("nope")).toThrow());
});

describe("extractPaperSchema", () => {
  it("clamps negative marks to 0 and coerces numbers", () => {
    const r = extractPaperSchema.parse({ stated_total: "70", questions: [{ number: 1, max_marks: -2, type: "weird" }] });
    expect(r.questions[0]?.max_marks).toBe(0);
    expect(r.questions[0]?.number).toBe("1");
    expect(r.questions[0]?.type).toBe("short");
    expect(r.stated_total).toBe(70);
  });
});

describe("job retry policy", () => {
  it("requeues with attempts² × 30s backoff before the 3rd attempt", () => {
    expect(nextJobState(1, 0)).toEqual({ status: "queued", run_after: new Date(30_000).toISOString() });
    expect(nextJobState(2, 0)).toEqual({ status: "queued", run_after: new Date(120_000).toISOString() });
  });
  it("fails after 3 attempts", () => expect(nextJobState(3).status).toBe("failed"));
  it("treats only 429, 5xx and network errors as transient", () => {
    expect([429, 500, 503, undefined].every(isTransientStatus)).toBe(true);
    expect([400, 401, 402, 403].some(isTransientStatus)).toBe(false);
  });
});

describe("mergeGuidance", () => {
  const pass = (c: string, a: string[]) => ({ concept: c, accept: a, reject: [], keywords: ["Energy"] });
  it("never deletes teacher entries and de-duplicates case-insensitively", () => {
    const r = mergeGuidance(
      { concept: "", accept: ["Teacher wording"], reject: ["vague (no physics)"], keywords: ["energy"] },
      [pass("short", ["teacher WORDING", "A"]), pass("much longer concept", ["a", "B"])],
    );
    expect(r.accept).toEqual(["Teacher wording", "A", "B"]);
    expect(r.reject).toEqual(["vague (no physics)"]);
    expect(r.keywords).toEqual(["energy"]);
    expect(r.concept).toBe("much longer concept");
  });
  it("keeps an existing concept", () => {
    expect(mergeGuidance({ concept: "mine", accept: [], reject: [], keywords: [] }, [pass("longer one here", [])]).concept).toBe("mine");
  });
});
