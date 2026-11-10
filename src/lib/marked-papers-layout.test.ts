import { describe, expect, it } from "vitest";
import { BOTTOM, CONTENT_W, CROP_MAX_H, CROP_W, EXTENDED_MAX_H, TOP, fitImage, flowPieces, isExtendedAnswer, needsNewPage } from "./marked-papers-layout";

describe("which answers are extended", () => {
  it("counts a question typed as extended, whatever its marks", () => expect(isExtendedAnswer({ type: "extended", max_marks: 4 })).toBe(true));
  it("counts a question worth six marks or more, whatever its type", () => {
    expect(isExtendedAnswer({ type: "short", max_marks: 6 })).toBe(true);
    expect(isExtendedAnswer({ type: null, max_marks: 9 })).toBe(true);
  });
  it("leaves ordinary questions alone", () => {
    expect(isExtendedAnswer({ type: "short", max_marks: 5 })).toBe(false);
    expect(isExtendedAnswer({ type: "calculation", max_marks: 3 })).toBe(false);
    expect(isExtendedAnswer({ max_marks: 1 })).toBe(false);
  });
});

describe("image size", () => {
  it("gives an extended answer the full content width", () => {
    expect(fitImage(1800, 900, CONTENT_W, EXTENDED_MAX_H)).toEqual({ w: 180, h: 90 });
  });
  it("caps an extended answer at 150 mm high and keeps its shape", () => {
    const z = fitImage(1000, 2000, CONTENT_W, EXTENDED_MAX_H);
    expect(z.h).toBe(150);
    expect(z.w).toBeCloseTo(75, 9);
  });
  it("is more than twice as tall as a short answer's limit for the same tall image", () => {
    expect(fitImage(1000, 2000, CONTENT_W, EXTENDED_MAX_H).h).toBeGreaterThan(2 * fitImage(1000, 2000, CROP_W, CROP_MAX_H).h);
  });
  it("keeps short answers beside the mark box as before", () => {
    expect(fitImage(1540, 385, CROP_W, CROP_MAX_H)).toEqual({ w: 154, h: 38.5 });
    expect(fitImage(1000, 1000, CROP_W, CROP_MAX_H)).toEqual({ w: 70, h: 70 });
  });
  it("gives no size to an image with no pixels", () => expect(fitImage(0, 0, CONTENT_W, EXTENDED_MAX_H)).toEqual({ w: 0, h: 0 }));
});

describe("flowing an extended answer down the page", () => {
  it("stacks pieces that fit without a page break", () => {
    expect(flowPieces([50, 60], 100)).toEqual({ placed: [{ y: 100, newPage: false }, { y: 150, newPage: false }], end: 210 });
  });
  it("continues on the next page when the next piece would pass the bottom", () => {
    const { placed, end } = flowPieces([150, 150], 60);
    expect(placed).toEqual([{ y: 60, newPage: false }, { y: TOP, newPage: true }]);
    expect(end).toBe(TOP + 150);
  });
  it("runs a long transcript over as many pages as it needs", () => {
    const { placed } = flowPieces(Array.from({ length: 150 }, () => 4.6), 200);
    expect(placed.filter((p) => p.newPage)).toHaveLength(3);
    for (const p of placed) expect(p.y + 4.6).toBeLessThanOrEqual(BOTTOM);
  });
  it("never moves a piece that is already at the top of a page", () => {
    expect(flowPieces([400], TOP).placed).toEqual([{ y: TOP, newPage: false }]);
  });
  it("ends where it started when there is nothing to place", () => expect(flowPieces([], 42)).toEqual({ placed: [], end: 42 }));
});

describe("keeping a block whole", () => {
  it("starts a new page when the block would pass the bottom", () => expect(needsNewPage(250, 40)).toBe(true));
  it("stays put when it fits, or when it is already at the top", () => {
    expect(needsNewPage(200, 40)).toBe(false);
    expect(needsNewPage(TOP, 400)).toBe(false);
  });
});
