import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import jpeg from "jpeg-js";
import { bitmapTurn, inkBitmap, quarterTurn, textTurn, type Bitmap } from "./text-orientation";

/** A made-up exam page (question text, tick boxes, dotted and ruled answer lines, typed "handwriting"), as a 150 dpi scan. */
const img = jpeg.decode(readFileSync(join(process.cwd(), "src/test/fixtures/printed-page.jpg")), { useTArray: true });
const page = inkBitmap(img.data, img.width, img.height);
const turns = (b: Bitmap, n: number) => { for (let i = 0; i < n; i++) b = quarterTurn(b); return b; };

/** The page tilted by a small angle, as a crooked feed. */
function tilted(b: Bitmap, deg: number): Bitmap {
  const t = Math.tan((deg * Math.PI) / 180), out = new Uint8Array(b.w * b.h);
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const sy = Math.round(y + (x - b.w / 2) * t);
    if (sy >= 0 && sy < b.h) out[y * b.w + x] = b.data[sy * b.w + x]!;
  }
  return { data: out, w: b.w, h: b.h };
}

describe("which way up a page is from its letters", () => {
  it("reads the page as scanned", () => {
    expect(textTurn(img.data, img.width, img.height)).toBe(0);
  });
  it("gives the clockwise turn that puts each quarter turn right", () => {
    // Turned n quarters clockwise, the page needs (4 - n) more to come back.
    expect(bitmapTurn(turns(page, 1))).toBe(270);
    expect(bitmapTurn(turns(page, 2))).toBe(180);
    expect(bitmapTurn(turns(page, 3))).toBe(90);
  });
  it("still reads a page fed a degree or two crooked", () => {
    expect(bitmapTurn(turns(tilted(page, 1.5), 2))).toBe(180);
    expect(bitmapTurn(tilted(page, -2))).toBe(0);
  });
  it("says nothing about a page with no lines of text", () => {
    const blank: Bitmap = { data: new Uint8Array(page.w * page.h), w: page.w, h: page.h };
    expect(bitmapTurn(blank)).toBeNull();
    const shapes = Uint8Array.from(blank.data);
    for (let y = 300; y < 900; y++) for (let x = 200; x < 1000; x++) if (Math.hypot(x - 600, y - 600) < 300 && Math.hypot(x - 600, y - 600) > 292) shapes[y * page.w + x] = 1;
    expect(bitmapTurn({ ...blank, data: shapes })).toBeNull();
  });
});
