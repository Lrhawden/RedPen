/** QR payloads printed on cover sheets ("c") and personalised pages ("p"). */
export type CoverPayload = { v: 1; t: "c"; a: string; s: string };
export type PagePayload = { v: 1; t: "p"; a: string; s: string; p: number };
export type QrPayload = CoverPayload | PagePayload;

export const coverPayload = (a: string, s: string) => JSON.stringify({ v: 1, t: "c", a, s });
export const pagePayload = (a: string, s: string, p: number) => JSON.stringify({ v: 1, t: "p", a, s, p });

/** Parse a scanned QR string; returns null for anything that isn't a valid v=1 Test-Marking payload. */
export function parseQr(text: string | null | undefined): QrPayload | null {
  if (!text) return null;
  let o: unknown;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== "object") return null;
  const r = o as { v?: unknown; t?: unknown; a?: unknown; s?: unknown; p?: unknown };
  if (r.v !== 1 || typeof r.a !== "string" || typeof r.s !== "string" || !r.a || !r.s) return null;
  if (r.t === "c") return { v: 1, t: "c", a: r.a, s: r.s };
  if (r.t === "p" && typeof r.p === "number" && Number.isInteger(r.p) && r.p >= 1) return { v: 1, t: "p", a: r.a, s: r.s, p: r.p };
  return null;
}
