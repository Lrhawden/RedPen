import jsQR from "jsqr";
import { parseQr } from "./qr-payload";
import type { Pt } from "./scan-analysis";

export function crop(src: Uint8ClampedArray, w: number, x0: number, y0: number, cw: number, ch: number) {
  const out = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) out.set(src.subarray(((y0 + y) * w + x0) * 4, ((y0 + y) * w + x0 + cw) * 4), y * cw * 4);
  return out;
}
export function scale(src: Uint8ClampedArray, w: number, h: number, f: number) {
  const sw = Math.max(1, Math.round(w * f)), sh = Math.max(1, Math.round(h * f));
  const out = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) {
    const yy = Math.min(h - 1, Math.floor(y / f));
    for (let x = 0; x < sw; x++) {
      const i = (yy * w + Math.min(w - 1, Math.floor(x / f))) * 4, o = (y * sw + x) * 4;
      out[o] = src[i]!; out[o + 1] = src[i + 1]!; out[o + 2] = src[i + 2]!; out[o + 3] = 255;
    }
  }
  return { data: out, w: sw, h: sh };
}

/** Each pixel's grey level, 0..255. */
function greys(src: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(src.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = 0.299 * src[i * 4]! + 0.587 * src[i * 4 + 1]! + 0.114 * src[i * 4 + 2]!;
  return out;
}

function toRgba(g: ArrayLike<number>): Uint8ClampedArray {
  const out = new Uint8ClampedArray(g.length * 4);
  for (let i = 0; i < g.length; i++) { out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = g[i]!; out[i * 4 + 3] = 255; }
  return out;
}

/** The darkest and lightest few per cent stretched to black and white: a faint or grey code made dark. */
export function stretched(src: Uint8ClampedArray): Uint8ClampedArray {
  const g = greys(src);
  const hist = new Uint32Array(256);
  for (const v of g) hist[Math.round(v)]!++;
  const at = (share: number) => { let n = 0; for (let v = 0; v < 256; v++) { n += hist[v]!; if (n >= g.length * share) return v; } return 255; };
  const lo = at(0.01), hi = at(0.6);
  if (hi - lo < 8) return src;
  return toRgba(Array.from(g, (v) => ((v - lo) / (hi - lo)) * 255));
}

/** Black and white at the one threshold that best splits the crop's greys (Otsu): blur and speckle cleaned off. */
export function thresholded(src: Uint8ClampedArray): Uint8ClampedArray {
  const g = greys(src);
  const hist = new Float64Array(256);
  for (const v of g) hist[Math.round(v)]!++;
  let sum = 0; for (let v = 0; v < 256; v++) sum += v * hist[v]!;
  let wB = 0, sumB = 0, best = -1, cut = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]!; if (!wB) continue;
    const wF = g.length - wB; if (!wF) break;
    sumB += t * hist[t]!;
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) { best = between; cut = t; }
  }
  return toRgba(Array.from(g, (v) => (v <= cut ? 0 : 255)));
}

/** Half size, each pixel the average of four: noise evened out. */
export function halved(src: Uint8ClampedArray, w: number, h: number) {
  const hw = Math.floor(w / 2), hh = Math.floor(h / 2), out = new Uint8ClampedArray(hw * hh * 4);
  for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) for (let c = 0; c < 3; c++) {
    const i = (yy: number, xx: number) => ((2 * y + yy) * w + 2 * x + xx) * 4 + c;
    out[(y * hw + x) * 4 + c] = (src[i(0, 0)]! + src[i(0, 1)]! + src[i(1, 0)]! + src[i(1, 1)]!) / 4;
  }
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return { data: out, w: hw, h: hh };
}

/**
 * Corners first (25% × 20%) at full resolution, then the whole page at 0.35, 0.6 and 1.0 scale. A code still
 * not read (faint toner, a blurred or speckled scan, a small print) is tried again in each corner, a larger
 * window this time, made darker, made black and white, evened out at half size and doubled in size.
 */
export interface QrHit { text: string; corners: { tl: Pt; tr: Pt; br: Pt; bl: Pt } }

export function detectQr(data: Uint8ClampedArray, w: number, h: number): QrHit | null {
  const tryOne = (d: Uint8ClampedArray, dw: number, dh: number, ox: number, oy: number, f: number): QrHit | null => {
    const r = jsQR(d, dw, dh, { inversionAttempts: "dontInvert" });
    if (!r || !parseQr(r.data)) return null;
    const m = (p: Pt) => ({ x: ox + p.x / f, y: oy + p.y / f });
    const l = r.location;
    return { text: r.data, corners: { tl: m(l.topLeftCorner), tr: m(l.topRightCorner), br: m(l.bottomRightCorner), bl: m(l.bottomLeftCorner) } };
  };
  const cw = Math.floor(w * 0.25), ch = Math.floor(h * 0.2);
  for (const [x0, y0] of [[w - cw, 0], [0, 0], [w - cw, h - ch], [0, h - ch]] as const) {
    const hit = tryOne(crop(data, w, x0, y0, cw, ch), cw, ch, x0, y0, 1);
    if (hit) return hit;
  }
  for (const f of [0.35, 0.6]) {
    const s = scale(data, w, h, f);
    const hit = tryOne(s.data, s.w, s.h, 0, 0, f);
    if (hit) return hit;
  }
  const whole = tryOne(data, w, h, 0, 0, 1);
  if (whole) return whole;
  return detectHard(data, w, h, tryOne);
}

type TryOne = (d: Uint8ClampedArray, dw: number, dh: number, ox: number, oy: number, f: number) => QrHit | null;

function detectHard(data: Uint8ClampedArray, w: number, h: number, tryOne: TryOne): QrHit | null {
  const cw = Math.floor(w * 0.32), ch = Math.floor(h * 0.24);
  for (const [x0, y0] of [[w - cw, 0], [0, 0], [w - cw, h - ch], [0, h - ch]] as const) {
    const c = crop(data, w, x0, y0, cw, ch);
    const dark = stretched(c);
    for (const d of [dark, thresholded(c)]) { const hit = tryOne(d, cw, ch, x0, y0, 1); if (hit) return hit; }
    const half = halved(dark, cw, ch);
    for (const d of [half.data, thresholded(half.data)]) { const hit = tryOne(d, half.w, half.h, x0, y0, 0.5); if (hit) return hit; }
    const big = scale(dark, cw, ch, 2);
    for (const d of [big.data, thresholded(big.data)]) { const hit = tryOne(d, big.w, big.h, x0, y0, 2); if (hit) return hit; }
  }
  return null;
}
