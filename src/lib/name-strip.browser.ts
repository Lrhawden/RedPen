/** Browser-only: the top strip of a scanned front page, where the name is written, as a small JPEG. */
import { NAME_STRIP } from "./name-sort";

/** Base64 JPEG of the top NAME_STRIP of the page, at most 900 pixels wide. Only this strip is ever sent for name reading. */
export async function nameStripJpeg(url: string): Promise<string> {
  const bmp = await createImageBitmap(await (await fetch(url)).blob());
  try {
    const k = Math.min(1, 900 / bmp.width);
    const w = Math.round(bmp.width * k), h = Math.round(bmp.height * NAME_STRIP * k);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, bmp.width, bmp.height * NAME_STRIP, 0, 0, w, h);
    return c.toDataURL("image/jpeg", 0.85).split(",")[1] ?? "";
  } finally { bmp.close(); }
}
