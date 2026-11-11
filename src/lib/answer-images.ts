/** Shared booklet geometry: first answer starts at 40 mm on an A4 page. */
export const BOOKLET_HEADER_MM = 35;
export const BOOKLET_ANSWER_START_MM = 40;

/**
 * The two overlapping halves of a page that are sent for whole-page reading.
 *
 * Pages printed by Test-Marking carry the student's identity in the top and bottom 35 mm,
 * so that strip is cut off. Ordinary pages have no such strip, and what sits there
 * instead is often the printed question number: cutting it leaves the reader guessing
 * which question an answer belongs to. Those pages are sent whole.
 */
export function wholePageBands(identityBand = true) {
  const edge = identityBand ? BOOKLET_HEADER_MM / 297 : 0;
  return { top: { from: edge, to: 0.56 }, bottom: { from: 0.44, to: 1 - edge } };
}

/**
 * The whole pixel rows a band covers in an image `height` pixels tall.
 * It never runs past the last row. Rounding a band that ends at the bottom edge can overshoot by a
 * fraction of a pixel, and some browsers (Safari) then draw nothing at all, leaving a black image.
 */
export function bandRows(band: { from: number; to: number }, height: number): { y: number; h: number } {
  const y = Math.min(Math.max(0, height - 1), Math.max(0, Math.round(band.from * height)));
  const h = Math.max(1, Math.min(height - y, Math.round((band.to - band.from) * height)));
  return { y, h };
}

/**
 * Width in pixels of the small copy of a page's bottom half that the next page's reader is shown,
 * so it can tell which question continues onto a page that does not print the question number.
 * Small on purpose: only the printed layout has to be legible, not the handwriting.
 */
export const CONTEXT_WIDTH = 800;

/**
 * Whether a student's pages were printed by Test-Marking, so carry its identity strip.
 * One readable Test-Marking page stamp is enough: a page from the same set whose stamp
 * failed to scan still has the strip and must still lose it.
 */
export function hasIdentityBand(pageKinds: (string | null)[]): boolean {
  return pageKinds.includes("personalised");
}
