/**
 * The picture of a drawn answer (typed-drawing.ts), made in the browser at hand-in: the part of the
 * question paper the drawing pad showed, with the student's crosses, lines and labels drawn on it, as
 * a JPEG like a scanned answer's crop. Loaded only on the typed-answers page.
 */
import { IMAGE_MAX_PX, type DrawItem } from "./typed-drawing";
import { drawStyle } from "./typed-drawing-style";

type Area = { x: number; y: number; w: number; h: number };

async function pageImage(url: string | null): Promise<ImageBitmap | null> {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await createImageBitmap(await res.blob());
  } catch {
    return null;
  }
}

/** The page as base64 JPEG, cut to `area`, with this page's items drawn on it. */
export async function drawnImage(url: string | null, aspect: number, page: number, area: Area, items: DrawItem[]): Promise<string> {
  const img = await pageImage(url);
  // Without the page (it could not be fetched) the drawing is still kept, on white, at A4 proportions.
  const pageW = img?.width ?? 1240, pageH = img?.height ?? Math.round(1240 * aspect);
  const sw = area.w * pageW, sh = area.h * pageH;
  const scale = Math.min(1.5, IMAGE_MAX_PX / Math.max(sw, sh));
  const cw = Math.max(1, Math.round(sw * scale)), ch = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement("canvas");
  canvas.width = cw; canvas.height = ch;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, cw, ch);
  if (img) { g.drawImage(img, area.x * pageW, area.y * pageH, sw, sh, 0, 0, cw, ch); img.close(); }
  const s = drawStyle(cw);
  const px = (x: number, y: number): [number, number] => [((x - area.x) / area.w) * cw, ((y - area.y) / area.h) * ch];
  g.strokeStyle = s.colour; g.fillStyle = s.colour; g.lineWidth = s.line; g.lineCap = "round"; g.lineJoin = "round";
  for (const it of items.filter((i) => i.page === page)) {
    if (it.kind === "cross") {
      const [u, v] = px(it.x, it.y);
      g.beginPath(); g.moveTo(u - s.cross, v - s.cross); g.lineTo(u + s.cross, v + s.cross); g.moveTo(u - s.cross, v + s.cross); g.lineTo(u + s.cross, v - s.cross); g.stroke();
    } else if (it.kind === "line") {
      g.beginPath();
      it.points.forEach((p, i) => { const [u, v] = px(p[0], p[1]); if (i) g.lineTo(u, v); else g.moveTo(u, v); });
      g.stroke();
    } else {
      const [u, v] = px(it.x, it.y);
      g.beginPath(); g.arc(u, v, s.line * 1.2, 0, Math.PI * 2); g.fill();
      g.font = `${s.font}px Arial, Helvetica, sans-serif`;
      const tx = u + s.cross * 0.8, ty = v + s.font * 0.35;
      g.save(); g.strokeStyle = "#fff"; g.lineWidth = s.font * 0.25; g.strokeText(it.text, tx, ty); g.restore();
      g.fillText(it.text, tx, ty);
    }
  }
  return canvas.toDataURL("image/jpeg", 0.85).replace(/^data:image\/jpeg;base64,/, "");
}
