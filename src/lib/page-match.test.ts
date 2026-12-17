import { describe, expect, it } from "vitest";
import { MATCH_H, MATCH_W, matchPrint, pageOfPrint, printSignature, sideTurned, signatureInk, signatureScore, turnedSignature, upsideDownAgainst, type PaperPageSignature, type Signature } from "./page-match";

/** A page as a grid of cells, each either printed or not: blocks of "text" placed by a seeded generator. */
function page(seed: number, blocks = 14): Signature {
  const sig = new Float32Array(MATCH_W * MATCH_H);
  let s = seed * 9301 + 49297;
  const next = (n: number) => { s = (s * 9301 + 49297) % 233280; return Math.floor((s / 233280) * n); };
  for (let b = 0; b < blocks; b++) {
    const x = 3 + next(MATCH_W - 16), y = 3 + next(MATCH_H - 8), w = 4 + next(10), h = 1 + next(3);
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) sig[yy * MATCH_W + xx] = 0.3;
  }
  return sig;
}
/** The same page as a student left it: handwriting added in the gaps. */
function written(sig: Signature, seed: number): Signature {
  const out = Float32Array.from(sig);
  let s = seed * 7919 + 13;
  const next = (n: number) => { s = (s * 9301 + 49297) % 233280; return Math.floor((s / 233280) * n); };
  for (let b = 0; b < 8; b++) {
    const x = 4 + next(MATCH_W - 14), y = 4 + next(MATCH_H - 8), w = 3 + next(8);
    for (let xx = x; xx < x + w; xx++) out[y * MATCH_W + xx] = Math.min(1, out[y * MATCH_W + xx]! + 0.2);
  }
  return out;
}
/** Moved a cell right and down, as a booklet printed slightly small comes back. */
function shifted(sig: Signature): Signature {
  const out = new Float32Array(sig.length);
  for (let y = 1; y < MATCH_H; y++) for (let x = 1; x < MATCH_W; x++) out[y * MATCH_W + x] = sig[(y - 1) * MATCH_W + (x - 1)]!;
  return out;
}
const paper: PaperPageSignature[] = [1, 2, 3, 4, 5].map((n) => ({ page: n, sig: page(n) }));

describe("print signature", () => {
  it("is the share of dark pixels in each cell, leaving out the page's outer strip", () => {
    const w = 80, h = 112, data = new Uint8ClampedArray(w * h * 4).fill(255);
    // A black block over the top-left quarter, running off the edge of the page.
    for (let y = 0; y < h / 2; y++) for (let x = 0; x < w / 2; x++) { const i = (y * w + x) * 4; data[i] = data[i + 1] = data[i + 2] = 0; }
    const sig = printSignature(data, w, h);
    expect(sig[10 * MATCH_W + 10]).toBe(1);
    expect(sig[40 * MATCH_W + 30]).toBe(0);
    expect(sig[0]).toBe(0);
    expect(signatureInk(sig)).toBeGreaterThan(300);
  });
  it("turns upside down and back", () => {
    const sig = page(1), turned = turnedSignature(sig);
    expect(turned[0]).toBe(sig[sig.length - 1]);
    expect(Array.from(turnedSignature(turned))).toEqual(Array.from(sig));
  });
});

describe("matching a scan to the paper", () => {
  it("scores a page against itself far above another page, written on and shifted or not", () => {
    expect(signatureScore(page(2), page(2))).toBeCloseTo(1);
    expect(signatureScore(shifted(written(page(2), 1)), page(2))).toBeGreaterThan(0.7);
    expect(signatureScore(written(page(2), 1), page(3))).toBeLessThan(0.3);
  });
  it("names the page and says it is the right way up", () => {
    expect(matchPrint(shifted(written(page(3), 5)), paper)).toMatchObject({ turned: false, page: 3 });
  });
  it("sees that a page is upside down, and names it once turned", () => {
    const scan = turnedSignature(written(page(4), 2));
    expect(matchPrint(scan, paper)).toMatchObject({ turned: true, page: 4 });
    expect(pageOfPrint(turnedSignature(scan), paper)).toBe(4);
  });
  it("says nothing about a blank page, or a page that is not from this paper", () => {
    expect(matchPrint(new Float32Array(MATCH_W * MATCH_H), paper)).toMatchObject({ turned: null, page: null });
    expect(matchPrint(written(page(99), 3), paper)).toMatchObject({ turned: null, page: null });
  });
  it("does not name a page that two paper pages match equally", () => {
    const twins: PaperPageSignature[] = [{ page: 1, sig: page(7) }, { page: 2, sig: page(7) }, { page: 3, sig: page(8) }];
    expect(matchPrint(written(page(7), 1), twins)).toMatchObject({ turned: false, page: null });
  });
  it("never offers the paper's own blank pages as a match", () => {
    const withBlank: PaperPageSignature[] = [...paper, { page: 6, sig: new Float32Array(MATCH_W * MATCH_H) }];
    expect(pageOfPrint(written(page(2), 4), withBlank)).toBe(2);
    expect(pageOfPrint(new Float32Array(MATCH_W * MATCH_H), withBlank)).toBeNull();
  });
});

describe("which way up a scanned side is", () => {
  const says = (turned: boolean | null, upright: number, upsideDown: number) => ({ turned, page: null, upright, upsideDown });
  it("is upside down when either half clearly is, since both are on one sheet", () => {
    expect(sideTurned([says(true, 0.2, 0.7), says(null, 0.25, 0.3)])).toBe(true);
    expect(sideTurned([says(null, 0, 0), says(true, 0.15, 0.5)])).toBe(true);
  });
  it("is left alone when its print is upright or says nothing", () => {
    expect(sideTurned([says(false, 0.7, 0.2), says(null, 0.2, 0.25)])).toBe(false);
    expect(sideTurned([says(null, 0, 0), says(null, 0.2, 0.25)])).toBe(false);
    expect(sideTurned([])).toBe(false);
  });
  it("goes with the clearer half when they disagree", () => {
    expect(sideTurned([says(true, 0.2, 0.8), says(false, 0.45, 0.3)])).toBe(true);
    expect(sideTurned([says(true, 0.3, 0.45), says(false, 0.8, 0.2)])).toBe(false);
  });
});

describe("which way up a numbered page is, against its own paper page", () => {
  it("turns a written, shifted page that came through upside down", () => {
    expect(upsideDownAgainst(turnedSignature(shifted(written(page(4), 2))), page(4))).toBe(true);
  });
  it("leaves a page that is the right way up", () => {
    expect(upsideDownAgainst(shifted(written(page(4), 2)), page(4))).toBe(false);
  });
  it("leaves a page whose print says nothing either way", () => {
    expect(upsideDownAgainst(new Float32Array(MATCH_W * MATCH_H), page(4))).toBe(false);
    expect(upsideDownAgainst(turnedSignature(page(4)), new Float32Array(MATCH_W * MATCH_H))).toBe(false);
  });
});
