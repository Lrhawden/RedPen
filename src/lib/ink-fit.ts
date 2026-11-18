/**
 * Answer boxes fitted to the student's writing. Pure; no I/O.
 *
 * A student's page is compared with the blank question paper, both drawn in the paper's own
 * coordinates, to find the ink the student added. That ink is cut into blobs (words, lines,
 * drawings), and each blob belongs to the answer box nearest to it. An answer box then grows to take
 * in its writing that ran outside it, so readers see the whole answer. fitToInk can also shrink a
 * box to the part written in, but the app does not use that (fittedRegion, answer-crops.browser.ts):
 * only ink darker than INK_GREY is found, so a box shrunk to it lost faint pencil lines. A box with no
 * writing is left alone: the blank check skips it anyway. All positions are fractions of the page
 * (0..1), like stored regions.
 */
export interface Rect { x: number; y: number; w: number; h: number }
export interface Blob { x0: number; y0: number; x1: number; y1: number; pixels: number }

/** A4 in millimetres, to turn page fractions into real distances. */
const PAGE_W_MM = 210, PAGE_H_MM = 297;

/** How dark a scan pixel must be to count as ink, and how dark the blank paper must be to count as print. */
const INK_GREY = 165, PRINT_GREY = 215;
/** Print within this many cells of a pixel explains it away, so a slightly shifted scan is not "new ink". */
const PRINT_REACH = 2;
/** Writing more than this far from every answer box is left out: it is a doodle or a note, not an answer. */
export const MAX_REACH_MM = 25;
/** Room kept around fitted writing, so the edges of letters are never cut. */
export const FIT_PAD_MM = 4;
/** A fitted box is never shorter than this, so a one-word answer keeps a little context. */
export const MIN_FIT_HEIGHT_MM = 12;

/**
 * Cells where the student added ink: dark on the scan and with no print nearby on the blank paper.
 * `skip` marks cells to ignore (the page edge, the QR stamp, a teacher's red pen).
 */
export function inkMask(scan: ArrayLike<number>, blank: ArrayLike<number>, w: number, h: number, skip?: (x: number, y: number) => boolean): Uint8Array {
  const n = w * h;
  if (scan.length !== n || blank.length !== n) throw new Error("Scan and blank grids must match");
  // Print, spread by PRINT_REACH cells in each direction (a separable maximum filter).
  const print = new Uint8Array(n), wide = new Uint8Array(n), near = new Uint8Array(n);
  for (let i = 0; i < n; i++) print[i] = blank[i]! < PRINT_GREY ? 1 : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let on = 0;
    for (let d = -PRINT_REACH; d <= PRINT_REACH && !on; d++) { const xx = x + d; if (xx >= 0 && xx < w && print[y * w + xx]) on = 1; }
    wide[y * w + x] = on;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let on = 0;
    for (let d = -PRINT_REACH; d <= PRINT_REACH && !on; d++) { const yy = y + d; if (yy >= 0 && yy < h && wide[yy * w + x]) on = 1; }
    near[y * w + x] = on;
  }
  const mask = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (scan[i]! < INK_GREY && !near[i] && !(skip && skip(x, y))) mask[i] = 1;
  }
  return mask;
}

/**
 * Groups ink cells into blobs: cells within `join` cells of each other are one blob, so the letters
 * of a word and the words of a line hang together. Blobs smaller than `minPixels` are specks and dropped.
 * Returned in page fractions.
 */
export function inkBlobs(mask: Uint8Array, w: number, h: number, join = 4, minPixels = 6): Blob[] {
  const label = new Int32Array(w * h).fill(-1);
  const blobs: Blob[] = [];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || label[start]! >= 0) continue;
    const id = blobs.length;
    let x0 = w, y0 = h, x1 = 0, y1 = 0, pixels = 0;
    label[start] = id; stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w, y = (i - x) / w;
      pixels++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -join; dy <= join; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= h) continue;
        for (let dx = -join; dx <= join; dx++) {
          const xx = x + dx; if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (mask[j] && label[j]! < 0) { label[j] = id; stack.push(j); }
        }
      }
    }
    blobs.push({ x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h, pixels });
  }
  return blobs.filter((b) => b.pixels >= minPixels);
}

/** The gap between a box and a blob in millimetres; 0 when they touch or overlap. */
export function gapMm(r: Rect, b: Blob): number {
  const dx = Math.max(0, r.x - b.x1, b.x0 - (r.x + r.w)) * PAGE_W_MM;
  const dy = Math.max(0, r.y - b.y1, b.y0 - (r.y + r.h)) * PAGE_H_MM;
  return Math.hypot(dx, dy);
}

/** How much of a blob lies inside a box, as a share of the blob's own area. */
function overlapShare(r: Rect, b: Blob): number {
  const w = Math.max(0, Math.min(r.x + r.w, b.x1) - Math.max(r.x, b.x0));
  const h = Math.max(0, Math.min(r.y + r.h, b.y1) - Math.max(r.y, b.y0));
  const area = Math.max(1e-9, (b.x1 - b.x0) * (b.y1 - b.y0));
  return (w * h) / area;
}

/** The blobs that belong to `target`: nearer to it than to any other box on the page, and within reach. */
export function ownedBlobs(target: Rect, others: Rect[], blobs: Blob[], reachMm = MAX_REACH_MM): Blob[] {
  return blobs.filter((b) => {
    const mine = gapMm(target, b);
    if (mine > reachMm) return false;
    return others.every((o) => {
      const theirs = gapMm(o, b);
      // Touching both: it goes to the box holding more of it.
      if (mine === 0 && theirs === 0) return overlapShare(target, b) >= overlapShare(o, b);
      return mine < theirs;
    });
  });
}

/**
 * The box to crop for one answer. It takes in all of its writing, with FIT_PAD_MM around it, and
 * shrinks in height to the written part when writing fills only some of it; its width never shrinks,
 * so a line is never cut short. `shrink` false only grows it, which is how the app calls it: writing
 * fainter than INK_GREY is not found, and shrinking would crop it out. With no writing of its own,
 * the box is returned unchanged.
 */
export function fitToInk(target: Rect, others: Rect[], blobs: Blob[], { shrink = true }: { shrink?: boolean } = {}): Rect {
  const mine = ownedBlobs(target, others, blobs);
  if (!mine.length) return target;
  const padX = FIT_PAD_MM / PAGE_W_MM, padY = FIT_PAD_MM / PAGE_H_MM;
  const ink = { x0: Math.min(...mine.map((b) => b.x0)), y0: Math.min(...mine.map((b) => b.y0)), x1: Math.max(...mine.map((b) => b.x1)), y1: Math.max(...mine.map((b) => b.y1)) };
  const x0 = Math.max(0, Math.min(target.x, ink.x0 - padX));
  const x1 = Math.min(1, Math.max(target.x + target.w, ink.x1 + padX));
  let y0 = Math.max(0, shrink ? ink.y0 - padY : Math.min(target.y, ink.y0 - padY));
  let y1 = Math.min(1, shrink ? ink.y1 + padY : Math.max(target.y + target.h, ink.y1 + padY));
  const minH = MIN_FIT_HEIGHT_MM / PAGE_H_MM;
  if (y1 - y0 < minH) {
    const mid = (y0 + y1) / 2;
    y0 = Math.max(0, mid - minH / 2); y1 = Math.min(1, y0 + minH);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Whether fitting made a box bigger: ink was found that belongs to it and runs outside it. Such an
 * answer is never filed as blank. The blank check asks for more new ink the bigger the image is, so
 * a two-digit answer written on its printed line, in a box that had grown to two and a half times its
 * height, fell under the amount asked for and was scored 0 as "no ink" without being read.
 */
export function grewToInk(stored: Rect, fitted: Rect): boolean {
  const eps = 1e-9;
  return fitted.w > stored.w + eps || fitted.h > stored.h + eps;
}

/** Cells of a w×h grid that fall inside any of `rects` (page fractions), for leaving parts of a page out. */
export function insideAny(rects: Rect[], w: number, h: number): (x: number, y: number) => boolean {
  return (x, y) => {
    const fx = (x + 0.5) / w, fy = (y + 0.5) / h;
    return rects.some((r) => fx >= r.x && fx <= r.x + r.w && fy >= r.y && fy <= r.y + r.h);
  };
}
