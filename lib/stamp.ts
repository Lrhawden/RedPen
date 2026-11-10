import type { Rect } from "./regions";

export type StampCorner = "top_right" | "top_left" | "bottom_right";
/** Stamp QR: 18 mm square, 7 mm from the page edges, given as fractions of an A4 page width. */
export const STAMP = { sizeMm: 18, marginMm: 7, a4WidthMm: 210, nameGapMm: 2, nameFontPt: 7 } as const;
export const STAMP_SIZE_FRAC = STAMP.sizeMm / STAMP.a4WidthMm; // of page width
export const STAMP_MARGIN_FRAC = STAMP.marginMm / STAMP.a4WidthMm; // of page width

/** Where the stamp QR sits on a page, as fractions. aspect = page height / page width. */
export function stampRect(corner: StampCorner, aspect: number): Rect {
  const w = STAMP_SIZE_FRAC, h = STAMP_SIZE_FRAC / aspect;
  const mx = STAMP_MARGIN_FRAC, my = STAMP_MARGIN_FRAC / aspect;
  const x = corner === "top_left" ? mx : 1 - mx - w;
  const y = corner === "bottom_right" ? 1 - my - h : my;
  return { x, y, w, h };
}

export interface Alignment { sx: number; sy: number; dx: number; dy: number }

/** Template → scan mapping from where the QR was printed vs where it was found (both fractions). */
export function computeAlignment(expected: Rect, detected: Rect): Alignment {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const sx = clamp(detected.w / expected.w, 0.9, 1.1);
  const sy = clamp(detected.h / expected.h, 0.9, 1.1);
  // scan = detected.origin + (template - expected.origin) * s  →  scan = template*s + d
  return { sx, sy, dx: detected.x - expected.x * sx, dy: detected.y - expected.y * sy };
}

export const alignRect = (r: Rect, a: Alignment): Rect => ({ x: r.x * a.sx + a.dx, y: r.y * a.sy + a.dy, w: r.w * a.sx, h: r.h * a.sy });

/** Ruled lines for a whole-page answer booklet question. */
export const bookletLines = (marks: number) => Math.max(3, marks + 2);
