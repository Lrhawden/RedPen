/**
 * The print-room file: every student's set in one PDF, laid out so the copier can finish each set
 * on its own with one "staple every N sheets" setting. Pure arithmetic; the PDF work is in
 * printables.browser.ts.
 *
 * - Stapled: each set is padded with blank pages so every set is the same length and, double-sided,
 *   starts on a fresh sheet (otherwise a student's first page lands on the back of the last student's).
 * - Booklet: each set is padded to a multiple of 4 and laid out two A4 pages to an A3 side in
 *   saddle-stitch order, so the print room prints double-sided on A3 and folds and staples every N sheets.
 * Padding pages carry no QR code; they come back blank and are filed as blank when scanned.
 */

export type PrintFinish = "staple" | "booklet" | "none";
export interface PrintRoomOptions { finish: PrintFinish; doubleSided: boolean }

/** Pages each student's set is padded to. A booklet is always double-sided. */
export function paddedPages(pages: number, opt: PrintRoomOptions): number {
  if (pages <= 0) return 0;
  if (opt.finish === "booklet") return Math.ceil(pages / 4) * 4;
  return opt.doubleSided ? Math.ceil(pages / 2) * 2 : pages;
}

/** Sheets of paper in one student's set once printed. */
export function sheetsPerSet(pages: number, opt: PrintRoomOptions): number {
  const padded = paddedPages(pages, opt);
  if (opt.finish === "booklet") return padded / 4;
  return opt.doubleSided ? padded / 2 : padded;
}

/**
 * Saddle-stitch order for a booklet of `pages` pages (a multiple of 4), as printed sides in order:
 * front of sheet 1, back of sheet 1, front of sheet 2, and so on. Each side is [left, right] page
 * numbers from 1; folded and stapled, the pages read 1, 2, 3 ... in order.
 */
export function bookletSides(pages: number): [number, number][] {
  if (pages <= 0 || pages % 4 !== 0) throw new Error("A booklet needs a multiple of 4 pages");
  const sides: [number, number][] = [];
  for (let sheet = 0; sheet < pages / 4; sheet++) {
    sides.push([pages - 2 * sheet, 2 * sheet + 1]);
    sides.push([2 * sheet + 2, pages - 2 * sheet - 1]);
  }
  return sides;
}

/** What the print room needs to set, in plain words. */
export function printInstructions(students: number, pages: number, opt: PrintRoomOptions): string {
  const sheets = sheetsPerSet(pages, opt);
  const set = `${students} student${students === 1 ? "" : "s"} x ${paddedPages(pages, opt)} pages`;
  if (opt.finish === "booklet") return `${set} - A3 double-sided flip on short edge - fold and staple every ${sheets} sheet${sheets === 1 ? "" : "s"}`;
  const sides = opt.doubleSided ? "double-sided" : "single-sided";
  if (opt.finish === "staple" && sheets > 1) return `${set} - A4 ${sides} - staple top left every ${sheets} sheets`;
  return `${set} - A4 ${sides} - no staples`;
}

/** The download's file name, which carries the instructions so nothing else needs sending. */
export function printRoomFileName(base: string, students: number, pages: number, opt: PrintRoomOptions): string {
  const safe = (t: string) => t.replace(/[^\w\- ]+/g, "").replace(/\s+/g, " ").trim();
  return `${safe(base) || "assessment"} - ${safe(printInstructions(students, pages, opt))}.pdf`;
}
