/**
 * Drawn answers on the typed-answers page (typed-answers.ts): a graph or diagram question's box opens
 * a drawing pad over that part of the question paper, where the student plots crosses, draws lines
 * and places typed labels. Pure; no I/O.
 *
 * Every position is a fraction of the whole paper page (0..1), as answer regions are, so a drawing is
 * independent of screen size. Drawings are kept with the student's draft (under DRAWINGS_KEY) and, at
 * hand-in, the page with the drawing on it is cut out as an answer image for the markers, exactly as a
 * scanned drawing would be (graph and diagram answers are marked from the image).
 */

export type DrawItem =
  | { kind: "cross"; page: number; x: number; y: number }
  | { kind: "line"; page: number; points: [number, number][] }
  | { kind: "label"; page: number; x: number; y: number; text: string };

/** One question's drawing: its items, in the order drawn (Undo takes the last off). */
export type Drawings = Record<string, DrawItem[]>;

/** Where drawings sit in typed_links.draft, beside the typed text keyed by question id. */
export const DRAWINGS_KEY = "_drawings";
export const MAX_ITEMS = 300;
export const MAX_POINTS = 1500;
export const MAX_LABEL = 80;
/** Longest side of a drawn answer's image, in pixels: about a scan's crop at 200 dpi. */
export const IMAGE_MAX_PX = 1400;
/** At most this many bytes per image, and images per hand-in. */
export const MAX_IMAGE_BYTES = 1_500_000;
export const MAX_IMAGES = 24;

/** Questions answered by drawing: graphs and diagrams that have a box on a page. */
export const drawsAnswer = (q: { type: string | null; regions: unknown[] }) => q.type === "graph_diagram" && q.regions.length > 0;

const frac = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null);
const pageNo = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 500 ? v : null);

/** A drawing as sent by a browser, kept only where every field is sound; anything else is dropped. */
export function cleanDrawing(raw: unknown): DrawItem[] {
  if (!Array.isArray(raw)) return [];
  const out: DrawItem[] = [];
  for (const it of raw.slice(0, MAX_ITEMS)) {
    if (!it || typeof it !== "object") continue;
    const o = it as Record<string, unknown>;
    const page = pageNo(o["page"]);
    if (page == null) continue;
    if (o["kind"] === "cross" || o["kind"] === "label") {
      const x = frac(o["x"]), y = frac(o["y"]);
      if (x == null || y == null) continue;
      if (o["kind"] === "cross") { out.push({ kind: "cross", page, x, y }); continue; }
      const text = typeof o["text"] === "string" ? o["text"].replace(/\s+/g, " ").trim().slice(0, MAX_LABEL) : "";
      if (text) out.push({ kind: "label", page, x, y, text });
    } else if (o["kind"] === "line" && Array.isArray(o["points"])) {
      const points: [number, number][] = [];
      for (const p of (o["points"] as unknown[]).slice(0, MAX_POINTS)) {
        if (!Array.isArray(p)) continue;
        const x = frac(p[0]), y = frac(p[1]);
        if (x != null && y != null) points.push([x, y]);
      }
      if (points.length >= 2) out.push({ kind: "line", page, points });
    }
  }
  return out;
}

/** Every question's drawing, for the paper's own questions only. */
export function cleanDrawings(raw: unknown, questionIds: Iterable<string>): Drawings {
  const out: Drawings = {};
  if (!raw || typeof raw !== "object") return out;
  for (const id of questionIds) {
    const d = cleanDrawing((raw as Record<string, unknown>)[id]);
    if (d.length) out[id] = d;
  }
  return out;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * What a drawing holds, in words, for the reading the markers and the teacher see beside its image:
 * "[drawn: 6 crosses, 1 line; labels: "anode", "cathode"]". Empty when nothing is drawn.
 */
export function drawingSummary(items: DrawItem[]): string {
  if (!items.length) return "";
  const crosses = items.filter((i) => i.kind === "cross").length;
  const lines = items.filter((i) => i.kind === "line").length;
  const labels = items.filter((i): i is Extract<DrawItem, { kind: "label" }> => i.kind === "label").map((l) => `"${l.text.replace(/"/g, "'")}"`);
  const parts = [crosses ? plural(crosses, "cross", "crosses") : "", lines ? plural(lines, "line") : ""].filter(Boolean).join(", ");
  return `[drawn on the paper: ${[parts, labels.length ? `labels: ${labels.join(", ")}` : ""].filter(Boolean).join("; ")}]`;
}

/** The reading kept for a drawn answer: what was drawn, then anything the student typed. */
export function drawnTranscription(items: DrawItem[], typed: string): string {
  return [drawingSummary(items), typed.trim()].filter(Boolean).join("\n");
}

/**
 * The part of the page a drawing pad shows and its image is cut from: the answer box with room
 * around it for the axes' numbers and labels, which usually sit just outside the grid.
 */
export function drawingArea(r: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } {
  // More room on the left, where a y-axis's numbers and its label are printed.
  const padX = Math.max(0.06, r.w * 0.08), padY = Math.max(0.035, r.h * 0.06);
  const x0 = Math.max(0, r.x - padX * 1.6), y0 = Math.max(0, r.y - padY);
  const x1 = Math.min(1, r.x + r.w + padX * 0.5), y1 = Math.min(1, r.y + r.h + padY * 1.6);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** The base64 of a JPEG, checked: right header, not too big. Null if it is anything else. */
export function jpegBytes(base64: string): Uint8Array | null {
  const clean = base64.replace(/^data:image\/jpeg;base64,/, "");
  if (!/^[A-Za-z0-9+/]+=*$/.test(clean) || clean.length > (MAX_IMAGE_BYTES * 4) / 3 + 4) return null;
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? bytes : null;
}
