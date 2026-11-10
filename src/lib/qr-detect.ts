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

/** Corners first (25% × 20%) at full resolution, then the whole page at 0.35, 0.6 and 1.0 scale. */
export function detectQr(data: Uint8ClampedArray, w: number, h: number) {
  const tryOne = (d: Uint8ClampedArray, dw: number, dh: number, ox: number, oy: number, f: number) => {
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
  return tryOne(data, w, h, 0, 0, 1);
}

