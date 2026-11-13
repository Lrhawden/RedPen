import { bookletSides } from "./print-room";
import type { QrPayload } from "./qr-payload";

export const BLANK_BORDER = 0.04;
export const BLANK_DARK = 160;
export const BLANK_RATIO = 0.0025;

/** Share of dark pixels in an RGBA buffer, ignoring a border. */
export function darkRatio(data: Uint8ClampedArray, w: number, h: number, border = BLANK_BORDER, threshold = BLANK_DARK): number {
  const bx = Math.floor(w * border), by = Math.floor(h * border);
  let dark = 0, total = 0;
  for (let y = by; y < h - by; y++) {
    for (let x = bx; x < w - bx; x++) {
      const i = (y * w + x) * 4;
      const g = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
      if (g < threshold) dark++;
      total++;
    }
  }
  return total ? dark / total : 0;
}
export const isBlank = (data: Uint8ClampedArray, w: number, h: number) => darkRatio(data, w, h) < BLANK_RATIO;

export interface Pt { x: number; y: number }

/** Clockwise rotation (0/90/180/270) to apply so the QR reads upright, from its top-left and top-right corners. */
export function rotationFromCorners(tl: Pt, tr: Pt): 0 | 90 | 180 | 270 {
  const deg = (Math.atan2(tr.y - tl.y, tr.x - tl.x) * 180) / Math.PI; // 0 = upright, 90 = top edge points down
  const q = ((Math.round(deg / 90) % 4) + 4) % 4; // page is rotated q*90 clockwise
  return ([0, 270, 180, 90] as const)[q]!;
}

/** Map a point in a w×h image into the image rotated clockwise by deg. */
export function rotatePoint(p: Pt, w: number, h: number, deg: 0 | 90 | 180 | 270): Pt {
  if (deg === 90) return { x: h - p.y, y: p.x };
  if (deg === 180) return { x: w - p.x, y: h - p.y };
  if (deg === 270) return { x: p.y, y: w - p.x };
  return p;
}

/** Axis-aligned bounding box of points, as fractions of a w×h page. */
export function boxOf(points: Pt[], w: number, h: number) {
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return { x: x0 / w, y: y0 / h, w: (Math.max(...xs) - x0) / w, h: (Math.max(...ys) - y0) / h };
}

export type PageKind = "cover" | "personalised" | "answer" | "blank" | "unassigned" | "extra";
/** spread: which scanned side this page was cut from, and whether it is the left (0) or right (1) half. */
export interface AnalysedPage { qr: QrPayload | null; blank: boolean; spread?: { source: number; side: 0 | 1 } | null }
export interface Assigned { kind: PageKind; student_id: string | null; template_page_number: number | null; flags: string[] }

/** Flags set by assignPages, cleared before pages are assigned again. */
export const ASSIGNMENT_FLAGS = ["other_assessment", "unknown_student", "printed_for_other_assessment"];

/**
 * Assign pages in scan order. Personalised QR → that student and page. Cover → starts that
 * student's sequence; following non-blank pages without a QR are numbered 1, 2, 3…
 * When everything between a cover and the next QR code was cut from A3 sides, those pages are
 * numbered in the order the sheets were printed in (spreadPageNumbers), never across a QR code.
 *
 * A sheet printed for another assessment still belongs to its student when that student is in this
 * class (a test is often set up again after its sheets were printed): it is assigned and marked
 * "printed_for_other_assessment" so the teacher can check it is the right test. Only a student who
 * is not in this class leaves the page unassigned.
 */
export function assignPages(pages: AnalysedPage[], assessmentId: string, studentIds: Set<string>): Assigned[] {
  let current: string | null = null;
  let counter = 0;
  let run: number[] | null = null;
  const runs: number[][] = [];
  const out = pages.map((pg, i): Assigned => {
    const qr = pg.qr;
    if (qr && !studentIds.has(qr.s)) return { kind: "unassigned", student_id: null, template_page_number: null, flags: [qr.a !== assessmentId ? "other_assessment" : "unknown_student"] };
    const flags = qr && qr.a !== assessmentId ? ["printed_for_other_assessment"] : [];
    if (qr?.t === "c") { current = qr.s; counter = 0; run = []; runs.push(run); return { kind: "cover", student_id: qr.s, template_page_number: null, flags }; }
    if (qr?.t === "p") { current = qr.s; counter = qr.p; run = null; return { kind: "personalised", student_id: qr.s, template_page_number: qr.p, flags }; }
    if (pg.blank) { run?.push(i); return { kind: "blank", student_id: current, template_page_number: null, flags: [] }; }
    if (!current) return { kind: "unassigned", student_id: null, template_page_number: null, flags: [] };
    counter++;
    run?.push(i);
    return { kind: "answer", student_id: current, template_page_number: counter, flags: [] };
  });
  for (const members of runs) {
    // A blank page that was not cut from a side (the back of a cover sheet) is not part of the booklet.
    const halves = members.filter((i) => pages[i]!.spread || !pages[i]!.blank);
    const sides: [boolean, boolean][] = [];
    let whole = halves.length > 0 && halves.length % 2 === 0;
    for (let k = 0; whole && k < halves.length; k += 2) {
      const left = pages[halves[k]!]!, right = pages[halves[k + 1]!]!;
      if (left.spread?.side !== 0 || right.spread?.side !== 1 || left.spread.source !== right.spread.source) whole = false;
      else sides.push([left.blank, right.blank]);
    }
    const numbers = whole ? spreadPageNumbers(sides) : null;
    if (!numbers) continue;
    halves.forEach((i, k) => { if (out[i]!.kind === "answer") out[i]!.template_page_number = numbers[k >> 1]![k & 1]!; });
  }
  return out;
}

/** Problems with one student's pages. expected = paper page count (null in whole-page mode). */
export function splitIssues(numbers: (number | null)[], expected: number | null) {
  const nums = numbers.filter((n): n is number => n != null);
  const seen = new Set<number>(), dup = new Set<number>();
  for (const n of nums) (seen.has(n) ? dup : seen).add(n);
  const missing: number[] = [];
  if (expected) for (let i = 1; i <= expected; i++) if (!seen.has(i)) missing.push(i);
  return { countMismatch: expected != null && nums.length !== expected, duplicates: [...dup].sort((a, b) => a - b), missing };
}

/** Wider than this (width / height) is a landscape image. */
export const LANDSCAPE_ASPECT = 1.2;
const INK = 0.002;

/** Share of dark pixels between two fractions of the width, away from the top and bottom edges. */
function bandDark(data: Uint8ClampedArray, w: number, h: number, x0: number, x1: number) {
  let dark = 0, total = 0;
  for (let y = Math.floor(h * 0.08); y < h * 0.92; y += 2) for (let x = Math.floor(w * x0); x < w * x1; x += 2) {
    const i = (y * w + x) * 4;
    if (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]! < 160) dark++;
    total++;
  }
  return total ? dark / total : 0;
}

/** A landscape image is a spread only when its central gutter is visibly clear. */
export function spreadDetection(data: Uint8ClampedArray, w: number, h: number) {
  if (w / h < LANDSCAPE_ASPECT) return { landscape: false, clearGutter: false };
  const gutter = bandDark(data, w, h, 0.485, 0.515);
  return { landscape: true, clearGutter: gutter < 0.003 && bandDark(data, w, h, 0.1, 0.4) > INK && bandDark(data, w, h, 0.6, 0.9) > INK };
}

/**
 * A PDF page (size in points) that is a landscape sheet bigger than A4: A3, B4 or tabloid.
 * A copier gives these for an unstapled booklet, two pages to a side. A4, Letter and Legal are narrower.
 */
export const isDoubleSheet = (widthPt: number, heightPt: number) => widthPt / heightPt >= LANDSCAPE_ASPECT && heightPt >= 700;

/**
 * What one scanned side holds. "spread": two pages, cut down the middle. "centred": one upright page in
 * the middle of a double sheet (a cover sheet fed with the booklets), kept whole. "unsure": a landscape
 * image of unknown size whose gutter is not clear, left for the teacher. "single": anything else.
 * A double sheet is known to hold two pages, so it is cut even when one page is blank or the fold shows.
 */
export type SheetLayout = "single" | "spread" | "centred" | "unsure";
export function sheetLayout(data: Uint8ClampedArray, w: number, h: number, doubleSheet: boolean): SheetLayout {
  const s = spreadDetection(data, w, h);
  if (!s.landscape) return "single";
  if (!doubleSheet) return s.clearGutter ? "spread" : "unsure";
  if (bandDark(data, w, h, 0.04, 0.22) > INK || bandDark(data, w, h, 0.78, 0.96) > INK) return "spread";
  return bandDark(data, w, h, 0.27, 0.73) > INK ? "centred" : "single";
}

/** Left edge of the half-width window that holds a centred page, placed on the middle of its ink. */
export function centredPageLeft(data: Uint8ClampedArray, w: number, h: number): number {
  const inked: number[] = [];
  for (let x = Math.floor(w * 0.04); x < w * 0.96; x += 2) {
    let dark = 0;
    for (let y = Math.floor(h * 0.08); y < h * 0.92 && dark < 3; y += 2) {
      const i = (y * w + x) * 4;
      if (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]! < 160) dark++;
    }
    if (dark >= 3) inked.push(x);
  }
  // The 1st and 99th percentiles, so a speck of dust near an edge does not drag the window sideways.
  const middle = inked.length ? (inked[Math.floor(inked.length * 0.01)]! + inked[Math.floor(inked.length * 0.99)]!) / 2 : w / 2;
  const half = Math.round(w / 2);
  return Math.max(0, Math.min(w - half, Math.round(middle - half / 2)));
}

/**
 * Page numbers for the two halves of each scanned side of one student's set, given which halves are
 * blank. Tries a folded booklet fed outer sheet first, then inner sheet first, then pages printed two
 * to a side in reading order, and takes the first in which the written pages are 1, 2, 3 … with any
 * blank pages after them (a booklet is padded at the back). With no blank page to go by it is a booklet,
 * outer sheet first. Null unless the sides make whole sheets: an odd count is not a booklet.
 */
export function spreadPageNumbers(blank: [boolean, boolean][]): [number, number][] | null {
  const sides = blank.length;
  if (!sides || sides % 2) return null;
  const booklet = bookletSides(sides * 2);
  const written = blank.flat().filter((b) => !b).length;
  const fits = (numbers: [number, number][]) => numbers.every((pair, k) => pair.every((n, side) => blank[k]![side] === n > written));
  const reading = booklet.map((_, k): [number, number] => [2 * k + 1, 2 * k + 2]);
  return [booklet, [...booklet].reverse(), reading].find(fits) ?? booklet;
}

/** Phone backgrounds and non-A4 captures need edge/perspective clean-up before cropping. */
export function pageQualityIssues(data: Uint8ClampedArray, w: number, h: number) {
  const portraitAspect = h / w;
  const aspect = Math.abs(Math.log(portraitAspect / Math.SQRT2)) > 0.18;
  const areaDark = (x0: number, y0: number, x1: number, y1: number) => {
    let dark = 0, total = 0;
    for (let y = Math.floor(h * y0); y < h * y1; y += 2) for (let x = Math.floor(w * x0); x < w * x1; x += 2) {
      const i = (y * w + x) * 4;
      if (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]! < 110) dark++;
      total++;
    }
    return total ? dark / total : 0;
  };
  const border = Math.max(areaDark(0, 0, 1, 0.06), areaDark(0, 0.94, 1, 1), areaDark(0, 0, 0.06, 1), areaDark(0.94, 0, 1, 1)) > 0.35;
  return { aspect, border, needsCleanup: aspect || border };
}

/** A crop with virtually no print or writing is probably background, not a blank answer. */
export function cropQualityFlags(data: Uint8ClampedArray, w: number, h: number) {
  return darkRatio(data, w, h, 0.01) < 0.0015 ? ["mostly_background"] : [];
}

export const pageCountMessage = (expected: number, found: number) => `Expected ${expected} pages, found ${found}`;

/** Natural file-name ordering: "page2" before "page10". */
export const sortFilesByName = <T extends { name: string }>(files: T[]) =>
  [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
