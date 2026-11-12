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
export interface AnalysedPage { qr: QrPayload | null; blank: boolean }
export interface Assigned { kind: PageKind; student_id: string | null; template_page_number: number | null; flags: string[] }

/** Flags set by assignPages, cleared before pages are assigned again. */
export const ASSIGNMENT_FLAGS = ["other_assessment", "unknown_student", "printed_for_other_assessment"];

/**
 * Assign pages in scan order. Personalised QR → that student and page. Cover → starts that
 * student's sequence; following non-blank pages without a QR are numbered 1, 2, 3…
 *
 * A sheet printed for another assessment still belongs to its student when that student is in this
 * class (a test is often set up again after its sheets were printed): it is assigned and marked
 * "printed_for_other_assessment" so the teacher can check it is the right test. Only a student who
 * is not in this class leaves the page unassigned.
 */
export function assignPages(pages: AnalysedPage[], assessmentId: string, studentIds: Set<string>): Assigned[] {
  let current: string | null = null;
  let counter = 0;
  return pages.map((pg) => {
    const qr = pg.qr;
    if (qr && !studentIds.has(qr.s)) return { kind: "unassigned", student_id: null, template_page_number: null, flags: [qr.a !== assessmentId ? "other_assessment" : "unknown_student"] };
    const flags = qr && qr.a !== assessmentId ? ["printed_for_other_assessment"] : [];
    if (qr?.t === "c") { current = qr.s; counter = 0; return { kind: "cover", student_id: qr.s, template_page_number: null, flags }; }
    if (qr?.t === "p") { current = qr.s; counter = qr.p; return { kind: "personalised", student_id: qr.s, template_page_number: qr.p, flags }; }
    if (pg.blank) return { kind: "blank", student_id: current, template_page_number: null, flags: [] };
    if (!current) return { kind: "unassigned", student_id: null, template_page_number: null, flags: [] };
    counter++;
    return { kind: "answer", student_id: current, template_page_number: counter, flags: [] };
  });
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

/** A landscape image is a spread only when its central gutter is visibly clear. */
export function spreadDetection(data: Uint8ClampedArray, w: number, h: number) {
  if (w / h < 1.2) return { landscape: false, clearGutter: false };
  const bandDark = (x0: number, x1: number) => {
    let dark = 0, total = 0;
    for (let y = Math.floor(h * 0.08); y < h * 0.92; y += 2) for (let x = Math.floor(w * x0); x < w * x1; x += 2) {
      const i = (y * w + x) * 4;
      if (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]! < 160) dark++;
      total++;
    }
    return total ? dark / total : 0;
  };
  const gutter = bandDark(0.485, 0.515);
  return { landscape: true, clearGutter: gutter < 0.003 && bandDark(0.1, 0.4) > 0.002 && bandDark(0.6, 0.9) > 0.002 };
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
