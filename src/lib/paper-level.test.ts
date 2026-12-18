import { describe, expect, it } from "vitest";
import { KEY_TERMS_RULE, keyStageOf, paperLevelGuidance, paperLevelLabel, teacherFor } from "./paper-level";

describe("a paper's level", () => {
  it("treats a paper with no key stage as GCSE, as every paper was", () => {
    expect(keyStageOf(null)).toBe("ks4");
    expect(keyStageOf("year 9")).toBe("ks4");
    expect(keyStageOf("ks3")).toBe("ks3");
    expect(teacherFor({})).toBe("an experienced GCSE science teacher");
    expect(teacherFor({ key_stage: "ks3" })).toBe("an experienced key stage 3 science teacher");
  });
  it("is shown as level, tier and reading age", () => {
    expect(paperLevelLabel({})).toBe("GCSE");
    expect(paperLevelLabel({ key_stage: "ks4", tier: "higher", reading_age: 12 })).toBe("GCSE · Higher · reading age 12y");
    expect(paperLevelLabel({ key_stage: "ks3", tier: null, reading_age: "9.5" })).toBe("Key stage 3 · reading age 9y 6m");
  });
  it("tells the writer the key stage and always to keep the key terms", () => {
    const plain = paperLevelGuidance({});
    expect(plain).toContain("LEVEL: GCSE");
    expect(plain).toContain(KEY_TERMS_RULE);
    expect(plain).not.toContain("TIER:");
    expect(plain).not.toContain("READING AGE:");
    expect(paperLevelGuidance({ key_stage: "ks3" })).toContain("not a GCSE paper");
  });
  it("writes differently for Foundation and Higher", () => {
    expect(paperLevelGuidance({ tier: "foundation" })).toContain("Nothing harder than a grade 5 question");
    expect(paperLevelGuidance({ tier: "higher" })).toContain("TIER: Higher");
  });
  it("adds the reading age when the paper has one, in the words the feedback uses", () => {
    const g = paperLevelGuidance({ tier: "foundation", reading_age: 9.5 });
    expect(g).toContain("reading age of 9y 6m");
    expect(g).toContain("no more than 12 words");
  });
});
