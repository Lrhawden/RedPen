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

/** How close to the page edge a tick-box question's image reaches, as a fraction of the page width. */
export const TICK_BOX_MARGIN = 0.04;

/**
 * The area shown to readers and markers for a tick-box question: its answer region stretched across
 * the page. The stored region is only the boxes, which is right for telling a blank answer from an
 * answered one, but an image of bare boxes cannot say which option was ticked: the wording sits beside
 * them, to the left on some papers and to the right on others.
 */
export function tickBoxRect(r: Rect): Rect {
  const x0 = Math.min(r.x, TICK_BOX_MARGIN), x1 = Math.max(r.x + r.w, 1 - TICK_BOX_MARGIN);
  return { x: x0, y: r.y, w: x1 - x0, h: r.h };
}

/** Regions of one question on one page that are this close (a fraction of the page) are treated as one answer area. */
export const MERGE_GAP = 0.02;

const gap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.max(a0, b0) - Math.min(a1, b1));
/** Overlapping, touching, or separated by no more than MERGE_GAP in both directions. */
const near = (a: Rect, b: Rect, within: number) => gap(a.x, a.x + a.w, b.x, b.x + b.w) <= within && gap(a.y, a.y + a.h, b.y, b.y + b.h) <= within;
const bounding = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

/**
 * Merge rects that overlap, touch or nearly touch into their combined bounding box, repeating until
 * none are left close together (a merged box can reach a third). What comes back never overlaps,
 * and is ordered down the page.
 */
export function mergeRects(rects: Rect[], within = MERGE_GAP): Rect[] {
  const out = rects.map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h }));
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < out.length && !merged; i++) for (let j = i + 1; j < out.length; j++) {
      if (!near(out[i]!, out[j]!, within)) continue;
      out[i] = bounding(out[i]!, out[j]!);
      out.splice(j, 1);
      merged = true;
      break;
    }
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

/**
 * The regions to crop: each question's regions on a page merged as above. A merged region keeps the
 * other fields of the first region it came from. Stored regions are not changed; this is applied when
 * regions are suggested and again when answers are cropped, so two overlapping areas of one question
 * are read once as a whole instead of twice in pieces.
 */
export function mergeQuestionRegions<T extends Rect & { question_id: string; page_number: number }>(regions: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const r of regions) {
    const k = `${r.question_id}\u0000${r.page_number}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const out: T[] = [];
  for (const group of groups.values()) {
    const first = [...group].sort((a, b) => a.y - b.y || a.x - b.x);
    for (const rect of mergeRects(group)) {
      const source = first.find((r) => r.x >= rect.x - 1e-9 && r.y >= rect.y - 1e-9 && r.x + r.w <= rect.x + rect.w + 1e-9 && r.y + r.h <= rect.y + rect.h + 1e-9) ?? first[0]!;
      out.push({ ...source, ...rect });
    }
  }
  return out;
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

/** "Question 3(b)" or "Questions 2, 5 and 7"; just a count when the numbers are not known. */
function namedQuestions(qs: { number?: string | null }[]): string {
  const nums = qs.map((q) => q.number?.trim()).filter((n): n is string => !!n);
  if (nums.length !== qs.length) return `${qs.length} question${qs.length === 1 ? "" : "s"}`;
  if (nums.length === 1) return `Question ${nums[0]}`;
  const shown = nums.length > 8 ? [...nums.slice(0, 8), `${nums.length - 8} more`] : nums;
  return `Questions ${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}

/**
 * Reasons a paper can't be marked ready yet (empty = ready). Each names the questions and where to fix
 * them, because they are shown to the teacher as they are: "every question has a region" told nobody which.
 */
export function readinessIssues(
  layoutMode: string,
  questions: { id: string; number?: string | null; mark_scheme: string; max_marks: number }[],
  regionCounts: Map<string, number>,
): string[] {
  const out: string[] = [];
  if (!questions.length) return ["Add at least one question"];
  const incomplete = questions.filter((q) => !q.mark_scheme.trim() || !(q.max_marks > 0));
  if (incomplete.length) out.push(`${namedQuestions(incomplete)} ${incomplete.length === 1 ? "needs" : "need"} a mark scheme and at least 1 mark (Answer key tab)`);
  if (layoutMode === "template") {
    const missing = questions.filter((q) => !(regionCounts.get(q.id) ?? 0));
    if (missing.length) out.push(`${namedQuestions(missing)} ${missing.length === 1 ? "has" : "have"} no answer region: draw one on the Answer regions tab`);
  }
  return out;
}
