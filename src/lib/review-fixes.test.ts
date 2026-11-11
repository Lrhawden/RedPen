import { describe, expect, it } from "vitest";
import { effectiveMarks } from "./resolveMarks";
import { BOOKLET_ANSWER_START_MM, BOOKLET_HEADER_MM, bandRows, hasIdentityBand, wholePageBands } from "./answer-images";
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
describe("ordinary pages, not printed by Test-Marking", () => {
  it("are sent whole, so a question number printed at the top of the page is kept", () => {
    const b = wholePageBands(false);
    expect(b.top.from).toBe(0);
    expect(b.bottom.to).toBe(1);
    expect(b.top.to).toBeGreaterThan(b.bottom.from);
  });
  it("a set with no Test-Marking page stamp has no identity band", () => {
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
describe("the pixel rows cut for each half of a page", () => {
  it("never run past the last row of the image, at any page height", () => {
    for (const identity of [true, false]) {
      const bands = wholePageBands(identity);
      for (let height = 1; height <= 6000; height++) {
        for (const band of [bands.top, bands.bottom]) {
          const { y, h } = bandRows(band, height);
          if (y < 0 || h < 1 || y + h > height || !Number.isInteger(y) || !Number.isInteger(h)) throw new Error(`height ${height}: rows ${y}+${h}`);
        }
      }
    }
  });
  it("the height that produced black bottom halves (2667 px) now stays inside the image", () => {
    // 0.44 x 2667 = 1173.48 and round(0.56 x 2667) = 1494: together 0.48 px past the edge.
    expect(bandRows(wholePageBands(false).bottom, 2667)).toEqual({ y: 1173, h: 1494 });
  });
  it("an ordinary page's two halves still cover it completely and overlap", () => {
    const b = wholePageBands(false), top = bandRows(b.top, 2667), bottom = bandRows(b.bottom, 2667);
    expect(top.y).toBe(0);
    expect(bottom.y + bottom.h).toBe(2667);
    expect(top.y + top.h).toBeGreaterThan(bottom.y);
  });
});
