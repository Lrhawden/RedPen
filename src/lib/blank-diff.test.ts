import { describe, expect, it } from "vitest";
import { isAutoBlank, newInkMetrics, AUTO_BLANK_MIN_INK_RATIO } from "./blank-diff";

const image = (w: number, h: number, value = 255) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < d.length; i += 4) { d[i] = d[i + 1] = d[i + 2] = value; d[i + 3] = 255; }
  return d;
};
const line = (d: Uint8ClampedArray, w: number, y: number, value: number, x0 = 15, x1 = 45) => {
  for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = value; }
};

describe("blank paper difference thresholds", () => {
  it("treats identical blank regions as blank", () => {
    const d = image(60, 60);
    expect(isAutoBlank(newInkMetrics(d, d, 60, 60))).toBe(true);
  });
  it("counts faint pencil as new ink", () => {
    const blank = image(60, 60), scan = image(60, 60);
    line(scan, 60, 30, 225);
    const m = newInkMetrics(scan, blank, 60, 60);
    expect(m.ratio).toBeGreaterThan(AUTO_BLANK_MIN_INK_RATIO);
    expect(isAutoBlank(m)).toBe(false);
  });
  it("ignores printed lines with small registration movement", () => {
    const blank = image(60, 60), scan = image(60, 60);
    line(blank, 60, 30, 80); line(scan, 60, 31, 80);
    expect(isAutoBlank(newInkMetrics(scan, blank, 60, 60))).toBe(true);
  });
  it("does not turn uniform darker lighting into handwriting", () => {
    const blank = image(60, 60), scan = image(60, 60, 225);
    expect(isAutoBlank(newInkMetrics(scan, blank, 60, 60))).toBe(true);
  });
});
