/**
 * Options every pdf.js document must be opened with. Pure, so it can be tested.
 *
 * pdf.js fetches these files when a PDF needs them. Without wasmUrl it cannot decode the JBIG2
 * images that office photocopiers produce, and every page of such a scan renders blank.
 * The files are copied from the pdfjs-dist package into public/pdfjs by scripts/copy-pdfjs.mjs.
 */
export const PDFJS_FOLDERS = ["wasm", "standard_fonts", "cmaps", "iccs"] as const;

export const PDF_DOCUMENT_OPTIONS = {
  wasmUrl: "/pdfjs/wasm/",
  standardFontDataUrl: "/pdfjs/standard_fonts/",
  cMapUrl: "/pdfjs/cmaps/",
  cMapPacked: true,
  iccUrl: "/pdfjs/iccs/",
} as const;

export const UNREADABLE_SCAN_MESSAGE = "We couldn't read the images in this scan. Try scanning again in greyscale.";

/**
 * True when a batch produced pages and every one of them looks blank. That is far more likely to be
 * images the browser could not decode than a teacher uploading nothing but blank paper.
 */
export function everyPageBlank(blank: boolean[]): boolean {
  return blank.length > 0 && blank.every(Boolean);
}
