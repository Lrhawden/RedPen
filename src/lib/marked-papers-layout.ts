/** Marked papers PDF: layout arithmetic. Pure; all lengths in millimetres. */

/** A4 with 15 mm margins: content runs from TOP to BOTTOM and is CONTENT_W wide. */
export const PAGE_H = 297, MARGIN = 15, CONTENT_W = 180, TOP = MARGIN, BOTTOM = PAGE_H - MARGIN;
/** The coloured mark box on the right of a question. */
export const MARK_W = 22;
/** A short answer's image sits beside the mark box and stays compact. */
export const CROP_W = CONTENT_W - MARK_W - 4, CROP_MAX_H = 70;
/** An extended answer's image takes the full width, and up to this height, so the handwriting stays legible. */
export const EXTENDED_MAX_H = 150;
/** Marks at which a question counts as extended even if it was not typed as one. */
export const EXTENDED_MIN_MARKS = 6;

/**
 * Extended answers are the long written ones: typed "extended" when the paper was read, or worth
 * six marks or more. Their block is allowed to run over a page; every other question stays whole.
 */
export function isExtendedAnswer(q: { type?: string | null; max_marks: number }): boolean {
  return q.type === "extended" || q.max_marks >= EXTENDED_MIN_MARKS;
}

/** Size of an image scaled to the full width allowed, or to the height limit if that is reached first. */
export function fitImage(pxW: number, pxH: number, maxW: number, maxH: number): { w: number; h: number } {
  if (!(pxW > 0) || !(pxH > 0)) return { w: 0, h: 0 };
  const h = (pxH / pxW) * maxW;
  return h > maxH ? { w: (pxW / pxH) * maxH, h: maxH } : { w: maxW, h };
}

export interface Placed { y: number; newPage: boolean }

/**
 * Stacks pieces of the given heights from `start`, starting a new page whenever the next piece
 * would run past the bottom. A piece already at the top of a page is never moved on, so a piece
 * taller than the page cannot loop for ever.
 */
export function flowPieces(heights: number[], start: number, top = TOP, bottom = BOTTOM): { placed: Placed[]; end: number } {
  let y = start;
  const placed: Placed[] = [];
  for (const h of heights) {
    const newPage = y + h > bottom && y > top;
    if (newPage) y = top;
    placed.push({ y, newPage });
    y += h;
  }
  return { placed, end: y };
}

/** Whether a block of this height has to start on a new page to stay in one piece. */
export function needsNewPage(y: number, height: number, top = TOP, bottom = BOTTOM): boolean {
  return y + height > bottom && y > top + 1;
}
