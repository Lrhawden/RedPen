/**
 * Whole-page reading has no answer regions, so the reader says where on the page each
 * question sits and that strip becomes the question's image. Pure; no I/O.
 */

/** Which half-page image (1 = top part, 2 = bottom part) and how far down it, as percentages of its height. */
export interface Where { image: number; top: number; bottom: number }

/** Extra kept above and below the reported strip, as a fraction of the image height, so a slightly tight answer is not clipped. */
export const STRIP_PAD = 0.04;

/** The half (0 = top, 1 = bottom) a position refers to, or null when the position can't be trusted. */
export function stripHalf(where: Where | null | undefined): 0 | 1 | null {
  if (!where) return null;
  const { image, top, bottom } = where;
  if (image !== 1 && image !== 2) return null;
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) return null;
  // Percentages only. Anything outside 0..100 means the reader answered in some other unit, so the strip would be wrong.
  if (top < 0 || bottom > 100 || bottom - top < 2) return null;
  return image === 1 ? 0 : 1;
}

/** Pixel rows to keep from a half-page image `height` pixels tall. */
export function stripRows(where: Where, height: number): { y0: number; y1: number } {
  const y0 = Math.max(0, Math.floor((where.top / 100 - STRIP_PAD) * height));
  const y1 = Math.min(height, Math.ceil((where.bottom / 100 + STRIP_PAD) * height));
  return { y0, y1 };
}

/** Rows y0..y1 of an RGBA image, as a view on the same pixels. */
export function cutRows(rgba: Uint8Array, width: number, y0: number, y1: number): Uint8Array {
  return rgba.subarray(y0 * width * 4, y1 * width * 4);
}
