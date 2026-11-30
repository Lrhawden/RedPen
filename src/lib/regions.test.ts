import { describe, expect, it } from "vitest";
import { boxToRect, dragRect, readinessIssues, paddedRect, toFraction, CROP_PAD_X, CROP_PAD_Y, MERGE_GAP, mergeQuestionRegions, mergeRects } from "./regions";

describe("boxToRect", () => {
  it("converts [ymin,xmin,ymax,xmax] 0–1000 to fractions", () => {
    expect(boxToRect([100, 200, 400, 900])).toEqual({ x: 0.2, y: 0.1, w: expect.closeTo(0.7), h: expect.closeTo(0.3) });
  });
  it("clamps to the page", () => {
    const r = boxToRect([-50, -10, 1200, 500])!;
    expect(r.x).toBe(0); expect(r.y).toBe(0); expect(r.h).toBe(1); expect(r.w).toBe(0.5);
  });
  it("keeps tick-box sized regions but discards specks", () => {
    expect(boxToRect([0, 0, 25, 20])).not.toBeNull(); // 2.5% x 2% tick box
    expect(boxToRect([0, 0, 10, 10])).toBeNull(); // 0.01% speck
  });
});

describe("padding constants", () => {
  it("are 2.5% of width and 2% of height", () => {
    expect(CROP_PAD_X).toBe(0.025); expect(CROP_PAD_Y).toBe(0.02);
    expect(paddedRect({ x: 0.5, y: 0.5, w: 0.1, h: 0.1 })).toEqual({ x: 0.475, y: 0.48, w: expect.closeTo(0.15), h: expect.closeTo(0.14) });
  });
});

describe("zoom independence", () => {
  it("same visual drag at 50% and 200% zoom stores the same fractions", () => {
    const r = { x: 0.1, y: 0.1, w: 0.3, h: 0.2 };
    const page = 1000;
    const at50 = dragRect(r, "se", toFraction(50 * 0.5, page * 0.5), toFraction(30 * 0.5, page * 0.5));
    const at200 = dragRect(r, "se", toFraction(50 * 2, page * 2), toFraction(30 * 2, page * 2));
    expect(at50).toEqual(at200);
  });
});

describe("readinessIssues", () => {
  const qs = [{ id: "a", mark_scheme: "x", max_marks: 1 }, { id: "b", mark_scheme: "y", max_marks: 2 }];
  it("blocks template papers with a question lacking regions", () => {
    expect(readinessIssues("template", qs, new Map([["a", 1]]))).toEqual(["1 question has no answer region: draw one on the Answer regions tab"]);
  });
  it("names the questions that block it", () => {
    const named = [{ id: "a", number: "1", mark_scheme: "x", max_marks: 1 }, { id: "b", number: "2(a)", mark_scheme: "", max_marks: 1 }, { id: "c", number: "3", mark_scheme: "z", max_marks: 0 }];
    expect(readinessIssues("template", named, new Map([["b", 1]]))).toEqual([
      "Questions 2(a) and 3 need a mark scheme and at least 1 mark (Answer key tab)",
      "Questions 1 and 3 have no answer region: draw one on the Answer regions tab",
    ]);
  });
  it("allows template papers when every question has a region", () => {
    expect(readinessIssues("template", qs, new Map([["a", 1], ["b", 2]]))).toEqual([]);
  });
  it("ignores regions in whole-page mode", () => {
    expect(readinessIssues("whole_page", qs, new Map())).toEqual([]);
  });
});

describe("merging one question's answer regions", () => {
  const r = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
  const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it("merges overlapping regions into their combined bounding box", () => {
    expect(mergeRects([r(0.1, 0.1, 0.5, 0.1), r(0.3, 0.15, 0.5, 0.1)])).toEqual([{ x: 0.1, y: 0.1, w: expect.closeTo(0.7, 9), h: expect.closeTo(0.15, 9) }]);
  });
  it("merges regions that touch", () => {
    expect(mergeRects([r(0.1, 0.1, 0.8, 0.1), r(0.1, 0.2, 0.8, 0.1)])).toHaveLength(1);
  });
  it("merges regions within 2% of the page of each other, and not ones further apart", () => {
    expect(MERGE_GAP).toBe(0.02);
    expect(mergeRects([r(0.1, 0.1, 0.8, 0.1), r(0.1, 0.219, 0.8, 0.1)])).toHaveLength(1);
    expect(mergeRects([r(0.1, 0.1, 0.8, 0.1), r(0.1, 0.23, 0.8, 0.1)])).toHaveLength(2);
  });
  it("does not merge regions level with each other but far apart across the page", () => {
    expect(mergeRects([r(0.05, 0.1, 0.2, 0.1), r(0.7, 0.1, 0.2, 0.1)])).toHaveLength(2);
  });
  it("keeps merging when a merged box reaches a third region", () => {
    const out = mergeRects([r(0.1, 0.1, 0.3, 0.05), r(0.1, 0.4, 0.3, 0.05), r(0.1, 0.14, 0.3, 0.27)]);
    expect(out).toEqual([{ x: 0.1, y: 0.1, w: expect.closeTo(0.3, 9), h: expect.closeTo(0.35, 9) }]);
  });
  it("never returns regions that overlap, whatever it is given", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let trial = 0; trial < 200; trial++) {
      const input = Array.from({ length: 2 + Math.floor(rnd() * 6) }, () => r(rnd() * 0.7, rnd() * 0.7, 0.02 + rnd() * 0.28, 0.02 + rnd() * 0.28));
      const out = mergeRects(input);
      for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) expect(overlaps(out[i]!, out[j]!)).toBe(false);
      for (const a of input) expect(out.some((b) => a.x >= b.x - 1e-9 && a.y >= b.y - 1e-9 && a.x + a.w <= b.x + b.w + 1e-9 && a.y + a.h <= b.y + b.h + 1e-9)).toBe(true);
    }
  });
  it("leaves a single region, and well-separated regions, exactly as they were", () => {
    expect(mergeRects([r(0.1, 0.1, 0.5, 0.1)])).toEqual([r(0.1, 0.1, 0.5, 0.1)]);
    expect(mergeRects([r(0.1, 0.6, 0.5, 0.1), r(0.1, 0.1, 0.5, 0.1)])).toEqual([r(0.1, 0.1, 0.5, 0.1), r(0.1, 0.6, 0.5, 0.1)]);
  });
  it("only merges regions of the same question on the same page", () => {
    const region = (id: string, question_id: string, page_number: number, y: number) => ({ id, question_id, page_number, source: "teacher", x: 0.1, y, w: 0.8, h: 0.1 });
    const out = mergeQuestionRegions([region("a", "q1", 1, 0.1), region("b", "q1", 1, 0.15), region("c", "q2", 1, 0.12), region("d", "q1", 2, 0.12)]);
    expect(out.map((x) => [x.id, x.question_id, x.page_number])).toEqual([["a", "q1", 1], ["c", "q2", 1], ["d", "q1", 2]]);
    expect(out[0]).toMatchObject({ y: 0.1, h: expect.closeTo(0.15, 9), source: "teacher" });
  });
});


describe("tick-box image", () => {
  it("stretches the boxes' region across the page so the options' wording is in it", async () => {
    const { tickBoxRect, TICK_BOX_MARGIN } = await import("./regions");
    // Boxes down the right-hand side, wording to their left.
    const r = tickBoxRect({ x: 0.6, y: 0.3, w: 0.08, h: 0.12 });
    expect(r.x).toBeCloseTo(TICK_BOX_MARGIN);
    expect(r.x + r.w).toBeCloseTo(1 - TICK_BOX_MARGIN);
    expect(r.y).toBe(0.3);
    expect(r.h).toBe(0.12);
  });
  it("never narrows a region that already reaches the edge", async () => {
    const { tickBoxRect } = await import("./regions");
    const r = tickBoxRect({ x: 0.01, y: 0.3, w: 0.98, h: 0.1 });
    expect(r.x).toBeCloseTo(0.01);
    expect(r.x + r.w).toBeCloseTo(0.99);
  });
});
