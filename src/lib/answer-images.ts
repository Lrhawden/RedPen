/** Shared booklet geometry: first answer starts at 40 mm on an A4 page. */
export const BOOKLET_HEADER_MM = 35;
export const BOOKLET_ANSWER_START_MM = 40;
export function wholePageBands() {
  return { top: { from: BOOKLET_HEADER_MM / 297, to: 0.56 }, bottom: { from: 0.44, to: 1 - BOOKLET_HEADER_MM / 297 } };
}