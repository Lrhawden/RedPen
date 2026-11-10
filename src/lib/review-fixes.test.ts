import { describe, expect, it } from "vitest";
import { effectiveMarks } from "./resolveMarks";
import { BOOKLET_ANSWER_START_MM, BOOKLET_HEADER_MM, hasIdentityBand, wholePageBands } from "./answer-images";
describe("teacher-effective feedback marks", () => {
  it("exam rigour uses teacher's full mark rather than AI mark", () => expect(effectiveMarks({ marks: 1, exam_marks: 1, teacher_marks: 3 }, "exam")).toEqual({ marks: 3, exam_marks: 3 }));
  it("non-exam rigour caps the exam mark at the lowered teacher mark", () => expect(effectiveMarks({ marks: 3, exam_marks: 3, teacher_marks: 1 }, "supportive")).toEqual({ marks: 1, exam_marks: 1 }));
  it("non-exam rigour does not raise AI exam marks with a generous teacher mark", () => expect(effectiveMarks({ marks: 2, exam_marks: 1, teacher_marks: 3 }, "supportive")).toEqual({ marks: 3, exam_marks: 1 }));
});
describe("booklet identity exclusions", () => {
  it("removes the 35 mm identity header without removing the first answer at 40 mm", () => {
    expect(BOOKLET_HEADER_MM).toBe(35);
    expect(BOOKLET_ANSWER_START_MM).toBe(40);
    expect(wholePageBands().top.from).toBe(35 / 297);
    expect(wholePageBands().top.from).toBeLessThan(40 / 297);
  });
  it("also excludes bottom-corner names and preserves overlap", () => {
    const b = wholePageBands();
    expect(b.bottom.to).toBe(262 / 297);
    expect(b.top.to).toBeGreaterThan(b.bottom.from);
  });
});
describe("ordinary pages, not printed by ScanMark", () => {
  it("are sent whole, so a question number printed at the top of the page is kept", () => {
    const b = wholePageBands(false);
    expect(b.top.from).toBe(0);
    expect(b.bottom.to).toBe(1);
    expect(b.top.to).toBeGreaterThan(b.bottom.from);
  });
  it("a set with no ScanMark page stamp has no identity band", () => {
    expect(hasIdentityBand(["answer", "answer"])).toBe(false);
    expect(hasIdentityBand([])).toBe(false);
  });
  it("a cover sheet followed by ordinary pages has no identity band on those pages", () => {
    expect(hasIdentityBand(["answer", "answer", "blank"])).toBe(false);
  });
  it("one readable stamp marks the whole set, so a page whose stamp failed to scan is still trimmed", () => {
    expect(hasIdentityBand(["personalised", "answer", "personalised"])).toBe(true);
  });
});
