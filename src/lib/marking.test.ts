import { describe, expect, it } from "vitest";
import { calcCheck, normaliseSubstitution } from "./calcCheck";
import { clampMarks, resolveMarks, reviewReasons, scriptTotals, verdictFor, type Pass, marksDiffer } from "./resolveMarks";

const p = (marks: number, exam_marks = marks, verdict: Pass["verdict"] = "partial"): Pass => ({ marks, exam_marks, verdict, reason: `r${marks}` });

describe("resolveMarks", () => {
  it("unanimous", () => expect(resolveMarks([p(2), p(2), p(2)], "agree")).toMatchObject({ dispute: false, marks: 2, agreement: "unanimous" }));
  it("majority within 1", () => expect(resolveMarks([p(2, 1), p(2, 1), p(1, 1)], "agree")).toMatchObject({ dispute: false, marks: 2, exam_marks: 1, agreement: "majority", reason: "r2" }));
  it("spread 2 → dispute", () => expect(resolveMarks([p(3), p(3), p(1)], "agree")).toEqual({ dispute: true }));
  it("identical marks with an unsure marker are agreement, not a dispute: no referee", () => {
    expect(resolveMarks([p(2), p(2, 2, "unsure"), p(2)], "agree")).toMatchObject({ dispute: false, marks: 2, exam_marks: 2, agreement: "unanimous" });
    expect(resolveMarks([p(0, 0, "unsure"), p(0, 0, "unsure"), p(0, 0, "incorrect")], "unclear")).toMatchObject({ dispute: false, marks: 0, agreement: "unanimous" });
  });
  it("an unsure marker with different marks still goes to the referee", () => {
    expect(resolveMarks([p(2), p(1, 1, "unsure"), p(2)], "agree")).toEqual({ dispute: true });
    expect(resolveMarks([p(2, 2), p(2, 1, "unsure"), p(2, 2)], "agree")).toEqual({ dispute: true });
  });
  it("unreadable → dispute", () => {
    expect(resolveMarks([p(1), p(1), p(1)], "illegible")).toEqual({ dispute: true });
    expect(resolveMarks([p(1), p(1), p(1)], "differ")).toEqual({ dispute: true });
  });
  it("single pass is taken as is", () => expect(resolveMarks([p(3, 2)], "differ")).toMatchObject({ marks: 3, exam_marks: 2, agreement: "single" }));
});

describe("marks and verdicts", () => {
  it("clamps to 0..max and exam ≤ marks", () => {
    expect(clampMarks(7, 9, 4)).toEqual({ marks: 4, exam_marks: 4 });
    expect(clampMarks(-1, 2, 4)).toEqual({ marks: 0, exam_marks: 0 });
    expect(clampMarks(2, 3, 4)).toEqual({ marks: 2, exam_marks: 2 });
  });
  it("recomputes verdicts", () => {
    expect(verdictFor(3, 3, "x")).toBe("correct");
    expect(verdictFor(0, 3, "x")).toBe("incorrect");
    expect(verdictFor(0, 3, " ")).toBe("unattempted");
    expect(verdictFor(1, 3, "x")).toBe("partial");
  });
  it("review reasons", () => {
    expect(reviewReasons({ refereed: true, unsure: false, type: "extended", reading: "unclear", calcFail: true })).toEqual(["markers disagreed", "6-mark question", "unclear handwriting", "calculation doesn't add up"]);
    expect(reviewReasons({ refereed: false, unsure: false, type: "short", reading: "agree", calcFail: false })).toEqual([]);
    expect(reviewReasons({ refereed: false, unsure: false, type: "short", reading: "not_found", calcFail: false })).toEqual(["answer not found"]);
  });
  it("totals use teacher marks and cap exam marks", () => {
    const a = [{ marks: 3, exam_marks: 2, teacher_marks: null, needs_review: true }, { marks: 1, exam_marks: 1, teacher_marks: 0, needs_review: true }];
    expect(scriptTotals(a, "standard")).toEqual({ total_marks: 3, exam_total: 2, needs_review_count: 1 });
    expect(scriptTotals([{ marks: 1, exam_marks: 0, teacher_marks: 2, needs_review: false }], "exam").exam_total).toBe(2);
  });
});

describe("calcCheck", () => {
  it("2000×180 vs 36000 fails", () => expect(calcCheck("2000 × 180", "36000")).toBe("fail"));
  it("0.5×1200×15^2 vs 135 000 passes", () => expect(calcCheck("0.5 x 1200 x 15^2", "135 000")).toBe("pass"));
  it("135 kJ is handled via the unit prefix", () => {
    expect(calcCheck("0.5 x 1200 x 15²", "135 kJ")).toBe("pass");
    expect(calcCheck("0.5 x 1200 x 15²", "13.5 kJ")).toBe("fail");
  });
  it("rounds to stated significant figures", () => expect(calcCheck("10 ÷ 3", "3.3")).toBe("pass"));
  it("standard form", () => expect(normaliseSubstitution("3.0 x 10^-3 × 2")).toBe("3.0*10^-3*2"));
  it("unparseable is na", () => {
    expect(calcCheck("", "5")).toBe("na");
    expect(calcCheck("sqrt(4)", "2")).toBe("na");
  });
});

import { estimateRequests } from "./resolveMarks";
describe("estimateRequests", () => {
  it("thorough: 2 readers per page + 3 markers + referee + feedback", () => expect(estimateRequests("thorough", 4, 10)).toBe(130));
  it("quick: 1 reader per page + 1 marker + feedback", () => expect(estimateRequests("quick", 4, 10)).toBe(60));
});

describe("the 'markers disagreed' flag", () => {
  it("is shown when the markers awarded different marks", () => {
    expect(marksDiffer([{ marks: 1, exam_marks: 1 }, { marks: 0, exam_marks: 0 }, { marks: 1, exam_marks: 1 }])).toBe(true);
    expect(reviewReasons({ refereed: true, marksDiffered: true, unsure: false, type: "short", reading: "agree", calcFail: false })).toEqual(["markers disagreed"]);
  });
  it("is not shown when every marker gave the same mark and the referee was called because one was unsure", () => {
    const passes = [{ marks: 0, exam_marks: 0 }, { marks: 0, exam_marks: 0 }, { marks: 0, exam_marks: 0 }];
    expect(marksDiffer(passes)).toBe(false);
    expect(reviewReasons({ refereed: true, marksDiffered: marksDiffer(passes), unsure: true, type: "multiple_choice", reading: "unclear", calcFail: false })).toEqual(["AI unsure", "unclear handwriting"]);
  });
  it("counts a difference in exam marks alone as a disagreement", () => {
    expect(marksDiffer([{ marks: 2, exam_marks: 2 }, { marks: 2, exam_marks: 1 }])).toBe(true);
  });
  it("treats a missing mark as zero", () => {
    expect(marksDiffer([{ marks: null, exam_marks: null }, { marks: 0, exam_marks: 0 }])).toBe(false);
  });
});
