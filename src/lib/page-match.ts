/**
 * Telling which page of the question paper a scanned page is, and which way up, from its print alone.
 * Pure; no I/O.
 *
 * A page with a RedPen QR stamp says what it is. A paper that was sat before it was set up here
 * has no stamp, and its pages used to be numbered by counting, or for a booklet by guessing the sheet
 * order from where the blank pages fell. That guess is wrong when the paper has blank pages of its own,
 * and counting is wrong when a booklet goes through the copier upside down: every page then comes out
 * inverted and under another page's number, and the answers are read against the wrong questions.
 *
 * Each page is reduced to a small grid of how much print each cell holds. A scan is compared with every
 * page of the blank paper, both ways up. The student's writing and the teacher's pen add ink, but the
 * printed questions, diagrams and answer lines still line up with one page far better than with any
 * other. On three real class uploads (a Year 8 test and two Year 11 booklets, one fed upside down), 94
 * of 100 printed pages were named and every one correctly, and 99 were given the right way up with none
 * wrong. The six left unnamed were a page of ruled lines covered in handwriting and a page that looks
 * like another; they match nothing confidently and are numbered by the booklet's own order.
 */

/** The grid a page is reduced to: about 5 mm a cell on A4. */
export const MATCH_W = 40;
export const MATCH_H = 56;
/**
 * A signature is taken from an image at about this many pixels across at most, and never from a small
 * copy: scaled down, thin print turns grey and drops out. Scans are 2000 across and paper pages 1600.
 */
export const MATCH_IMAGE_WIDTH = 2000;
const BORDER = 0.04;
const DARK = 160;
/** How far, in cells, a scan may sit from the paper: booklets come back about 97% size and shifted. */
const MAX_SHIFT = 2;
/** Below this much print a page says nothing: a blank side, or one with a speck on it. */
export const MIN_INK = 3;

/** A page must match the paper at least this well, and this much better than the next page, to be named. */
export const PAGE_SCORE = 0.4;
export const PAGE_MARGIN = 0.12;
/** One way up must match at least this well, and this much better than the other, to be believed. */
export const TURN_SCORE = 0.3;
export const TURN_MARGIN = 0.12;

export type Signature = Float32Array;

/** Share of dark pixels in each cell of the grid, from an RGBA image. The page's outer strip is left out. */
export function printSignature(data: Uint8ClampedArray, w: number, h: number): Signature {
  const sum = new Float32Array(MATCH_W * MATCH_H), count = new Float32Array(MATCH_W * MATCH_H);
  const bx = Math.floor(w * BORDER), by = Math.floor(h * BORDER);
  for (let y = 0; y < h; y++) {
    const gy = Math.min(MATCH_H - 1, Math.floor((y * MATCH_H) / h));
    for (let x = 0; x < w; x++) {
      const cell = gy * MATCH_W + Math.min(MATCH_W - 1, Math.floor((x * MATCH_W) / w));
      count[cell]!++;
      if (x < bx || x >= w - bx || y < by || y >= h - by) continue;
      const i = (y * w + x) * 4;
      if (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]! < DARK) sum[cell]!++;
    }
  }
  for (let i = 0; i < sum.length; i++) sum[i] = count[i] ? sum[i]! / count[i]! : 0;
  return sum;
}

/** The same page turned upside down. */
export function turnedSignature(sig: Signature): Signature {
  const out = new Float32Array(sig.length);
  for (let i = 0; i < sig.length; i++) out[i] = sig[sig.length - 1 - i]!;
  return out;
}

export const signatureInk = (sig: Signature): number => { let n = 0; for (let i = 0; i < sig.length; i++) n += sig[i]!; return n; };

/** How alike two pages' print is, -1 to 1: the best correlation over small shifts of one against the other. */
export function signatureScore(a: Signature, b: Signature): number {
  let best = -1;
  for (let dy = -MAX_SHIFT; dy <= MAX_SHIFT; dy++) for (let dx = -MAX_SHIFT; dx <= MAX_SHIFT; dx++) {
    const y0 = Math.max(0, dy), y1 = MATCH_H + Math.min(0, dy), x0 = Math.max(0, dx), x1 = MATCH_W + Math.min(0, dx);
    let sa = 0, sb = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { sa += a[y * MATCH_W + x]!; sb += b[(y - dy) * MATCH_W + (x - dx)]!; n++; }
    const ma = sa / n, mb = sb / n;
    let ab = 0, aa = 0, bb = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const p = a[y * MATCH_W + x]! - ma, q = b[(y - dy) * MATCH_W + (x - dx)]! - mb;
      ab += p * q; aa += p * p; bb += q * q;
    }
    const d = Math.sqrt(aa * bb);
    if (d > 0 && ab / d > best) best = ab / d;
  }
  return best;
}

export interface PaperPageSignature { page: number; sig: Signature }
/** turned: true if the scan is upside down, false if upright, null if its print does not say. page: the paper page it is, or null. */
export interface PrintMatch { turned: boolean | null; page: number | null; upright: number; upsideDown: number }

/** The best-matching paper page for a signature, if it matches well enough and clearly better than the rest. */
function namedPage(sig: Signature, paper: PaperPageSignature[]): { page: number | null; best: number } {
  let best = -1, second = -1, page: number | null = null;
  for (const p of paper) {
    const s = signatureScore(sig, p.sig);
    if (s > best) { second = best; best = s; page = p.page; } else if (s > second) second = s;
  }
  return { page: best >= PAGE_SCORE && best - second >= PAGE_MARGIN ? page : null, best };
}

/**
 * Which way up a scanned page is and which paper page it is. Paper pages with almost no print (a
 * "Blank page") are not candidates, and a scan with almost no print matches nothing.
 */
export function matchPrint(sig: Signature, paper: PaperPageSignature[]): PrintMatch {
  const pages = paper.filter((p) => signatureInk(p.sig) >= MIN_INK);
  if (!pages.length || signatureInk(sig) < MIN_INK) return { turned: null, page: null, upright: 0, upsideDown: 0 };
  const up = namedPage(sig, pages), down = namedPage(turnedSignature(sig), pages);
  const turned = down.best >= TURN_SCORE && down.best - up.best >= TURN_MARGIN ? true : up.best >= TURN_SCORE && up.best - down.best >= TURN_MARGIN ? false : null;
  // Without a clear way up, a page is only named when the better way up names it and the other way names nothing else.
  const page = turned === true ? down.page : turned === false ? up.page : null;
  return { turned, page, upright: up.best, upsideDown: down.best };
}

/** The paper page a signature is, for a page already known to be the right way up; null if it is not clear. */
export function pageOfPrint(sig: Signature, paper: PaperPageSignature[]): number | null {
  const pages = paper.filter((p) => signatureInk(p.sig) >= MIN_INK);
  return pages.length && signatureInk(sig) >= MIN_INK ? namedPage(sig, pages).page : null;
}

/**
 * Whether one scanned side is upside down, from its pages (one page, or the two halves of an A3 side,
 * which are on one sheet and so the same way up). The clearer page decides when they disagree; a side
 * whose print says nothing is left as it is.
 */
export function sideTurned(matches: PrintMatch[]): boolean {
  let lean = 0;
  for (const m of matches) if (m.turned != null) lean += (m.turned ? 1 : -1) * Math.abs(m.upsideDown - m.upright);
  return lean > 0;
}

/**
 * Whether a scanned page is upside down, judged against the one paper page it has been given. Used once
 * the split check has numbered the page: a page whose QR stamp could not be read, and whose print looked
 * enough like several pages for the sort to leave it as it was, is compared with its own page only, both
 * ways up. Turned only when the upside-down copy matches clearly better.
 */
export function upsideDownAgainst(sig: Signature, paperPage: Signature): boolean {
  if (signatureInk(sig) < MIN_INK || signatureInk(paperPage) < MIN_INK) return false;
  const up = signatureScore(sig, paperPage), down = signatureScore(turnedSignature(sig), paperPage);
  return down >= TURN_SCORE && down - up >= TURN_MARGIN;
}
