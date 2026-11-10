/** Marked papers PDF: layout arithmetic. Pure; all lengths in millimetres. */

/** A4 with 25 mm margins, as a word-processed document has: content runs from TOP to BOTTOM and is CONTENT_W wide. */
export const PAGE_H = 297, MARGIN = 25, CONTENT_W = 160, TOP = MARGIN, BOTTOM = PAGE_H - MARGIN;
/** Body text is 11 point throughout; only the student's name is larger. LINE_H is 11 point at about 1.15 line spacing. */
export const BODY_PT = 11, NAME_PT = 16, FOOTER_PT = 9, LINE_H = 4.6;
/** How far below the top of its line a line of body text sits. */
export const BASELINE = 3.5;
/** The same gaps everywhere: after a paragraph, after an image, and between one question and the next. */
export const PARA_GAP = 2, IMAGE_GAP = 2, QUESTION_GAP = 8;
/** The footer (student, class, page number) sits in the bottom margin. */
export const FOOTER_Y = 287;
/** A typed-up answer is indented, so it reads as the student's words and not the teacher's. */
export const ANSWER_INDENT = 6;
/** A short answer's image stays compact. */
export const CROP_MAX_H = 70;
/** An extended answer's image may be this tall, so the handwriting stays legible. */
export const EXTENDED_MAX_H = 150;
/** Marks at which a question counts as extended even if it was not typed as one. */
export const EXTENDED_MIN_MARKS = 6;
/** Original scanned pages attached at the end keep a narrow margin, because they are read, not written on. */
export const ORIGINAL_MARGIN = 15;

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

/** Whether a block of this height has to start on a new page to stay in one piece. */
export function needsNewPage(y: number, height: number, top = TOP, bottom = BOTTOM): boolean {
  return y + height > bottom && y > top + 1;
}

/**
 * Which pieces of a question must share a page. A short question is one group, so it never splits.
 * An extended answer keeps its heading with the first piece of the answer and its feedback in one
 * piece; the rest of the answer may continue on the next page.
 */
export function questionGroups(head: number, answer: number[], feedback: number, extended: boolean): number[][] {
  const fb = feedback > 0 ? [feedback] : [];
  if (!extended) return [[head, ...answer, ...fb]];
  const groups = [[head, ...answer.slice(0, 1)], ...answer.slice(1).map((h) => [h])];
  if (fb.length) groups.push(fb);
  return groups;
}

export interface Placed { y: number; newPage: boolean }

/**
 * Stacks pieces of the given heights from `start`, one position per piece in order. A group moves
 * to a new page whole when it would run past the bottom. A group already at the top of a page is
 * never moved on, so one taller than the page cannot loop for ever.
 */
export function flowGroups(groups: number[][], start: number, top = TOP, bottom = BOTTOM): { placed: Placed[]; end: number } {
  let y = start;
  const placed: Placed[] = [];
  for (const group of groups) {
    const newPage = needsNewPage(y, group.reduce((n, h) => n + h, 0), top, bottom);
    if (newPage) y = top;
    for (const [i, h] of group.entries()) { placed.push({ y, newPage: newPage && i === 0 }); y += h; }
  }
  return { placed, end: y };
}

/**
 * The question's wording as printed on the student's sheet. Paper set-up sometimes puts a tag in
 * square brackets in front of its description ("[Standard tier] Name the state..."); that tag is
 * a note to the marker, so it is left off.
 */
export function printedQuestionText(text: string): string {
  return text.replace(/^\s*(\[[^\]\n]{1,40}\]\s*)+/, "").trim();
}

/** "Key word" for one term, "Key words" for several. */
export function keywordLine(keyword: string): string {
  const k = keyword.trim().replace(/[.;,\s]+$/, "");
  return k ? `${/[,;/]| and /.test(k) ? "Key words" : "Key word"}: ${k}` : "";
}
