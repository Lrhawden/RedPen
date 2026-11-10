/** Conservative new-ink comparison between matching answer regions of a scan and blank paper. */
export interface InkMetrics { pixels: number; ratio: number }
export const AUTO_BLANK_MIN_INK_PIXELS = 8;
export const AUTO_BLANK_MIN_INK_RATIO = 0.0006;

const grey = (data: Uint8ClampedArray, i: number) => 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;

/**
 * Count dark marks absent from the template. Local contrast tolerates lighting changes;
 * a two-pixel template-ink neighbourhood tolerates small registration errors.
 */
export function newInkMetrics(scan: Uint8ClampedArray, blank: Uint8ClampedArray, w: number, h: number): InkMetrics {
  if (scan.length !== blank.length || scan.length !== w * h * 4) throw new Error("Blank comparison images must match");
  const s = new Float32Array(w * h), b = new Float32Array(w * h);
  for (let i = 0, p = 0; i < s.length; i++, p += 4) { s[i] = grey(scan, p); b[i] = grey(blank, p); }
  let pixels = 0, total = 0;
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const at = y * w + x;
    let mean = 0, n = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { mean += s[at + dy * w + dx]!; n++; }
    mean /= n;
    // Eight grey levels still counts faint pencil, but ignores flat lighting shifts and JPEG noise.
    if (mean - s[at]! < 8) { total++; continue; }
    let templateInk = false;
    for (let dy = -2; dy <= 2 && !templateInk; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (b[at + dy * w + dx]! < 215) { templateInk = true; break; }
    }
    if (!templateInk) pixels++;
    total++;
  }
  return { pixels, ratio: total ? pixels / total : 0 };
}

export function isAutoBlank(metrics: InkMetrics): boolean {
  return metrics.pixels < AUTO_BLANK_MIN_INK_PIXELS || metrics.ratio < AUTO_BLANK_MIN_INK_RATIO;
}
