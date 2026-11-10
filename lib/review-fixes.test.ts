import { describe, expect, it } from "vitest";
import { effectiveMarks } from "./resolveMarks";
import { BOOKLET_ANSWER_START_MM, BOOKLET_HEADER_MM, wholePageBands } from "./answer-images";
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