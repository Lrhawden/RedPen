import { describe, expect, it } from "vitest";
import { boxToRect, dragRect, readinessIssues, paddedRect, toFraction, CROP_PAD_X, CROP_PAD_Y } from "./regions";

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
    expect(readinessIssues("template", qs, new Map([["a", 1]]))).toEqual(["1 question has no answer region"]);
  });
  it("allows template papers when every question has a region", () => {
    expect(readinessIssues("template", qs, new Map([["a", 1], ["b", 2]]))).toEqual([]);
  });
  it("ignores regions in whole-page mode", () => {
    expect(readinessIssues("whole_page", qs, new Map())).toEqual([]);
  });
});
