import { describe, expect, it } from "vitest";
import { STRIP_PAD, cutRows, stripHalf, stripRows } from "./answer-band";

describe("where a question sits on a whole page", () => {
  it("accepts a percentage range on either half", () => {
    expect(stripHalf({ image: 1, top: 45, bottom: 59 })).toBe(0);
    expect(stripHalf({ image: 2, top: 7, bottom: 30 })).toBe(1);
  });
  it("rejects positions that are not percentages, such as pixel values", () => {
    expect(stripHalf({ image: 1, top: 940, bottom: 1400 })).toBeNull();
    expect(stripHalf({ image: 1, top: 60, bottom: 101 })).toBeNull();
    expect(stripHalf({ image: 1, top: -1, bottom: 20 })).toBeNull();
  });
  it("rejects an unknown image, an empty or upside-down range, and missing values", () => {
    expect(stripHalf({ image: 3, top: 10, bottom: 20 })).toBeNull();
    expect(stripHalf({ image: 1, top: 50, bottom: 50 })).toBeNull();
    expect(stripHalf({ image: 1, top: 60, bottom: 40 })).toBeNull();
    expect(stripHalf({ image: 1, top: Number.NaN, bottom: 40 })).toBeNull();
    expect(stripHalf(null)).toBeNull();
    expect(stripHalf(undefined)).toBeNull();
  });
});

describe("the strip cut out for a question", () => {
  it("adds padding above and below the reported range", () => {
    expect(stripRows({ image: 1, top: 50, bottom: 60 }, 1000)).toEqual({ y0: 500 - STRIP_PAD * 1000, y1: 600 + STRIP_PAD * 1000 });
  });
  it("never runs off the image", () => {
    expect(stripRows({ image: 1, top: 0, bottom: 100 }, 1494)).toEqual({ y0: 0, y1: 1494 });
    expect(stripRows({ image: 2, top: 1, bottom: 99 }, 800)).toEqual({ y0: 0, y1: 800 });
  });
  it("cuts whole rows of pixels", () => {
    const width = 2, rgba = Uint8Array.from({ length: width * 4 * 5 }, (_, i) => Math.floor(i / (width * 4)));
    const out = cutRows(rgba, width, 1, 3);
    expect(out.length).toBe(width * 4 * 2);
    expect([...new Set(out)]).toEqual([1, 2]);
  });
});
