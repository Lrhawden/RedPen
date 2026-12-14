import { describe, expect, it } from "vitest";
import { assessmentNextStep, dashboardNextStep, paperNextStep } from "./next-step";

const a = (o: Partial<Parameters<typeof assessmentNextStep>[0]> = {}) => assessmentNextStep({ students: 20, batches: [], scripts: [], sorting: false, ...o });

describe("assessmentNextStep", () => {
  it("starts with printing", () => expect(a()).toMatchObject({ image: "print", tab: "scans" }));
  it("asks for students first", () => expect(a({ students: 0 })).toMatchObject({ image: "classList", to: "/classes" }));
  it("sends the teacher to check the split", () => expect(a({ batches: [{ status: "awaiting_confirmation" }] })).toMatchObject({ tab: "scans", action: "Check the split" }));
  it("says sorting is running", () => expect(a({ sorting: true })).toMatchObject({ title: "Sorting the pages" }));
  it("shows marking while any paper is busy, before anything else", () =>
    expect(a({ batches: [{ status: "awaiting_confirmation" }], scripts: [{ status: "marking" }, { status: "marked", needs_review_count: 3 }] })).toMatchObject({ image: "marking", tab: "mark" }));
  it("points to problems", () => expect(a({ scripts: [{ status: "error" }, { status: "marked" }] }).title).toBe("1 paper stopped with a problem"));
  it("points to flagged answers", () => expect(a({ scripts: [{ status: "marked", needs_review_count: 2 }, { status: "marked", needs_review_count: 1 }] })).toMatchObject({ image: "review", title: "Check 3 flagged answers" }));
  it("ends with feedback", () => expect(a({ scripts: [{ status: "reviewed", needs_review_count: 0 }] })).toMatchObject({ image: "feedback", tab: "analysis" }));
});

describe("paperNextStep", () => {
  const p = (o: Partial<Parameters<typeof paperNextStep>[0]> = {}) => paperNextStep({ questions: 10, extracting: false, status: "draft", ready: false, openQueries: 0, ...o });
  it("is quiet while the paper is read", () => { expect(p({ extracting: true })).toBeNull(); expect(p({ questions: 0 })).toBeNull(); });
  it("checks the key, settles queries, then marks ready", () => {
    expect(p()!.title).toBe("Check the answer key");
    expect(p({ openQueries: 2 })!.title).toBe("Settle 2 queries on the answer key");
    expect(p({ ready: true })!.title).toBe("Mark the paper ready");
    expect(p({ ready: true, unchecked: 3 })).toMatchObject({ title: "Check the answer key", body: expect.stringContaining("3 questions still to tick") });
    expect(p({ openQueries: 1, unchecked: 3 })!.title).toBe("Settle 1 query on the answer key");
  });
  it("says what still blocks the button", () => {
    expect(p({ blockers: ["Question 4 has no answer region: draw one on the Answer regions tab"] })).toMatchObject({
      title: "One thing left before it can be marked ready",
      body: "Question 4 has no answer region: draw one on the Answer regions tab.",
    });
    expect(p({ openQueries: 1, blockers: ["x"] })!.title).toBe("Settle 1 query on the answer key");
  });
  it("sends a ready paper to assessments", () => expect(p({ status: "ready" })).toMatchObject({ image: "print", to: "/assessments" }));
});

describe("dashboardNextStep", () => {
  const d = (o: Partial<Parameters<typeof dashboardNextStep>[0]> = {}) => dashboardNextStep({ classes: 1, students: 25, papers: 1, readyPapers: 1, assessments: 1, ...o });
  it("walks the journey in order", () => {
    expect(d({ classes: 0 }).title).toBe("Add your first class");
    expect(d({ students: 0 }).title).toBe("Add students to your class");
    expect(d({ papers: 0 }).image).toBe("addTest");
    expect(d({ readyPapers: 0 }).image).toBe("markScheme");
    expect(d({ assessments: 0 }).image).toBe("print");
    expect(d().image).toBe("feedback");
  });
});
