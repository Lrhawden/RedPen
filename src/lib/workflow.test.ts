import { describe, expect, it } from "vitest";
import { assessmentStage, journeyStage, navGlow, nextField, stageDone } from "./workflow";

const j = (o: Partial<Parameters<typeof journeyStage>[0]> = {}) => journeyStage({ classes: 1, students: 20, papers: 1, readyPapers: 1, assessments: 1, ...o });

describe("journeyStage", () => {
  it("goes class, students, paper, answer key, assessment, then carries on", () => {
    expect(j({ classes: 0, students: 0 })).toBe("class");
    expect(j({ students: 0 })).toBe("students");
    expect(j({ papers: 0, readyPapers: 0 })).toBe("paper");
    expect(j({ readyPapers: 0 })).toBe("answerKey");
    expect(j({ assessments: 0 })).toBe("assessment");
    expect(j()).toBe("carryOn");
  });
  it("counts earlier steps as done", () => {
    expect(stageDone("class", "paper")).toBe(true);
    expect(stageDone("paper", "paper")).toBe(false);
  });
});

describe("navGlow", () => {
  it("glows the next step's page unless the teacher is on it", () => {
    expect(navGlow("paper", "/settings")).toBe("/papers");
    expect(navGlow("paper", "/classes/abc")).toBe("/papers");
    expect(navGlow("paper", "/dashboard")).toBeNull();
    expect(navGlow("paper", "/papers")).toBeNull();
    expect(navGlow("answerKey", "/papers/abc")).toBeNull();
    expect(navGlow("carryOn", "/dashboard")).toBeNull();
    expect(navGlow(null, "/dashboard")).toBeNull();
  });
});

describe("assessmentStage", () => {
  const s = (o: Partial<Parameters<typeof assessmentStage>[0]> = {}) => assessmentStage({ printed: false, batches: [], scripts: [], busy: ["reading", "marking"], sorting: false, ...o });
  it("starts with printing, then the upload once printed", () => {
    expect(s()).toBe("print");
    expect(s({ printed: true })).toBe("scan");
    expect(s({ batches: [{ status: "confirmed" }] })).toBe("scan");
  });
  it("follows the split, marking, flags and feedback", () => {
    expect(s({ batches: [{ status: "awaiting_confirmation" }] })).toBe("split");
    expect(s({ sorting: true })).toBe("split");
    expect(s({ scripts: [{ status: "marking" }] })).toBe("marking");
    expect(s({ scripts: [{ status: "marked", needs_review_count: 2 }] })).toBe("review");
    expect(s({ scripts: [{ status: "marked", needs_review_count: 0 }] })).toBe("feedback");
  });
});

describe("nextField", () => {
  const steps = (name: boolean, year: boolean) => [
    { key: "name" as const, done: name, required: true },
    { key: "year" as const, done: year },
    { key: "reading" as const, done: false },
  ];
  it("glows the first field not filled in", () => {
    expect(nextField(steps(false, false), 0)).toBe("name");
    expect(nextField(steps(true, false), 0)).toBe("year");
  });
  it("moves past optional fields the teacher has left", () => {
    expect(nextField(steps(true, false), 2)).toBe("reading");
    expect(nextField(steps(true, false), 3)).toBeNull();
  });
  it("keeps a required field glowing until it is filled", () => {
    expect(nextField(steps(false, true), 3)).toBe("name");
  });
});
