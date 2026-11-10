/** Answer-region geometry. Everything is stored as fractions of the page (0..1). */
export const CROP_PAD_X = 0.025; // of page width
export const CROP_PAD_Y = 0.02; // of page height
export const MIN_REGION_AREA = 0.0004; // 0.04% of the page — small enough for single tick boxes
export const MIN_REGION_SIDE = 0.005;

export interface Rect { x: number; y: number; w: number; h: number }

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** AI box [ymin, xmin, ymax, xmax] on a 0–1000 scale → clamped fraction rect, or null if too small. */
export function boxToRect(box: number[]): Rect | null {
  if (box.length !== 4 || box.some((v) => !Number.isFinite(v))) return null;
  const [a, b, c, d] = box.map((v) => clamp01(v / 1000)) as [number, number, number, number];
  const y0 = Math.min(a, c), y1 = Math.max(a, c), x0 = Math.min(b, d), x1 = Math.max(b, d);
  const r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  return r.w * r.h < MIN_REGION_AREA ? null : r;
}

/** Keep a rect inside the page with a minimum size. */
export function clampRect(r: Rect): Rect {
  const w = Math.min(1, Math.max(MIN_REGION_SIDE, r.w));
  const h = Math.min(1, Math.max(MIN_REGION_SIDE, r.h));
  return { x: Math.min(1 - w, Math.max(0, r.x)), y: Math.min(1 - h, Math.max(0, r.y)), w, h };
}

/** The area actually cropped: region plus padding, clamped to the page. */
export function paddedRect(r: Rect): Rect {
  const x0 = clamp01(r.x - CROP_PAD_X), y0 = clamp01(r.y - CROP_PAD_Y);
  const x1 = clamp01(r.x + r.w + CROP_PAD_X), y1 = clamp01(r.y + r.h + CROP_PAD_Y);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export type Handle = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/** Apply a drag delta (in page fractions) to a rect. Zoom-independent because inputs are fractions. */
export function dragRect(r: Rect, handle: Handle, dx: number, dy: number): Rect {
  if (handle === "move") {
    return { x: Math.min(1 - r.w, Math.max(0, r.x + dx)), y: Math.min(1 - r.h, Math.max(0, r.y + dy)), w: r.w, h: r.h };
  }
  let x0 = r.x, y0 = r.y, x1 = r.x + r.w, y1 = r.y + r.h;
  if (handle.includes("w")) x0 = Math.min(x1 - MIN_REGION_SIDE, clamp01(x0 + dx));
  if (handle.includes("e")) x1 = Math.max(x0 + MIN_REGION_SIDE, clamp01(x1 + dx));
  if (handle.includes("n")) y0 = Math.min(y1 - MIN_REGION_SIDE, clamp01(y0 + dy));
  if (handle.includes("s")) y1 = Math.max(y0 + MIN_REGION_SIDE, clamp01(y1 + dy));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Pixel position on the displayed page → fraction. */
export const toFraction = (px: number, displayedSize: number) => px / displayedSize;

/** Reasons a paper can't be marked ready yet (empty = ready). */
export function readinessIssues(
  layoutMode: string,
  questions: { id: string; mark_scheme: string; max_marks: number }[],
  regionCounts: Map<string, number>,
): string[] {
  const out: string[] = [];
  if (!questions.length) return ["Add at least one question"];
  if (!questions.every((q) => q.mark_scheme.trim() && q.max_marks > 0)) out.push("Every question needs a mark scheme and at least 1 mark");
  if (layoutMode === "template") {
    const missing = questions.filter((q) => !(regionCounts.get(q.id) ?? 0)).length;
    if (missing) out.push(`${missing} question${missing === 1 ? " has" : "s have"} no answer region`);
  }
  return out;
}
