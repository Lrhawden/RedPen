/** Shared booklet geometry: first answer starts at 40 mm on an A4 page. */
export const BOOKLET_HEADER_MM = 35;
export const BOOKLET_ANSWER_START_MM = 40;

/**
 * The two overlapping halves of a page that are sent for whole-page reading.
 *
 * Pages printed by ScanMark carry the student's identity in the top and bottom 35 mm,
 * so that strip is cut off. Ordinary pages have no such strip, and what sits there
 * instead is often the printed question number: cutting it leaves the reader guessing
 * which question an answer belongs to. Those pages are sent whole.
 */
export function wholePageBands(identityBand = true) {
  const edge = identityBand ? BOOKLET_HEADER_MM / 297 : 0;
  return { top: { from: edge, to: 0.56 }, bottom: { from: 0.44, to: 1 - edge } };
}

/**
 * Width in pixels of the small copy of a page's bottom half that the next page's reader is shown,
 * so it can tell which question continues onto a page that does not print the question number.
 * Small on purpose: only the printed layout has to be legible, not the handwriting.
 */
export const CONTEXT_WIDTH = 800;

/**
 * Whether a student's pages were printed by ScanMark, so carry its identity strip.
 * One readable ScanMark page stamp is enough: a page from the same set whose stamp
 * failed to scan still has the strip and must still lose it.
 */
export function hasIdentityBand(pageKinds: (string | null)[]): boolean {
  return pageKinds.includes("personalised");
}
