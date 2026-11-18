import { describe, expect, it } from "vitest";
import { fitToInk, FIT_PAD_MM, gapMm, grewToInk, inkBlobs, inkMask, insideAny, MIN_FIT_HEIGHT_MM, ownedBlobs, type Blob } from "./ink-fit";

const W = 100, H = 100;
const grid = (fill = 255) => new Uint8Array(W * H).fill(fill);
const paint = (g: Uint8Array, x0: number, y0: number, x1: number, y1: number, v = 20) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[y * W + x] = v; };

describe("finding the student's ink", () => {
  it("counts writing the blank paper does not have, and not the printed paper", () => {
    const blank = grid(), scan = grid();
    paint(blank, 10, 10, 60, 11); paint(scan, 10, 10, 60, 11); // a printed answer line
    paint(scan, 20, 30, 40, 34); // the student's writing
    const mask = inkMask(scan, blank, W, H);
    expect(mask[10 * W + 30]).toBe(0);
    expect(mask[32 * W + 30]).toBe(1);
  });
  it("tolerates a scan shifted by a cell or two", () => {
    const blank = grid(), scan = grid();
    paint(blank, 10, 50, 60, 51); paint(scan, 10, 52, 60, 53);
    expect(inkMask(scan, blank, W, H).reduce((n, v) => n + v, 0)).toBe(0);
  });
  it("leaves out cells it is told to skip, such as the QR stamp", () => {
    const blank = grid(), scan = grid();
    paint(scan, 85, 2, 98, 15);
    expect(inkMask(scan, blank, W, H, insideAny([{ x: 0.8, y: 0, w: 0.2, h: 0.2 }], W, H)).reduce((n, v) => n + v, 0)).toBe(0);
  });
  it("joins the letters of a word into one blob and drops specks", () => {
    const blank = grid(), scan = grid();
    paint(scan, 20, 30, 23, 34); paint(scan, 25, 30, 28, 34); // two letters close together
    paint(scan, 80, 80, 81, 81); // a speck
    const blobs = inkBlobs(inkMask(scan, blank, W, H), W, H);
    expect(blobs).toHaveLength(1);
    expect(blobs[0]).toMatchObject({ x0: 0.2, y0: 0.3, x1: 0.28, y1: 0.34 });
  });
});

describe("fitting an answer box to its writing", () => {
  const box = { x: 0.1, y: 0.4, w: 0.6, h: 0.2 };
  const blob = (x0: number, y0: number, x1: number, y1: number): Blob => ({ x0, y0, x1, y1, pixels: 50 });

  it("grows to take in writing that ran past the box", () => {
    const fitted = fitToInk(box, [], [blob(0.15, 0.42, 0.5, 0.45), blob(0.15, 0.58, 0.85, 0.64)]);
    expect(fitted.x).toBeCloseTo(box.x);
    expect(fitted.x + fitted.w).toBeCloseTo(0.85 + FIT_PAD_MM / 210);
    expect(fitted.y + fitted.h).toBeCloseTo(0.64 + FIT_PAD_MM / 297);
  });

  it("shrinks in height to the written part but never narrows", () => {
    const fitted = fitToInk(box, [], [blob(0.15, 0.41, 0.3, 0.44)]);
    expect(fitted.w).toBeCloseTo(box.w);
    expect(fitted.h).toBeLessThan(box.h);
    expect(fitted.h * 297).toBeGreaterThanOrEqual(MIN_FIT_HEIGHT_MM - 1e-6);
  });

  it("only grows when told not to shrink, which is how answers are cropped", () => {
    const fitted = fitToInk(box, [], [blob(0.2, 0.45, 0.3, 0.48)], { shrink: false });
    for (const k of ["x", "y", "w", "h"] as const) expect(fitted[k]).toBeCloseTo(box[k]);
  });

  it("leaves a box with no writing as it is", () => {
    expect(fitToInk(box, [], [])).toEqual(box);
  });

  it("knows a box that grew, which is never filed as blank, from one that did not", () => {
    const above = blob(0.2, 0.3, 0.3, 0.33); // ink above the box, nearer to it than to anything else
    expect(grewToInk(box, fitToInk(box, [], [above], { shrink: false }))).toBe(true);
    expect(grewToInk(box, fitToInk(box, [], [blob(0.2, 0.45, 0.3, 0.48)], { shrink: false }))).toBe(false);
    expect(grewToInk(box, fitToInk(box, [], [], { shrink: false }))).toBe(false);
    expect(grewToInk(box, { ...box, w: box.w + 0.01 })).toBe(true);
  });

  it("gives writing to the nearest box, so a neighbour's answer is never taken", () => {
    const next = { x: 0.1, y: 0.7, w: 0.6, h: 0.15 };
    const theirs = blob(0.2, 0.68, 0.4, 0.69); // just above the next box, further from this one
    const mine = blob(0.2, 0.61, 0.4, 0.62);
    expect(ownedBlobs(box, [next], [theirs, mine])).toEqual([mine]);
  });

  it("ignores writing far from every box", () => {
    expect(ownedBlobs(box, [], [blob(0.9, 0.05, 0.95, 0.08)])).toEqual([]);
  });

  it("measures gaps in millimetres", () => {
    expect(gapMm(box, blob(0.15, 0.45, 0.2, 0.5))).toBe(0);
    expect(gapMm(box, blob(0.15, 0.6 + 10 / 297, 0.2, 0.7))).toBeCloseTo(10);
  });
});
