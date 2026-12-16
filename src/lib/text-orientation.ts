/**
 * Which way up a page is from its printed letters (pure, no browser). Used for a page whose QR stamp could
 * not be read and whose print did not match the question paper clearly either way.
 *
 * Two things about printed English give it away:
 * - Lines of text run across the page, so the ink falls into sharp bands down the page and not across it.
 *   A page lying on its side has those bands running the other way.
 * - Within a line, letters reach up above the x-height (b d f h k l t, capitals, digits, brackets) far more
 *   than they hang below it (g j p q y). Upside down, the line's tall part is below its middle.
 *
 * Ruled answer lines, boxes and table borders are long straight runs of ink, not letters, and are left out
 * before the lines are measured. Handwriting is counted too; it leans the same way, only less clearly.
 */

/** Clockwise turn to apply so the page reads the right way up. */
export type Turn = 0 | 90 | 180 | 270;

/** The page is worked on at about this many pixels across: letters are still several pixels tall. */
export const WORK_WIDTH = 1200;
/** A pixel darker than this (0..255 luminance, averaged over its cell) is ink. */
const INK = 150;
/** The page's outer strip is skipped: scanner shadows and the paper's edge. */
const EDGE = 0.04;
/** A straight run of ink longer than this share of the width is a ruled line or a border, not letters. */
const RULE_RUN = 0.06;
/** Lines of text must bunch the ink this much more one way than the other to say which way they run. */
export const SIDEWAYS_RATIO = 1.3;
/** Fewest lines of text to judge up from down by. */
export const MIN_LINES = 6;
/** The share of lines that must lean one way more than the other. */
export const MIN_LEAN = 0.25;
/** A line's top and bottom must differ by this factor for it to lean. */
const LINE_LEAN = 1.25;
/** A page fed a little crooked is straightened before its lines are measured: angles tried, in degrees. */
const TILTS = [-4, -3, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 3, 4];

export interface Bitmap { data: Uint8Array; w: number; h: number }

/** The page as ink (1) and paper (0), at about WORK_WIDTH across, each cell the average of the pixels it covers. */
export function inkBitmap(rgba: ArrayLike<number>, w: number, h: number): Bitmap {
  const f = Math.max(1, Math.round(w / WORK_WIDTH));
  const bw = Math.floor(w / f), bh = Math.floor(h / f);
  const data = new Uint8Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let sum = 0;
    for (let y = by * f; y < by * f + f; y++) for (let x = bx * f; x < bx * f + f; x++) {
      const i = (y * w + x) * 4;
      sum += 0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!;
    }
    data[by * bw + bx] = sum / (f * f) < INK ? 1 : 0;
  }
  return { data, w: bw, h: bh };
}

/** The bitmap turned clockwise by a quarter. */
export function quarterTurn(b: Bitmap): Bitmap {
  const out = new Uint8Array(b.w * b.h);
  // Pixel (x, y) goes to (h - 1 - y, x) in a picture h wide and w tall.
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) out[x * b.h + (b.h - 1 - y)] = b.data[y * b.w + x]!;
  return { data: out, w: b.h, h: b.w };
}

/** The bitmap with long straight runs of ink taken out, across and down: ruled lines, boxes, borders. */
function withoutRules(b: Bitmap): Bitmap {
  const data = Uint8Array.from(b.data);
  const across = Math.max(8, Math.round(b.w * RULE_RUN)), down = Math.max(8, Math.round(b.w * RULE_RUN));
  for (let y = 0; y < b.h; y++) {
    let start = -1;
    for (let x = 0; x <= b.w; x++) {
      const ink = x < b.w && b.data[y * b.w + x] === 1;
      if (ink && start < 0) start = x;
      if (!ink && start >= 0) { if (x - start >= across) for (let k = start; k < x; k++) data[y * b.w + k] = 0; start = -1; }
    }
  }
  for (let x = 0; x < b.w; x++) {
    let start = -1;
    for (let y = 0; y <= b.h; y++) {
      const ink = y < b.h && b.data[y * b.w + x] === 1;
      if (ink && start < 0) start = y;
      if (!ink && start >= 0) { if (y - start >= down) for (let k = start; k < y; k++) data[k * b.w + x] = 0; start = -1; }
    }
  }
  return { data, w: b.w, h: b.h };
}

/** The bitmap with each column slid up or down so lines that slope by `deg` run straight across. */
function levelled(b: Bitmap, deg: number): Bitmap {
  if (!deg) return b;
  const t = Math.tan((deg * Math.PI) / 180), mid = b.w / 2;
  const data = new Uint8Array(b.w * b.h);
  for (let x = 0; x < b.w; x++) {
    const dy = Math.round((x - mid) * t);
    for (let y = Math.max(0, dy); y < Math.min(b.h, b.h + dy); y++) data[(y - dy) * b.w + x] = b.data[y * b.w + x]!;
  }
  return { data, w: b.w, h: b.h };
}

/** The bitmap levelled at the tilt that bunches its rows of ink the most. */
function straightest(b: Bitmap): Bitmap {
  let best = b, score = -1;
  for (const deg of TILTS) {
    const l = levelled(b, deg);
    const s = banding(profiles(l).rows);
    if (s > score) { score = s; best = l; }
  }
  return best;
}

/** How much the ink jumps from one row (or column) to the next, for its amount: high when it lies in bands. */
function banding(profile: number[]): number {
  let jump = 0, total = 0;
  for (let i = 0; i < profile.length; i++) { total += profile[i]!; if (i) jump += Math.abs(profile[i]! - profile[i - 1]!); }
  return total ? jump / total : 0;
}

function profiles(b: Bitmap) {
  const x0 = Math.floor(b.w * EDGE), x1 = Math.ceil(b.w * (1 - EDGE)), y0 = Math.floor(b.h * EDGE), y1 = Math.ceil(b.h * (1 - EDGE));
  const rows = new Array<number>(y1 - y0).fill(0), cols = new Array<number>(x1 - x0).fill(0);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (b.data[y * b.w + x]) { rows[y - y0]!++; cols[x - x0]!++; }
  return { rows, cols };
}

/**
 * For text lines running across: +1 for each line whose ink reaches higher above its middle band than below,
 * -1 for the reverse, and the number of lines. A line is a run of rows with ink; its middle band is the rows
 * holding at least half of its busiest row's ink (the x-height).
 */
export function lineLean(b: Bitmap): { lean: number; lines: number } {
  const { rows } = profiles(b);
  const minInk = Math.max(2, Math.round(b.w * 0.003));
  const maxTall = Math.max(12, Math.round(b.w * 0.05));
  let lean = 0, lines = 0;
  for (let y = 0; y < rows.length;) {
    if (rows[y]! < minInk) { y++; continue; }
    let end = y;
    while (end < rows.length && rows[end]! >= minInk) end++;
    const tall = end - y;
    if (tall >= 4 && tall <= maxTall) {
      let peak = 0;
      for (let k = y; k < end; k++) peak = Math.max(peak, rows[k]!);
      let top = y, bottom = end - 1;
      while (rows[top]! < peak / 2) top++;
      while (rows[bottom]! < peak / 2) bottom--;
      let above = 0, below = 0;
      for (let k = y; k < top; k++) above += rows[k]!;
      for (let k = bottom + 1; k < end; k++) below += rows[k]!;
      if (above + below > 0) {
        lines++;
        if (above > below * LINE_LEAN) lean++;
        else if (below > above * LINE_LEAN) lean--;
      }
    }
    y = end;
  }
  return { lean, lines };
}

/**
 * The clockwise turn that puts a page's letters the right way up, or null when its print does not say
 * clearly: too few lines of text, or lines that lean neither way.
 */
export function textTurn(rgba: ArrayLike<number>, w: number, h: number): Turn | null {
  return bitmapTurn(inkBitmap(rgba, w, h));
}

export function bitmapTurn(page: Bitmap): Turn | null {
  const b = withoutRules(page);
  // Each way round, the page is levelled first, so a page fed a few degrees crooked still shows its lines.
  const flatB = straightest(b), sideB = straightest(quarterTurn(b));
  const across = banding(profiles(flatB).rows), down = banding(profiles(sideB).rows);
  const flat = lineLean(flatB), side = lineLean(sideB);
  // Lines of text bunch the ink into bands one way. A blurred or low-resolution scan bunches it less, and
  // then the number of text lines found each way decides: a page on its side has hardly any lines across.
  let sideways: boolean;
  if (across >= down * SIDEWAYS_RATIO) sideways = false;
  else if (down >= across * SIDEWAYS_RATIO) sideways = true;
  else if (flat.lines >= MIN_LINES && flat.lines >= side.lines * 2) sideways = false;
  else if (side.lines >= MIN_LINES && side.lines >= flat.lines * 2) sideways = true;
  else return null;
  // Lying on its side, the page is looked at turned a quarter clockwise; its lines then run across.
  const { lean, lines } = sideways ? side : flat;
  if (lines < MIN_LINES || Math.abs(lean) < lines * MIN_LEAN) return null;
  const upright = lean > 0;
  if (!sideways) return upright ? 0 : 180;
  return upright ? 90 : 270;
}
