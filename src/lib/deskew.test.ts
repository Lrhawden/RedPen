import { describe, expect, it } from "vitest";
import { MIN_SKEW_DEG, qrSkew, skewAngle, straightenBy, straightenPoint } from "./deskew";

/** A white w x h page with lines of "words" sloping by deg (clockwise positive), like a crooked scan. */
function page(deg: number, w = 700, h = 990, lines = 25): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4).fill(255);
  const t = Math.tan((deg * Math.PI) / 180);
  for (let k = 0; k < lines; k++) {
    const y0 = 80 + k * 34;
    for (let x = 60; x < w - 60; x++) {
      if (x % 50 > 40) continue; // gaps between words
      const yc = Math.round(y0 + (x - w / 2) * t);
      for (let dy = 0; dy < 3; dy++) {
        const y = yc + dy;
        if (y < 0 || y >= h) continue;
        const i = (y * w + x) * 4; px[i] = px[i + 1] = px[i + 2] = 20;
      }
    }
  }
  return px;
}

describe("skewAngle", () => {
  it.each([2, -3, 1.2, 4.5])("finds a slope of %s degrees", (deg) => {
    expect(Math.abs(skewAngle(page(deg), 700, 990)! - deg)).toBeLessThanOrEqual(0.1);
  });
  it("leaves a straight page alone", () => {
    expect(skewAngle(page(0), 700, 990)).toBe(0);
    expect(skewAngle(page(MIN_SKEW_DEG / 2), 700, 990)).toBe(0);
  });
  it("cannot tell on a blank page", () => {
    expect(skewAngle(new Uint8ClampedArray(700 * 990 * 4).fill(255), 700, 990)).toBeNull();
  });
});

describe("straightening", () => {
  it("levels a sloping line", () => {
    const deg = 3, t = Math.tan((deg * Math.PI) / 180);
    const a = straightenPoint({ x: 100, y: 400 }, 700, 990, deg), b = straightenPoint({ x: 600, y: 400 + 500 * t }, 700, 990, deg);
    expect(Math.abs(a.y - b.y)).toBeLessThan(0.01);
  });
  it("reads the skew from a QR code's top edge", () => {
    expect(qrSkew({ x: 0, y: 0 }, { x: 100, y: 100 * Math.tan(Math.PI / 90) })).toBeCloseTo(2, 5);
  });
  it("only straightens by a believable angle", () => {
    expect(straightenBy(null, false)).toBe(0);
    expect(straightenBy(0.1, true)).toBe(0);
    expect(straightenBy(2, false)).toBe(2);
    expect(straightenBy(7, false)).toBe(0);
    expect(straightenBy(7, true)).toBe(7);
  });
});
