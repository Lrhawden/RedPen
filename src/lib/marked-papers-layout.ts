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
/** Original scanned pages attached at the end keep a narrow margin, because they are read, not written on. */
export const ORIGINAL_MARGIN = 15;

/**
 * Extended answers (see question-depth.ts) are the long written ones. Their block is allowed to
 * run over a page; every other question stays whole.
 */
export { EXTENDED_MIN_MARKS, isExtendedAnswer } from "./question-depth";

/** Size of an image scaled to the full width allowed, or to the height limit if that is reached first. */
export function fitImage(pxW: number, pxH: number, maxW: number, maxH: number): { w: number; h: number } {
  if (!(pxW > 0) || !(pxH > 0)) return { w: 0, h: 0 };
  const h = (pxH / pxW) * maxW;
  return h > maxH ? { w: (pxW / pxH) * maxH, h: maxH } : { w: maxW, h };
}

/**
 * How tall one line of handwriting is printed, in millimetres, measured from the top of the tallest
 * letters to the bottom of the lowest. 11 point type runs about 3.9 mm from ascender to descender,
 * so writing scaled to this sits comfortably beside the typed feedback instead of dwarfing it.
 */
export const HANDWRITING_LINE_MM = 4.2;

/** Share of dark pixels in each row of an RGBA image. Dark is below mid-grey. */
export function rowInk(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): number[] {
  const rows: number[] = [];
  for (let y = 0; y < h; y++) {
    let dark = 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]! < 140) dark++;
    }
    rows.push(w ? dark / w : 0);
  }
  return rows;
}

/**
 * The typical height in pixels of one line of writing, from each row's share of ink: the median
 * height of the bands of inked rows. A printed answer line (a row that is mostly ink) always ends a
 * band; specks shorter than 3 rows are ignored. Null when
 * there is no writing to measure.
 */
export function handwritingLineHeight(ink: number[]): number | null {
  const bands: number[] = [];
  let run = 0, gap = 0;
  const close = () => { if (run >= 3) bands.push(run); run = 0; gap = 0; };
  for (const v of ink) {
    // A printed answer line always ends a line of writing, so two lines are never measured as one.
    if (v >= 0.35) close();
    else if (v > 0.004) { run += gap + 1; gap = 0; }
    else if (run) { gap++; if (gap > 1) close(); }
  }
  close();
  if (!bands.length) return null;
  // With an even count take the larger middle band: small printed labels such as "(2)" pull the other way.
  const sorted = bands.sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

/**
 * Size of an answer image so its handwriting prints at HANDWRITING_LINE_MM a line, within the
 * width and height allowed. Without a measurable line it falls back to fitting the space, as before.
 */
export function fitHandwriting(pxW: number, pxH: number, linePx: number | null, maxW: number, maxH: number): { w: number; h: number } {
  if (!linePx || !(pxW > 0) || !(pxH > 0)) return fitImage(pxW, pxH, maxW, maxH);
  const mmPerPx = HANDWRITING_LINE_MM / linePx;
  const k = Math.min(1, maxW / (pxW * mmPerPx), maxH / (pxH * mmPerPx));
  return { w: pxW * mmPerPx * k, h: pxH * mmPerPx * k };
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
  // A tick-box question keeps its options on a last line for the reader and markers (mcq-options.ts); the sheet shows the student's own page.
  return text.replace(/^[ \t]*Options:.*$/gim, "").replace(/^\s*(\[[^\]\n]{1,40}\]\s*)+/, "").trim();
}

/** "Key word" for one term, "Key words" for several. */
export function keywordLine(keyword: string): string {
  const k = keyword.trim().replace(/[.;,\s]+$/, "");
  return k ? `${/[,;/]| and /.test(k) ? "Key words" : "Key word"}: ${k}` : "";
}

/**
 * "Act on your feedback": printed after What went well and Even better if, so the student acts on the
 * feedback at once. It lists the student's retry questions, each with lines to answer on, then one line
 * for the student's own target. The answer lines are dotted text, as on a typed worksheet, because the
 * sheet has no drawn rules or boxes. The whole block stays on one page.
 */
export const ACT_HEADING = "Act on your feedback";
export const EBI_TARGET = "My EBI target next time:";
/** Space for one handwritten line, wider than a line of type so a student can write on it. */
export const WRITING_LINE_H = 8;

/** Lines to answer a retry on: a calculation needs room for its working. */
export const answerLineCount = (type?: string | null) => (type === "calculation" ? 4 : 3);

export interface ActRow { kind: "heading" | "text" | "line"; text: string }
export interface Retry { number: string; text: string; type?: string | null | undefined }

/** The rows of the block, in order, or none when the student has no retry and no Even better if. */
export function actOnFeedbackRows(retries: Retry[], hasEbi: boolean): ActRow[] {
  const shown = retries.filter((r) => r.text.trim());
  if (!shown.length && !hasEbi) return [];
  const line: ActRow = { kind: "line", text: "" };
  return [
    { kind: "heading", text: ACT_HEADING },
    ...shown.flatMap((r) => [
      { kind: "text" as const, text: `${/^\d/.test(r.number) ? `Question ${r.number}` : r.number}, try this: ${r.text.trim()}` },
      ...Array.from({ length: answerLineCount(r.type) }, () => line),
    ]),
    { kind: "text", text: EBI_TARGET },
    line,
  ];
}

/** A row of spaced dots that fills `width`, given the width of one ". " pair in the font. */
export function dottedLine(width: number, pairWidth: number): string {
  if (!(width > 0) || !(pairWidth > 0)) return "";
  return ". ".repeat(Math.floor(width / pairWidth)).trimEnd();
}
