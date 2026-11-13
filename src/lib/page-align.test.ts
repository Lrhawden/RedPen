import { describe, expect, it } from "vitest";
import { estimatePageAlignment, IDENTITY } from "./page-align";

const W = 210, H = 297;
/** A blank "question paper": lines of print and a box. */
function paper(): Uint8Array {
  const g = new Uint8Array(W * H).fill(255);
  for (let row = 20; row < 280; row += 14) for (let x = 20; x < 150 + (row % 3) * 15; x++) { g[row * W + x] = 0; g[(row + 1) * W + x] = 0; }
  for (let y = 120; y < 200; y++) { g[y * W + 30] = 0; g[y * W + 170] = 0; }
  for (let x = 30; x < 171; x++) { g[120 * W + x] = 0; g[199 * W + x] = 0; }
  return g;
}
/** The same paper as scanned: shrunk by s about the centre and moved by (mx, my) cells, plus some handwriting. */
function scanned(src: Uint8Array, s: number, mx: number, my: number): Uint8Array {
  const g = new Uint8Array(W * H).fill(255);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const tx = Math.round((x - mx - W / 2) / s + W / 2), ty = Math.round((y - my - H / 2) / s + H / 2);
    if (tx >= 0 && tx < W && ty >= 0 && ty < H) g[y * W + x] = src[ty * W + tx]!;
  }
  for (let x = 60; x < 120; x += 2) g[150 * W + x] = 30;
  return g;
}

describe("lining a page up with the blank paper", () => {
  it("finds the shrink and shift of a booklet page", () => {
    const a = estimatePageAlignment(scanned(paper(), 0.97, 12, -4), paper(), W, H);
    expect(a.sx).toBeCloseTo(0.97, 1);
    // A point on the paper lands where the scan put it, to within a cell or so.
    const map = (t: number, s: number, d: number) => t * s + d;
    expect(Math.abs(map(0.5, a.sx, a.dx) * W - (0.5 * W + 12))).toBeLessThan(2.5);
    expect(Math.abs(map(0.5, a.sy, a.dy) * H - (0.5 * H - 4))).toBeLessThan(2.5);
  });

  it("leaves a page that already lines up alone", () => {
    const a = estimatePageAlignment(scanned(paper(), 1, 0, 0), paper(), W, H);
    expect(a).toEqual(IDENTITY);
  });

  it("leaves a page with almost no print alone", () => {
    expect(estimatePageAlignment(new Uint8Array(W * H).fill(255), paper(), W, H)).toEqual(IDENTITY);
  });
});
