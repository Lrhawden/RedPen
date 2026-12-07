/**
 * Pure: how to cut one big scanned PDF into parts small enough to upload. A copier that scans a whole class
 * as one PDF can make a file far bigger than storage takes in one go (owner's report, December 2026: the
 * school's class scan had to be split by hand before it would upload). Parts keep the page order, and
 * pages are matched to students by their QR codes afterwards, so where the cut falls does not matter.
 */
export const PART_LIMIT_BYTES = 40 * 1024 * 1024;

/** Page ranges [from, to) for each part, sharing the pages out evenly so every part is about the same size. */
export function planParts(bytes: number, pages: number, limit = PART_LIMIT_BYTES): [number, number][] {
  if (pages <= 0) return [];
  if (bytes <= limit) return [[0, pages]];
  // Aim a little under the limit: a part's size is not exactly its share of the pages.
  const parts = Math.min(pages, Math.ceil(bytes / (limit * 0.8)));
  const out: [number, number][] = [];
  for (let i = 0; i < parts; i++) out.push([Math.floor((i * pages) / parts), Math.floor(((i + 1) * pages) / parts)]);
  return out;
}

/** "class scan.pdf" part 2 of 5 → "class scan part 2 of 5.pdf" (numbers padded so the parts sort in order). */
export function partName(name: string, i: number, total: number): string {
  const base = name.replace(/\.pdf$/i, "");
  const w = String(total).length;
  return `${base} part ${String(i + 1).padStart(w, "0")} of ${total}.pdf`;
}
