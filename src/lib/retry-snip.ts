/**
 * "Try it again": the part of the blank question paper that holds one question, so a student can answer
 * it again on the back of their concise sheet, and the answers printed on slips for marking in class.
 * Pure: fractions of the page in, fractions out. The images are cut in concise.browser.ts.
 */
import type { Rect } from "./regions";

export interface SnipRegion extends Rect { question_id: string; page_number: number }
export interface Snip { page_number: number; rect: Rect }

/** Where a snip starts when nothing on the page comes before the question: below the page's header. */
export const SNIP_TOP = 0.045;
/** The page's footer ("Turn over", page number, barcode) is left out. */
export const SNIP_BOTTOM = 0.955;
/** Left and right edges of a snip: the whole width of the print, with the paper's own margins trimmed. */
export const SNIP_LEFT = 0.03, SNIP_RIGHT = 0.97;
/** Room left below the last answer box, and above the question (so the line above is not cut through). */
export const SNIP_PAD = 0.008;

/**
 * The pieces of the question paper that show one question: one per page its answer boxes are on, the full
 * width of the print, from the end of the previous question's last answer box on that page (or the top of
 * the page) to the end of its own last box. That takes in the printed question, its diagram and the empty
 * answer space. `order` is the paper's question ids in printed order. A question with no answer boxes (a
 * paper set up without its question paper) has no snip.
 *
 * Known gap: a shared stem printed above part (a) is not repeated for a later part, as on the paper itself.
 */
export function questionSnips(questionId: string, order: string[], regions: SnipRegion[]): Snip[] {
  const own = regions.filter((r) => r.question_id === questionId && r.w > 0 && r.h > 0);
  const at = order.indexOf(questionId);
  const earlier = new Set(at < 0 ? [] : order.slice(0, at));
  const pages = [...new Set(own.map((r) => r.page_number))].sort((a, b) => a - b);
  return pages.map((page) => {
    const boxes = own.filter((r) => r.page_number === page);
    const firstTop = Math.min(...boxes.map((r) => r.y));
    const bottom = Math.min(SNIP_BOTTOM, Math.max(...boxes.map((r) => r.y + r.h)) + SNIP_PAD);
    // The last earlier question's box that ends above this question's first box.
    const before = regions
      .filter((r) => r.page_number === page && earlier.has(r.question_id) && r.y + r.h <= firstTop + SNIP_PAD)
      .map((r) => r.y + r.h);
    const top = Math.min(firstTop - SNIP_PAD, before.length ? Math.max(...before) + SNIP_PAD : SNIP_TOP);
    const y = Math.max(0, top);
    return { page_number: page, rect: { x: SNIP_LEFT, y, w: SNIP_RIGHT - SNIP_LEFT, h: Math.max(0, bottom - y) } };
  }).filter((s) => s.rect.h > 0);
}

/**
 * The mark scheme as printed on an answer slip: the scheme's own lines, without the note set-up adds when the
 * paper and the mark scheme give different marks (mark-note.ts), which is for the marker, not the class.
 */
export function slipScheme(markScheme: string): string {
  return markScheme.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() && !/^\s*Mark scheme note:/i.test(l)).join("\n").trim();
}

/** A mark scheme longer than this is not printed on a slip: a partner cannot mark from a page of exam-board wording. */
export const SLIP_SCHEME_MAX = 500;

/**
 * What the partner marks the test question from on an answer slip: the breakdown's "What full marks looks
 * like" lines (plain words, marks on each point, levels described). A breakdown from before them falls back to
 * the mark scheme when it is short, else the model answer, so a level-marked question never fills the slip
 * with the board's general wording.
 */
export function slipMarking(markPoints: readonly string[], modelAnswer: string, markScheme: string): string {
  const points = markPoints.map((l) => l.trim()).filter(Boolean);
  if (points.length) return points.join("\n");
  const scheme = slipScheme(markScheme);
  if (scheme.length > SLIP_SCHEME_MAX && modelAnswer.trim()) return modelAnswer.trim();
  return scheme;
}
