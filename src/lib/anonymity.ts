/**
 * Keeping students unidentifiable to the AI. Pure; no I/O.
 *
 * The schools' rule (owner's decision, always on, not a setting): nothing sent to Claude may identify
 * a student. Text never carries names (privacy-audit.test.ts). Images are the risk, because a picture
 * of a page shows whatever a student wrote on it, and students write their names wherever they like
 * on the front page. So:
 * - a student is known on paper by a short code (studentCodes), printed beside the QR code on every
 *   page in place of the name; only the cover sheet, which is never sent, carries the name;
 * - on the paper's front pages (frontPages) every mark the student made outside the answer boxes is
 *   whited out (strayInk) before any image of the page is made, and the answer boxes are not grown
 *   to take in nearby writing; where that cannot be done, no whole-page image of it is made at all;
 * - on a paper read as whole pages, which has no blank paper to compare with, a student's first page
 *   is never sent;
 * - names are never read by the AI, and pages are never put in order by it.
 */
import type { Blob, Rect } from "./ink-fit";

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A student's short code from their id: letters and digits that cannot be confused (no I, L, O, U). */
export function studentCode(id: string, length = 4): string {
  const hex = id.replace(/[^0-9a-f]/gi, "").toLowerCase();
  let bits = "";
  for (const ch of hex) bits += parseInt(ch, 16).toString(2).padStart(4, "0");
  let out = "";
  for (let i = 0; i + 5 <= bits.length && out.length < length; i += 5) out += CROCKFORD[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}

/** Codes for a class: four characters each, longer for any that would otherwise be the same. */
export function studentCodes(ids: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (let length = 4; length <= 8; length++) {
    const pending = ids.filter((id) => !out.has(id));
    if (!pending.length) break;
    const counts = new Map<string, number>();
    for (const id of ids) { const c = out.get(id) ?? studentCode(id, length); counts.set(c, (counts.get(c) ?? 0) + 1); }
    for (const id of pending) { const c = studentCode(id, length); if (counts.get(c) === 1 || length === 8) out.set(id, c); }
  }
  return out;
}

/**
 * The pages where students write their name: page 1, and the first page with answer spaces (a booklet's
 * cover is page 1 and its first questions follow; a paper like CP2 prints "Name" above question 1).
 */
export function frontPages(answerPages: number[]): Set<number> {
  const withAnswers = answerPages.filter((n) => Number.isInteger(n) && n > 0);
  return new Set([1, ...(withAnswers.length ? [Math.min(...withAnswers)] : [])]);
}

/** How far outside an answer box writing still counts as part of the answer: about 3 mm on A4. */
export const BOX_MARGIN = 0.012;

/**
 * The student's marks on a front page that lie outside every answer box: a name, a class, a doodle.
 * They are whited out. Writing that overlaps a box (with BOX_MARGIN round it) is kept as the answer.
 * All positions are fractions of the page.
 */
export function strayInk(blobs: Blob[], boxes: Rect[], margin = BOX_MARGIN): Blob[] {
  const near = (b: Blob, r: Rect) => b.x1 >= r.x - margin && b.x0 <= r.x + r.w + margin && b.y1 >= r.y - margin && b.y0 <= r.y + r.h + margin;
  return blobs.filter((b) => !boxes.some((r) => near(b, r)));
}
