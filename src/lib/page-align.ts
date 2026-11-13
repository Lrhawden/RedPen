/**
 * Lining up a scanned page that has no QR stamp with the blank question paper. Pure; no I/O.
 *
 * Booklets printed two pages to an A3 side come back about 3% smaller than A4 and shifted by up to a
 * centimetre, so an answer box placed on the blank paper lands several millimetres off on the scan,
 * cutting through answers and making printed text look like new writing. The scan's dark pixels are
 * matched against the blank paper's print over a range of scales and shifts; the best match gives the
 * same Alignment a QR stamp gives (scan = template × s + d, in page fractions), so the rest of the
 * cropping code is unchanged. A page that does not match clearly better than as scanned is left alone.
 */
import type { Alignment } from "./stamp";

export const IDENTITY: Alignment = { sx: 1, sy: 1, dx: 0, dy: 0 };

/** Scales tried, as scan size ÷ paper size: booklets print smaller, so mostly below 1. */
export const MIN_SCALE = 0.93, MAX_SCALE = 1.03;
/** Largest shift tried, as a share of the page width or height (about 13 to 18 mm on A4). */
export const MAX_SHIFT = 0.06;
/** The best alignment must cover this much more of the print than the page as scanned, or it is not trusted. */
export const MIN_GAIN = 1.1;

const INK = 165, PRINT = 215;
/** Dark pixels used in the coarse search. */
const COARSE_POINTS = 1500;

/** Print on the blank paper, spread by `reach` cells so a near miss still counts. */
function printMap(blank: ArrayLike<number>, w: number, h: number, reach: number): Uint8Array {
  const p = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (blank[y * w + x]! >= PRINT) continue;
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && yy < h && xx >= 0 && xx < w) p[yy * w + xx] = 1;
    }
  }
  return p;
}

/**
 * How well the scan's dark pixels land on the blank paper's print when the paper is mapped onto the
 * scan by `a`: each dark scan pixel is taken back to the paper (t = (scan − d) ÷ s) and counted if print is there.
 */
function coverage(dark: Int32Array, print: Uint8Array, w: number, h: number, a: Alignment): number {
  let hits = 0;
  for (let k = 0; k < dark.length; k += 2) {
    const tx = Math.round((((dark[k]! + 0.5) / w - a.dx) / a.sx) * w - 0.5);
    const ty = Math.round((((dark[k + 1]! + 0.5) / h - a.dy) / a.sy) * h - 0.5);
    if (tx >= 0 && tx < w && ty >= 0 && ty < h && print[ty * w + tx]) hits++;
  }
  return hits;
}

/**
 * The alignment that best lines a scanned page up with its blank paper, from two greyscale grids of
 * the same size (the whole scanned page and the whole blank page). Searched coarsely over scale and
 * shift, then refined. Returns IDENTITY when the page has too little print to match, or when no
 * alignment matches at least MIN_GAIN times better than the page as scanned.
 */
export function estimatePageAlignment(scan: ArrayLike<number>, blank: ArrayLike<number>, w: number, h: number): Alignment {
  // The coarse search steps several cells at a time, so it matches against print spread wider; the refine uses the print itself.
  const print = printMap(blank, w, h, 1), wide = printMap(blank, w, h, 3);
  const darkList: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (scan[y * w + x]! < INK) darkList.push(x, y);
  if (darkList.length < 200) return IDENTITY;
  const dark = Int32Array.from(darkList);
  // The coarse search uses an even sample of at most COARSE_POINTS dark pixels, so a page takes milliseconds.
  const every = Math.max(1, Math.ceil(dark.length / 2 / COARSE_POINTS));
  const sample = every === 1 ? dark : Int32Array.from(darkList.filter((_, i) => Math.floor(i / 2) % every === 0));
  let best = { a: IDENTITY, v: coverage(sample, wide, w, h, IDENTITY) };
  let map = wide;
  const tryA = (a: Alignment, pts: Int32Array) => { const v = coverage(pts, map, w, h, a); if (v > best.v) best = { a, v }; };
  const stepX = 4 / w, stepY = 4 / h;
  for (let s = MIN_SCALE; s <= MAX_SCALE + 1e-9; s += 0.01) {
    // Scaling is about the page centre, so search the shift around the centre-keeping shift for this scale.
    const cx = (1 - s) / 2, cy = (1 - s) / 2;
    for (let dy = -MAX_SHIFT; dy <= MAX_SHIFT + 1e-9; dy += stepY) for (let dx = -MAX_SHIFT; dx <= MAX_SHIFT + 1e-9; dx += stepX) {
      tryA({ sx: s, sy: s, dx: cx + dx, dy: cy + dy }, sample);
    }
  }
  // Refine scale and shift with every dark pixel, around the best coarse match.
  const base = coverage(dark, print, w, h, IDENTITY);
  const c = best.a;
  map = print;
  best = { a: c, v: coverage(dark, print, w, h, c) };
  for (let s = c.sx - 0.008; s <= c.sx + 0.008 + 1e-9; s += 0.002) {
    const sh = (s - c.sx) / 2;
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) tryA({ sx: s, sy: s, dx: c.dx - sh + i / w, dy: c.dy - sh + j / h }, dark);
  }
  return best.v >= base * MIN_GAIN && best.v > 0 ? best.a : IDENTITY;
}
