/**
 * Straightening a page that went through the scanner a few degrees crooked (pure, no browser).
 *
 * A page with a QR stamp is straightened by the code's own top edge (qrSkew), which is exact. A page without
 * one is straightened by the flatness of its lines (skewAngle): printed text, answer lines and handwriting run
 * across the page, so when the page is turned by the right angle the ink falls into sharp horizontal bands.
 * Each candidate angle is scored by how bunched the ink is when projected onto the page's height (the sum of
 * the squared counts per row, which is largest when lines sit in as few rows as possible).
 */

export interface Pt { x: number; y: number }

/** Skews smaller than this are left alone: re-encoding the page would cost more than it gains. */
export const MIN_SKEW_DEG = 0.3;
/** The largest skew read from the lines. A flatbed or feeder scan is never further out than this. */
export const MAX_SKEW_DEG = 5;
/** The largest skew read from a QR code, which is exact however far out the page is. */
export const MAX_QR_SKEW_DEG = 10;
/** The best angle must bunch the ink at least this much more than the page as scanned. */
export const MIN_SKEW_GAIN = 1.08;

/** Ink darker than this (0..255 luminance) counts. */
const INK = 140;
/** The page's outer edge is skipped: scanner shadows and the paper edge are lines too, but not the page's. */
const EDGE = 0.04;
/** Enough ink to judge by. */
const MIN_POINTS = 400;
/** At most this many ink pixels are scored, so a page takes a few milliseconds. */
const MAX_POINTS = 60000;

/** The ink pixels of an RGBA image, sampled down to at most MAX_POINTS, as x, y pairs. */
function inkPoints(rgba: ArrayLike<number>, w: number, h: number): Float32Array {
  const x0 = Math.floor(w * EDGE), x1 = Math.ceil(w * (1 - EDGE)), y0 = Math.floor(h * EDGE), y1 = Math.ceil(h * (1 - EDGE));
  const out: number[] = [];
  // Every row is kept (a thin printed line is one or two rows tall); columns are sampled.
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x += 2) {
    const i = (y * w + x) * 4;
    if (0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]! < INK) out.push(x, y);
  }
  const n = out.length / 2;
  if (n <= MAX_POINTS) return Float32Array.from(out);
  const step = n / MAX_POINTS, kept = new Float32Array(MAX_POINTS * 2);
  for (let k = 0; k < MAX_POINTS; k++) { const j = Math.floor(k * step); kept[k * 2] = out[j * 2]!; kept[k * 2 + 1] = out[j * 2 + 1]!; }
  return kept;
}

/** How bunched the ink is into rows when the page is turned back by `deg`. */
function bunching(pts: Float32Array, h: number, w: number, deg: number): number {
  const a = (deg * Math.PI) / 180, s = Math.sin(a), c = Math.cos(a);
  const pad = Math.ceil(Math.abs(s) * w) + 2;
  const rows = new Float64Array(h + 2 * pad);
  for (let k = 0; k < pts.length; k += 2) {
    const r = Math.round(pts[k + 1]! * c - pts[k]! * s) + pad;
    if (r >= 0 && r < rows.length) rows[r]!++;
  }
  let score = 0;
  for (let r = 0; r < rows.length; r++) score += rows[r]! * rows[r]!;
  return score;
}

/**
 * How far the page's lines slope, in degrees, clockwise positive (a line falling to the right). Turning the
 * page by minus this angle makes them level. 0 when the page is straight enough already, null when there is
 * too little ink to tell or no angle is clearly better than the page as it is.
 */
export function skewAngle(rgba: ArrayLike<number>, w: number, h: number): number | null {
  const pts = inkPoints(rgba, w, h);
  if (pts.length / 2 < MIN_POINTS) return null;
  const flat = bunching(pts, h, w, 0);
  let best = 0, bestScore = flat;
  // Coarse, then fine around the best coarse angle.
  for (let d = -MAX_SKEW_DEG; d <= MAX_SKEW_DEG + 1e-9; d += 0.25) {
    const sc = bunching(pts, h, w, d);
    if (sc > bestScore) { bestScore = sc; best = d; }
  }
  const coarse = best;
  for (let d = coarse - 0.25; d <= coarse + 0.25 + 1e-9; d += 0.05) {
    const sc = bunching(pts, h, w, d);
    if (sc > bestScore) { bestScore = sc; best = d; }
  }
  best = Math.round(best * 100) / 100;
  if (Math.abs(best) < MIN_SKEW_DEG) return 0;
  return bestScore >= flat * MIN_SKEW_GAIN ? best : null;
}

/** The slope of a QR code's top edge, in degrees, clockwise positive: the page's skew once it is upright. */
export function qrSkew(tl: Pt, tr: Pt): number {
  return (Math.atan2(tr.y - tl.y, tr.x - tl.x) * 180) / Math.PI;
}

/** The angle to straighten by, or 0 to leave the page as it is. */
export function straightenBy(skew: number | null, fromQr: boolean): number {
  if (skew == null || Math.abs(skew) < MIN_SKEW_DEG) return 0;
  return Math.abs(skew) <= (fromQr ? MAX_QR_SKEW_DEG : MAX_SKEW_DEG) ? skew : 0;
}

/** Where a point lands when a w x h image is turned by -deg about its centre (as the page is straightened). */
export function straightenPoint(p: Pt, w: number, h: number, deg: number): Pt {
  const a = (-deg * Math.PI) / 180, s = Math.sin(a), c = Math.cos(a), cx = w / 2, cy = h / 2;
  const dx = p.x - cx, dy = p.y - cy;
  return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
}
