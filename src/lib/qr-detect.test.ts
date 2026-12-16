import { describe, expect, it } from "vitest";
import QRCode from "qrcode";
import { detectQr, stretched, thresholded } from "./qr-detect";
import { pagePayload, parseQr } from "./qr-payload";

/** A 1000 px page with a page stamp in its top-right corner, as grey `ink` on white, upside down if `turned`. */
function stampedPage(ink: number, turned: boolean) {
  const q = QRCode.create(pagePayload("3f2a1b7c-1111-4222-8333-123456789abc", "9e8d7c6b-1111-4222-8333-123456789abc", 2), { errorCorrectionLevel: "M" });
  const n = q.modules.size, W = 1000, H = 1414, px = 85, quiet = 2, cell = px / (n + 2 * quiet), x0 = W - 33 - px, y0 = 33;
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
    const mx = Math.floor(x / cell) - quiet, my = Math.floor(y / cell) - quiet;
    if (mx < 0 || my < 0 || mx >= n || my >= n || !q.modules.get(my, mx)) continue;
    const i = turned ? W * H - 1 - ((y0 + y) * W + x0 + x) : (y0 + y) * W + x0 + x;
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = ink;
  }
  return { data, W, H };
}

describe("reading a page stamp", () => {
  it("reads a faint stamp on a page that came through upside down", { timeout: 60000 }, () => {
    const p = stampedPage(205, true);
    const hit = detectQr(p.data, p.W, p.H);
    expect(parseQr(hit?.text)).toMatchObject({ t: "p", p: 2 });
    // The corners are where the code is: bottom left, its own top edge running right to left.
    expect(hit!.corners.tl.x).toBeGreaterThan(hit!.corners.tr.x);
    expect(hit!.corners.tl.y).toBeGreaterThan(1000);
  });
  it("darkens grey print and cuts a crop to black and white", () => {
    const grey = new Uint8ClampedArray([200, 200, 200, 255, 240, 240, 240, 255, 240, 240, 240, 255, 240, 240, 240, 255]);
    expect(stretched(grey)[0]).toBe(0);
    expect(Array.from(thresholded(grey)).filter((_, i) => i % 4 === 0)).toEqual([0, 255, 255, 255]);
  });
});
