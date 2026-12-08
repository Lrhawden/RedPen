/**
 * Pure helpers for turning a Word document into a PDF in the browser (word-to-pdf.browser.ts).
 * A Word file holds no pages, only text and page breaks, so the rendered document can come out as one tall
 * strip. It is cut into A4 pages here, and each cut is moved up to a blank gap between lines where there is
 * one, so a line of text or a table row is not cut in half.
 */

/** A file the teacher may upload as Word. Only .docx: the old .doc format cannot be read in the browser. */
export const isWordFile = (f: { name: string }) => /\.docx$/i.test(f.name);
export const isOldWordFile = (f: { name: string }) => /\.doc$/i.test(f.name);

/** A4 height for a given width, in the same units. */
export const a4Height = (width: number) => Math.round((width * 297) / 210);

/**
 * Where to cut a strip `height` tall into pages at most `pageHeight` tall. `blank(y)` says whether row y
 * holds no ink. Each cut is the lowest blank row in the last `search` part of the page; with none, the cut is
 * made at the full page height. Returns the y of each cut, not including 0 or `height`.
 */
export function pageCuts(height: number, pageHeight: number, blank: (y: number) => boolean, search = 0.2): number[] {
  const cuts: number[] = [];
  if (pageHeight <= 0) return cuts;
  let top = 0;
  // A last bit shorter than 2% of a page is let run on: it is usually the strip's bottom margin.
  while (height - top > pageHeight * 1.02) {
    const limit = top + pageHeight;
    let cut = limit;
    for (let y = limit; y > limit - pageHeight * search; y--) if (blank(y)) { cut = y; break; }
    cuts.push(cut);
    top = cut;
  }
  return cuts;
}
