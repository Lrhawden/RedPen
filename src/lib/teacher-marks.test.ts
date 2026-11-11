import { describe, expect, it } from "vitest";
import jpeg from "jpeg-js";
import { combinePageMarks, isColourScan, isRedInk, markingStyleText, marksDifferALot, removeRedInk } from "./teacher-marks";
import { effectiveMarks } from "./resolveMarks";
import { examMark } from "./analysis";

const px = (...colours: [number, number, number][]) => new Uint8Array(colours.flatMap(([r, g, b]) => [r, g, b, 255]));

describe("separating the teacher's red pen", () => {
  it("knows red pen from black, blue and pencil", () => {
    expect(isRedInk(200, 40, 40)).toBe(true);
    expect(isRedInk(230, 90, 120)).toBe(true);
    expect(isRedInk(30, 30, 30)).toBe(false);
    expect(isRedInk(40, 60, 160)).toBe(false);
    expect(isRedInk(120, 120, 120)).toBe(false);
    expect(isRedInk(255, 250, 245)).toBe(false);
  });

  it("whitens red pixels and leaves the student's ink alone", () => {
    const img = px([200, 30, 30], [20, 20, 20], [40, 60, 160], [250, 250, 250]);
    const count = removeRedInk(img);
    expect(count).toEqual({ red: 1, coloured: 2, total: 4 });
    expect([...img.slice(0, 3)]).toEqual([255, 255, 255]);
    expect([...img.slice(4, 7)]).toEqual([20, 20, 20]);
    expect([...img.slice(8, 11)]).toEqual([40, 60, 160]);
  });

  it("takes a red tick out of a JPEG and keeps the student's writing, as the reader sees it", () => {
    const w = 200, h = 100, data = new Uint8Array(w * h * 4).fill(255);
    const paint = (x0: number, x1: number, y0: number, y1: number, rgb: number[]) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set(rgb, (y * w + x) * 4); };
    paint(10, 90, 40, 60, [20, 20, 30]);
    paint(120, 140, 20, 80, [210, 30, 40]);
    const img = jpeg.decode(jpeg.encode({ data, width: w, height: h }, 85).data, { useTArray: true });
    expect(isColourScan(removeRedInk(img.data))).toBe(true);
    const out = jpeg.decode(jpeg.encode({ data: img.data, width: w, height: h }, 88).data, { useTArray: true });
    const at = (x: number, y: number) => [...out.data.slice((y * w + x) * 4, (y * w + x) * 4 + 3)];
    expect(at(130, 50).every((v) => v > 230)).toBe(true);
    expect(at(50, 50).every((v) => v < 60)).toBe(true);
  });

  it("treats a page with no colour as a black-and-white scan", () => {
    const grey = removeRedInk(px(...Array.from({ length: 5000 }, () => [128, 128, 128] as [number, number, number])));
    expect(isColourScan(grey)).toBe(false);
    const colour = removeRedInk(px([200, 30, 30], ...Array.from({ length: 999 }, () => [255, 255, 255] as [number, number, number])));
    expect(isColourScan(colour)).toBe(true);
  });
});

describe("one question's teacher mark across pages", () => {
  it("takes the mark read on any page over not marked", () => {
    expect(combinePageMarks([{ page: 1, marks: null, status: "not_marked", seen: "" }, { page: 2, marks: 3, status: "read", seen: "3 circled in margin" }], 4))
      .toEqual({ marks: 3, status: "read", seen: "3 circled in margin" });
  });
  it("is unsure when two pages read different marks", () => {
    expect(combinePageMarks([{ page: 1, marks: 2, status: "read", seen: "two ticks" }, { page: 2, marks: 3, status: "read", seen: "3 in margin" }], 4).status).toBe("unsure");
  });
  it("does not trust a mark above the maximum", () => {
    expect(combinePageMarks([{ page: 1, marks: 5, status: "read", seen: "5" }], 4)).toMatchObject({ marks: null, status: "unsure" });
  });
  it("says not marked when no page shows a mark", () => {
    expect(combinePageMarks([{ page: 1, marks: null, status: "not_marked", seen: "" }], 2).status).toBe("not_marked");
  });
});

describe("a large difference between teacher and AI", () => {
  it("needs the whole mark on a one or two mark question", () => {
    expect(marksDifferALot(0, 1, 1)).toBe(true);
    expect(marksDifferALot(1, 2, 2)).toBe(false);
    expect(marksDifferALot(0, 2, 2)).toBe(true);
  });
  it("needs a third of the marks, at least two, on longer questions", () => {
    expect(marksDifferALot(3, 4, 4)).toBe(false);
    expect(marksDifferALot(2, 4, 4)).toBe(true);
    expect(marksDifferALot(3, 5, 6)).toBe(true);
    expect(marksDifferALot(3, 4, 6)).toBe(false);
  });
});

describe("the teacher's mark counts", () => {
  const paperMarked = { marks: 4, exam_marks: 3, teacher_marks: 2, teacher_marks_status: "read" };
  it("at every standard on a teacher-marked script", () => {
    expect(effectiveMarks(paperMarked, "standard")).toEqual({ marks: 2, exam_marks: 2 });
    expect(examMark(paperMarked, "supportive")).toBe(2);
  });
  it("even when it is above the AI's exam mark", () => {
    expect(effectiveMarks({ ...paperMarked, teacher_marks: 4 }, "standard")).toEqual({ marks: 4, exam_marks: 4 });
  });
  it("leaves a review override on an AI-marked script as it was", () => {
    expect(effectiveMarks({ marks: 4, exam_marks: 3, teacher_marks: 4 }, "standard")).toEqual({ marks: 4, exam_marks: 3 });
  });
});

describe("the teacher's marking style in a prompt", () => {
  it("lists the description and corrections, newest first as given", () => {
    const text = markingStyleText("A tick is one mark.", [{ seen: "two ticks, 1 in margin", read_marks: 2, correct_marks: 1, max_marks: 2 }]);
    expect(text).toContain("A tick is one mark.");
    expect(text).toContain("- Seen: two ticks, 1 in margin -> 1 out of 2 (it had been read as 2)");
  });
  it("is empty when there is nothing to say", () => {
    expect(markingStyleText("  ", [])).toBe("");
  });
});
