import { describe, expect, it } from "vitest";
import { turnedImagePath, turnedPageInfo } from "./scan-analysis";

describe("turning a stored page upside down", () => {
  it("moves the QR corners and box with the page and keeps the rest", () => {
    const info = { payload: null, blank: false, corners: { tl: { x: 10, y: 20 }, tr: { x: 30, y: 20 }, br: { x: 30, y: 40 }, bl: { x: 10, y: 40 } }, box: { x: 0.1, y: 0.2, w: 0.3, h: 0.1 }, match: 4 };
    const out = turnedPageInfo(info, 100, 200)!;
    expect(out.corners!.tl).toEqual({ x: 90, y: 180 });
    expect(out.corners!.br).toEqual({ x: 70, y: 160 });
    expect(out.box!.x).toBeCloseTo(0.6);
    expect(out.box!.y).toBeCloseTo(0.7);
    expect(out.box!.w).toBeCloseTo(0.3);
    expect(out.match).toBe(4);
    const back = turnedPageInfo(out, 100, 200)!;
    expect(back.corners).toEqual(info.corners);
    expect(back.box!.x).toBeCloseTo(0.1);
    expect(back.box!.y).toBeCloseTo(0.2);
  });
  it("moves the QR corners and box with a quarter turn either way", () => {
    const info = { corners: { tl: { x: 10, y: 20 }, tr: { x: 30, y: 20 }, br: { x: 30, y: 40 }, bl: { x: 10, y: 40 } }, box: { x: 0.1, y: 0.2, w: 0.3, h: 0.1 } };
    // A 100 × 200 page turned right becomes 200 × 100: its top-left corner goes to the top right.
    const right = turnedPageInfo(info, 100, 200, 90)!;
    expect(right.corners!.tl).toEqual({ x: 180, y: 10 });
    expect(right.box!.x).toBeCloseTo(0.7);
    expect(right.box!.y).toBeCloseTo(0.1);
    expect(right.box!.w).toBeCloseTo(0.1);
    expect(right.box!.h).toBeCloseTo(0.3);
    const back = turnedPageInfo(right, 200, 100, 270)!;
    expect(back.corners).toEqual(info.corners);
    expect(back.box!.x).toBeCloseTo(0.1);
    expect(back.box!.y).toBeCloseTo(0.2);
  });
  it("leaves a page with no scan facts alone", () => {
    expect(turnedPageInfo(null, 100, 200)).toBeNull();
    expect(turnedPageInfo({ corners: null, box: null }, 100, 200)).toEqual({ corners: null, box: null });
  });
  it("gives the turned image a new name each time, not a growing one", () => {
    expect(turnedImagePath("t/a/b/pages/3.jpg", 111)).toBe("t/a/b/pages/3-t111.jpg");
    expect(turnedImagePath("t/a/b/pages/3-t111.jpg", 222)).toBe("t/a/b/pages/3-t222.jpg");
    expect(turnedImagePath("t/a/b/pages/3-right.jpg", 5)).toBe("t/a/b/pages/3-right-t5.jpg");
  });
});
