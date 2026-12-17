import { bookletSides } from "./print-room";
import type { QrPayload } from "./qr-payload";

export const BLANK_BORDER = 0.04;
export const BLANK_DARK = 160;
export const BLANK_RATIO = 0.0025;

/** Share of dark pixels in an RGBA buffer, ignoring a border. */
export function darkRatio(data: Uint8ClampedArray, w: number, h: number, border = BLANK_BORDER, threshold = BLANK_DARK): number {
  const bx = Math.floor(w * border), by = Math.floor(h * border);
  let dark = 0, total = 0;
  for (let y = by; y < h - by; y++) {
    for (let x = bx; x < w - bx; x++) {
      const i = (y * w + x) * 4;
      const g = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
      if (g < threshold) dark++;
      total++;
    }
  }
  return total ? dark / total : 0;
}
export const isBlank = (data: Uint8ClampedArray, w: number, h: number) => darkRatio(data, w, h) < BLANK_RATIO;

export interface Pt { x: number; y: number }

/** Clockwise rotation (0/90/180/270) to apply so the QR reads upright, from its top-left and top-right corners. */
export function rotationFromCorners(tl: Pt, tr: Pt): 0 | 90 | 180 | 270 {
  const deg = (Math.atan2(tr.y - tl.y, tr.x - tl.x) * 180) / Math.PI; // 0 = upright, 90 = top edge points down
  const q = ((Math.round(deg / 90) % 4) + 4) % 4; // page is rotated q*90 clockwise
  return ([0, 270, 180, 90] as const)[q]!;
}

/** Map a point in a w×h image into the image rotated clockwise by deg. */
export function rotatePoint(p: Pt, w: number, h: number, deg: 0 | 90 | 180 | 270): Pt {
  if (deg === 90) return { x: h - p.y, y: p.x };
  if (deg === 180) return { x: w - p.x, y: h - p.y };
  if (deg === 270) return { x: p.y, y: w - p.x };
  return p;
}

/** Axis-aligned bounding box of points, as fractions of a w×h page. */
export function boxOf(points: Pt[], w: number, h: number) {
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return { x: x0 / w, y: y0 / h, w: (Math.max(...xs) - x0) / w, h: (Math.max(...ys) - y0) / h };
}

export type PageKind = "cover" | "personalised" | "answer" | "blank" | "unassigned" | "extra";
/**
 * spread: which scanned side this page was cut from, and whether it is the left (0) or right (1) half as
 * scanned; turned if the side came through upside down and was turned upright, so its left half is the
 * sheet's right-hand page. match: the paper page its print matches (page-match.ts), when that is clear.
 */
export interface AnalysedPage { qr: QrPayload | null; blank: boolean; spread?: { source: number; side: 0 | 1; turned?: boolean } | null; match?: number | null }
export interface Assigned { kind: PageKind; student_id: string | null; template_page_number: number | null; flags: string[] }

/** Flags set by assignPages, cleared before pages are assigned again. */
export const ASSIGNMENT_FLAGS = ["other_assessment", "unknown_student", "printed_for_other_assessment"];

/**
 * Assign pages in scan order. Personalised QR → that student and page. Cover → starts that
 * student's sequence; following non-blank pages without a QR are numbered 1, 2, 3…
 * When everything between a cover and the next QR code was cut from A3 sides, those pages are
 * numbered in the order the sheets were printed in (spreadPageNumbers), never across a QR code.
 *
 * A sheet printed for another assessment still belongs to its student when that student is in this
 * class (a test is often set up again after its sheets were printed): it is assigned and marked
 * "printed_for_other_assessment" so the teacher can check it is the right test. Only a student who
 * is not in this class leaves the page unassigned.
 */
export function assignPages(pages: AnalysedPage[], assessmentId: string, studentIds: Set<string>, paperPages: number | null = null, gap?: GapHints): Assigned[] {
  let current: string | null = null;
  let counter = 0;
  let run: number[] | null = null;
  const runs: number[][] = [];
  const out = pages.map((pg, i): Assigned => {
    const qr = pg.qr;
    if (qr && !studentIds.has(qr.s)) return { kind: "unassigned", student_id: null, template_page_number: null, flags: [qr.a !== assessmentId ? "other_assessment" : "unknown_student"] };
    const flags = qr && qr.a !== assessmentId ? ["printed_for_other_assessment"] : [];
    if (qr?.t === "c") { current = qr.s; counter = 0; run = []; runs.push(run); return { kind: "cover", student_id: qr.s, template_page_number: null, flags }; }
    if (qr?.t === "p") { current = qr.s; counter = qr.p; run = null; return { kind: "personalised", student_id: qr.s, template_page_number: qr.p, flags }; }
    if (pg.blank) { run?.push(i); return { kind: "blank", student_id: current, template_page_number: null, flags: [] }; }
    if (!current) return { kind: "unassigned", student_id: null, template_page_number: null, flags: [] };
    counter++;
    run?.push(i);
    return { kind: "answer", student_id: current, template_page_number: counter, flags: [] };
  });
  for (const members of runs) {
    // A blank page that was not cut from a side (the back of a cover sheet) is not part of the booklet.
    const halves = members.filter((i) => pages[i]!.spread || !pages[i]!.blank);
    const sides: [boolean, boolean][] = [], matched: [number | null, number | null][] = [], turned: boolean[] = [];
    let whole = halves.length > 0 && halves.length % 2 === 0;
    for (let k = 0; whole && k < halves.length; k += 2) {
      const left = pages[halves[k]!]!, right = pages[halves[k + 1]!]!;
      if (left.spread?.side !== 0 || right.spread?.side !== 1 || left.spread.source !== right.spread.source) { whole = false; break; }
      // A side that came through upside down has been turned upright, so its halves are the sheet's pages the other way round.
      const [a, b] = left.spread.turned ? [right, left] : [left, right];
      sides.push([a.blank, b.blank]);
      matched.push([a.blank ? null : a.match ?? null, b.blank ? null : b.match ?? null]);
      turned.push(!!left.spread.turned);
    }
    const numbers = whole ? spreadPageNumbers(sides, matched) : null;
    if (numbers) {
      // A blank half keeps its place in the booklet too, so the split check can show it where it belongs
      // and a page wrongly taken for blank can be put back under its own number.
      halves.forEach((i, k) => { if (out[i]!.kind === "answer" || out[i]!.kind === "blank") out[i]!.template_page_number = numbers[k >> 1]![turned[k >> 1] ? 1 - (k & 1) : k & 1]!; });
      continue;
    }
    // Loose pages, or sides that do not make a whole booklet: numbered with their blank pages in place
    // when the set is the paper's length (looseNumbers), and a page whose print names it takes that number.
    const loose = members.filter((i) => out[i]!.kind === "answer" || out[i]!.kind === "blank");
    const placed = looseNumbers(loose.map((i) => out[i]!.kind === "blank"), loose.map((i) => pages[i]!.match ?? null), paperPages, 1, gap);
    loose.forEach((i, k) => { out[i]!.template_page_number = placed[k]!; });
  }
  return out;
}

/**
 * Problems with one student's pages. expected = paper page count (null in whole-page mode).
 * `needed` is the paper pages that have somewhere to write an answer. When it is given, only those can
 * be missing and the page count is not compared: a paper's cover and its own blank pages hold no
 * answers, and a booklet's padding pages are not part of the paper, so their absence (or presence) is
 * no problem. Without it every page from 1 to `expected` is wanted.
 */
export function splitIssues(numbers: (number | null)[], expected: number | null, needed?: ReadonlySet<number>) {
  const nums = numbers.filter((n): n is number => n != null);
  const seen = new Set<number>(), dup = new Set<number>();
  for (const n of nums) (seen.has(n) ? dup : seen).add(n);
  const missing: number[] = [];
  if (needed?.size) { for (const n of [...needed].sort((a, b) => a - b)) if (!seen.has(n)) missing.push(n); }
  else if (expected) for (let i = 1; i <= expected; i++) if (!seen.has(i)) missing.push(i);
  return { countMismatch: !needed?.size && expected != null && nums.length !== expected, duplicates: [...dup].sort((a, b) => a - b), missing };
}

/** Wider than this (width / height) is a landscape image. */
export const LANDSCAPE_ASPECT = 1.2;
const INK = 0.002;

/** Share of dark pixels between two fractions of the width, away from the top and bottom edges. */
function bandDark(data: Uint8ClampedArray, w: number, h: number, x0: number, x1: number) {
  let dark = 0, total = 0;
  for (let y = Math.floor(h * 0.08); y < h * 0.92; y += 2) for (let x = Math.floor(w * x0); x < w * x1; x += 2) {
    const i = (y * w + x) * 4;
    if (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]! < 160) dark++;
    total++;
  }
  return total ? dark / total : 0;
}

/** A landscape image is a spread only when its central gutter is visibly clear. */
export function spreadDetection(data: Uint8ClampedArray, w: number, h: number) {
  if (w / h < LANDSCAPE_ASPECT) return { landscape: false, clearGutter: false };
  const gutter = bandDark(data, w, h, 0.485, 0.515);
  return { landscape: true, clearGutter: gutter < 0.003 && bandDark(data, w, h, 0.1, 0.4) > INK && bandDark(data, w, h, 0.6, 0.9) > INK };
}

/**
 * A PDF page (size in points) that is a landscape sheet bigger than A4: A3, B4 or tabloid.
 * A copier gives these for an unstapled booklet, two pages to a side. A4, Letter and Legal are narrower.
 */
export const isDoubleSheet = (widthPt: number, heightPt: number) => widthPt / heightPt >= LANDSCAPE_ASPECT && heightPt >= 700;

/**
 * What one scanned side holds. "spread": two pages, cut down the middle. "centred": one upright page in
 * the middle of a double sheet (a cover sheet fed with the booklets), kept whole. "unsure": a landscape
 * image of unknown size whose gutter is not clear, left for the teacher. "single": anything else.
 * A double sheet is known to hold two pages, so it is cut even when one page is blank or the fold shows.
 */
export type SheetLayout = "single" | "spread" | "centred" | "unsure";
export function sheetLayout(data: Uint8ClampedArray, w: number, h: number, doubleSheet: boolean): SheetLayout {
  const s = spreadDetection(data, w, h);
  if (!s.landscape) return "single";
  if (!doubleSheet) return s.clearGutter ? "spread" : "unsure";
  if (bandDark(data, w, h, 0.04, 0.22) > INK || bandDark(data, w, h, 0.78, 0.96) > INK) return "spread";
  return bandDark(data, w, h, 0.27, 0.73) > INK ? "centred" : "single";
}

/** Left edge of the half-width window that holds a centred page, placed on the middle of its ink. */
export function centredPageLeft(data: Uint8ClampedArray, w: number, h: number): number {
  const inked: number[] = [];
  for (let x = Math.floor(w * 0.04); x < w * 0.96; x += 2) {
    let dark = 0;
    for (let y = Math.floor(h * 0.08); y < h * 0.92 && dark < 3; y += 2) {
      const i = (y * w + x) * 4;
      if (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]! < 160) dark++;
    }
    if (dark >= 3) inked.push(x);
  }
  // The 1st and 99th percentiles, so a speck of dust near an edge does not drag the window sideways.
  const middle = inked.length ? (inked[Math.floor(inked.length * 0.01)]! + inked[Math.floor(inked.length * 0.99)]!) / 2 : w / 2;
  const half = Math.round(w / 2);
  return Math.max(0, Math.min(w - half, Math.round(middle - half / 2)));
}

/**
 * A print match that two pages share is wrong for at least one of them. Keep it on the page whose
 * shift (match minus counted number) is the same as a neighbouring match's, and drop it from the rest;
 * when that does not settle it, drop it from all of them. One stray match used to throw away every
 * match in the set, so a whole pile was numbered in scan order.
 */
function dropClashingMatches(counted: number[], matched: (number | null)[]): (number | null)[] {
  const out = [...matched];
  const count = new Map<number, number>();
  for (const m of matched) if (m != null) count.set(m, (count.get(m) ?? 0) + 1);
  const shiftAt = (i: number) => matched[i]! - counted[i]!;
  const clean = (i: number) => matched[i] != null && count.get(matched[i]!) === 1;
  for (const [m, n] of count) {
    if (n < 2) continue;
    const at = matched.flatMap((x, i) => (x === m ? [i] : []));
    const agrees = at.filter((i) => {
      let before = i - 1, after = i + 1;
      while (before >= 0 && !clean(before)) before--;
      while (after < matched.length && !clean(after)) after++;
      return [before, after].some((j) => j >= 0 && j < matched.length && shiftAt(j) === shiftAt(i));
    });
    for (const i of at) if (agrees.length !== 1 || agrees[0] !== i) out[i] = null;
  }
  return out;
}

/**
 * Page numbers for loose pages of one student's set, given the number each got by counting and the
 * paper page its print matches, if any. Pages in order keep their counted numbers.
 *
 * Pages in order but not where counting puts them (the school's own front sheet ahead of page 1, a
 * paper page the copy left out) have matches that rise through the pile. Each matched page takes its
 * match, and a page between two matches with the same shift takes that shift too, as do pages before
 * the first match and after the last. A page before the first match that would come before page 1 is
 * not part of the paper and gets no number, so it is never read. Where the matches on either side of a
 * gap differ and the gap has more numbers than pages, which page is missing cannot be told: those pages
 * get no number, so their answers come back "not found" for the teacher instead of being read against
 * the wrong questions.
 *
 * Otherwise the pages were shuffled: each matched page takes its match. An unmatched page takes the one
 * number left over when there is exactly one; with more than one it keeps its counted number, even if
 * that is now a duplicate: a page numbered twice stops the split being confirmed until the teacher has
 * looked, where a guess would file the page's answers under the wrong questions without a word.
 */
export function numbersFromMatches(counted: number[], rawMatched: (number | null)[]): (number | null)[] {
  const matched = dropClashingMatches(counted, rawMatched);
  const named = matched.filter((m): m is number => m != null);
  if (!named.length || matched.every((m, i) => m == null || m === counted[i])) return counted;
  if (named.every((m, k) => k === 0 || m > named[k - 1]!)) return shiftedNumbers(counted, matched);
  const taken = new Set(named);
  const free: number[] = [];
  for (let n = 1; free.length + named.length < counted.length || n <= Math.max(...named); n++) if (!taken.has(n)) free.push(n);
  const unmatched = matched.filter((m) => m == null).length;
  return counted.map((n, i) => matched[i] ?? (unmatched === 1 && free.length === 1 ? free[0]! : n));
}

/** numbersFromMatches for pages in order: matches rise through the pile (see above). */
function shiftedNumbers(counted: number[], matched: (number | null)[], gap?: GapHints, blank?: boolean[]): (number | null)[] {
  const at = matched.flatMap((m, i) => (m != null ? [i] : []));
  const out: (number | null)[] = counted.map(() => null);
  for (const i of at) out[i] = matched[i]!;
  const shift = (i: number) => matched[i]! - counted[i]!;
  // Before the first match and after the last: carry its shift.
  for (let i = 0; i < at[0]!; i++) { const n = counted[i]! + shift(at[0]!); out[i] = n >= 1 ? n : null; }
  for (let i = at[at.length - 1]! + 1; i < counted.length; i++) out[i] = counted[i]! + shift(at[at.length - 1]!);
  // Between two matches.
  for (let k = 1; k < at.length; k++) {
    const a = at[k - 1]!, b = at[k]!;
    if (b - a < 2) continue;
    const pages = b - a - 1, numbers = matched[b]! - matched[a]! - 1;
    // Counted numbers step over a paper's own blank pages, so the shift carries them; with no shift to
    // carry, pages that fill the gap exactly take its numbers in order.
    const filled = shift(a) !== shift(b) && numbers > pages && gap ? fillGap(matched[a]!, matched[b]!, (blank ?? []).slice(a + 1, b), gap) : null;
    for (let i = a + 1; i < b; i++) out[i] = shift(a) === shift(b) ? counted[i]! + shift(a) : numbers === pages ? matched[a]! + (i - a) : filled ? filled[i - a - 1]! : null;
  }
  return out;
}

/** What the paper says about its pages: those with an answer box (a page the copy may have left out has none). */
export interface GapHints { answerPages: ReadonlySet<number> }

/**
 * Numbers for the pages between two matched pages (paper pages `from` and `to`) when the gap has more
 * numbers than pages, so some paper pages are not in the scan. A school's copy leaves out the paper's
 * own blank pages, not its questions, so every page in the gap with an answer box must be there; a
 * blank scanned page is, where it can be, one of the pages without one. The numbers are taken only
 * when that leaves exactly one way to place the pages; otherwise null and the teacher numbers them.
 * Why: a Year 11 copy without the paper's page 22 left pages 19 to 21 unnumbered.
 */
function fillGap(from: number, to: number, blank: boolean[], gap: GapHints): number[] | null {
  const candidates: number[] = [];
  for (let n = from + 1; n < to; n++) candidates.push(n);
  const pages = blank.length;
  if (!pages || candidates.length > 16) return null;
  const ways: number[][] = [];
  const choose = (start: number, picked: number[]) => {
    if (picked.length === pages) { ways.push(picked); return; }
    for (let k = start; k <= candidates.length - (pages - picked.length); k++) choose(k + 1, [...picked, candidates[k]!]);
  };
  choose(0, []);
  const keepsAnswers = ways.filter((w) => candidates.every((n) => !gap.answerPages.has(n) || w.includes(n)));
  if (keepsAnswers.length === 1) return keepsAnswers[0]!;
  const blanksFit = keepsAnswers.filter((w) => w.every((n, k) => !blank[k] || !gap.answerPages.has(n)));
  return blanksFit.length === 1 ? blanksFit[0]! : null;
}

/**
 * Page numbers for one student's loose pages in scan order, from `start` (null for a page not numbered).
 *
 * A paper's own blank pages ("This page is intentionally left blank") come through the scanner like any
 * other and look blank, and a student may leave a page untouched. Counting only the pages with writing
 * on them gave every page after a blank one the number before its own, so its answers were read against
 * the wrong questions for the rest of the paper. So when the set is exactly the paper's length, every
 * page keeps its place: a blank page holds its number (it stays blank and is never read). A set of
 * another length is most often single-sided sheets scanned double-sided, every other page an empty
 * back, and is counted as before, blank pages left out; so is a set with the cover's empty back first.
 * Either way a page whose print names its paper page takes that number (numbersFromMatches).
 */
export function looseNumbers(blank: boolean[], matched: (number | null)[], paperPages: number | null, start = 1, gap?: GapHints): (number | null)[] {
  const skip = paperPages && blank.length === paperPages + 1 && blank[0] ? 1 : 0;
  const inPlace = !!paperPages && blank.length - skip === paperPages;
  const out: (number | null)[] = blank.map(() => null);
  const pile = blank.flatMap((_, i) => (i >= skip ? [i] : []));
  const written = pile.filter((i) => !blank[i]);

  // Matches that rise through the pile: number it from them (shiftedNumbers). It can be counted two
  // ways, every page in its place (a paper's own blank pages are pages of the paper) or written pages
  // only (the empty backs of single-sided sheets scanned double-sided are not); the matches say which,
  // as the count that keeps their shift steadier. Counting written pages only when the paper had blank
  // pages of its own put every match after one a page out, and the pages between were left unnumbered.
  const counts = [pile, written].map((members) => {
    const counted = members.map((_, k) => start + k);
    const anchors = dropClashingMatches(counted, members.map((i) => (blank[i] && members === written ? null : matched[i] ?? null)));
    return { members, counted, anchors, changes: shiftChanges(counted, anchors) };
  });
  const [byPlace, byWritten] = counts as [(typeof counts)[0], (typeof counts)[0]];
  if (byPlace.changes != null || byWritten.changes != null) {
    const placeFirst = byWritten.changes == null || (byPlace.changes != null && (byPlace.changes < byWritten.changes || (byPlace.changes === byWritten.changes && inPlace)));
    const use = placeFirst ? byPlace : byWritten;
    const numbers = shiftedNumbers(use.counted, use.anchors, gap, use.members.map((i) => blank[i]!));
    use.members.forEach((i, k) => { out[i] = numbers[k] ?? null; });
    return out;
  }

  // No matches, or pages out of order: counted, then matched pages take their matches (numbersFromMatches).
  let n = start - 1;
  pile.forEach((i) => {
    if (inPlace) out[i] = start + i - skip;
    else if (!blank[i]) out[i] = ++n;
  });
  const fixed = numbersFromMatches(written.map((i) => out[i]!), written.map((i) => matched[i] ?? null));
  written.forEach((i, k) => { out[i] = fixed[k] ?? null; });
  return out;
}

/**
 * How often the shift (match minus counted number) changes from one match to the next, or null when
 * there is no match or the matches do not rise through the pile (the pages were shuffled).
 */
function shiftChanges(counted: number[], anchors: (number | null)[]): number | null {
  const at = anchors.flatMap((m, i) => (m != null ? [i] : []));
  if (!at.length || at.some((i, k) => k > 0 && anchors[i]! <= anchors[at[k - 1]!]!)) return null;
  return at.filter((i, k) => k > 0 && anchors[i]! - counted[i]! !== anchors[at[k - 1]!]! - counted[at[k - 1]!]!).length;
}

/**
 * Page numbers for the two halves of each scanned side of one student's set, as [left, right] of the
 * sheet the right way up. The sides are tried as a folded booklet fed outer sheet first, then inner
 * sheet first, then pages printed two to a side in reading order.
 *
 * `matched` gives, where it is known, the paper page each half's print matches (page-match.ts). The
 * order that agrees with those pages is taken, and it numbers the halves that matched nothing (a page
 * of ruled lines, a back cover with a doodle on it). If no order agrees, the sheets were shuffled: each
 * side of a booklet still holds an even page on the left and the page that makes N + 1 with it on the
 * right, so a side with one matched half is numbered from it.
 *
 * Without matches the blank halves decide: the first order in which the written pages are 1, 2, 3 …
 * with any blank pages after them (a booklet is padded at the back). With nothing to go by it is a
 * booklet, outer sheet first. Null unless the sides make whole sheets: an odd count is not a booklet.
 */
export function spreadPageNumbers(blank: [boolean, boolean][], matched?: [number | null, number | null][]): [number, number][] | null {
  const sides = blank.length;
  if (!sides || sides % 2) return null;
  const pages = sides * 2;
  const booklet = bookletSides(pages);
  const reading = booklet.map((_, k): [number, number] => [2 * k + 1, 2 * k + 2]);
  const orders = [booklet, [...booklet].reverse(), reading];
  if (matched?.some((pair) => pair.some((n) => n != null))) {
    let best: [number, number][] | null = null, bestAgree = 0;
    for (const order of orders) {
      let agree = 0, clash = 0;
      order.forEach((pair, k) => pair.forEach((n, side) => { const m = matched[k]?.[side]; if (m === n) agree++; else if (m != null) clash++; }));
      // One stray match in a long booklet is outvoted; an order most matches contradict is not the order.
      if (agree >= 2 && clash * 4 <= agree && agree > bestAgree) { best = order; bestAgree = agree; }
    }
    if (best) return best;
    const out: ([number, number] | null)[] = matched.map(([l, r]) => {
      const left = l != null ? l : r != null ? pages + 1 - r : null, right = r != null ? r : l != null ? pages + 1 - l : null;
      return left != null && right != null && left % 2 === 0 && left + right === pages + 1 && left >= 1 && left <= pages ? [left, right] : null;
    });
    const used = new Set(out.flatMap((pair) => pair ?? []));
    const unknown = out.flatMap((pair, k) => (pair ? [] : [k]));
    if (used.size === (sides - unknown.length) * 2 && unknown.length <= 1) {
      if (unknown.length) { const left = booklet.map(([l]) => l).find((l) => !used.has(l))!; out[unknown[0]!] = [left, pages + 1 - left]; }
      return out as [number, number][];
    }
    return null;
  }
  const written = blank.flat().filter((b) => !b).length;
  const fits = (numbers: [number, number][]) => numbers.every((pair, k) => pair.every((n, side) => blank[k]![side] === n > written));
  return orders.find(fits) ?? booklet;
}

/** Phone backgrounds and non-A4 captures need edge/perspective clean-up before cropping. */
export function pageQualityIssues(data: Uint8ClampedArray, w: number, h: number) {
  const portraitAspect = h / w;
  const aspect = Math.abs(Math.log(portraitAspect / Math.SQRT2)) > 0.18;
  const areaDark = (x0: number, y0: number, x1: number, y1: number) => {
    let dark = 0, total = 0;
    for (let y = Math.floor(h * y0); y < h * y1; y += 2) for (let x = Math.floor(w * x0); x < w * x1; x += 2) {
      const i = (y * w + x) * 4;
      if (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]! < 110) dark++;
      total++;
    }
    return total ? dark / total : 0;
  };
  const border = Math.max(areaDark(0, 0, 1, 0.06), areaDark(0, 0.94, 1, 1), areaDark(0, 0, 0.06, 1), areaDark(0.94, 0, 1, 1)) > 0.35;
  return { aspect, border, needsCleanup: aspect || border };
}

/** A crop with virtually no print or writing is probably background, not a blank answer. */
export function cropQualityFlags(data: Uint8ClampedArray, w: number, h: number) {
  return darkRatio(data, w, h, 0.01) < 0.0015 ? ["mostly_background"] : [];
}

export const pageCountMessage = (expected: number, found: number) => `Expected ${expected} pages, found ${found}`;

/** Natural file-name ordering: "page2" before "page10". */
export const sortFilesByName = <T extends { name: string }>(files: T[]) =>
  [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));

/**
 * A page's stored scan facts (batch_pages.qr_payload) once its image has been turned clockwise by `deg`, by
 * hand or at confirmation: the QR corners (pixels of the w×h image before turning) and box (fractions) move
 * with the page. Everything else is kept.
 */
export function turnedPageInfo<T extends { corners?: { tl: Pt; tr: Pt; br: Pt; bl: Pt } | null; box?: { x: number; y: number; w: number; h: number } | null }>(info: T | null, w: number, h: number, deg: 90 | 180 | 270 = 180): T | null {
  if (!info || typeof info !== "object") return info;
  const out = { ...info };
  if (info.corners) {
    const at = (p: Pt) => rotatePoint(p, w, h, deg);
    out.corners = { tl: at(info.corners.tl), tr: at(info.corners.tr), br: at(info.corners.br), bl: at(info.corners.bl) };
  }
  if (info.box) {
    const b = info.box;
    out.box = deg === 180 ? { x: 1 - b.x - b.w, y: 1 - b.y - b.h, w: b.w, h: b.h }
      : deg === 90 ? { x: 1 - b.y - b.h, y: b.x, w: b.h, h: b.w }
      : { x: b.y, y: 1 - b.x - b.w, w: b.h, h: b.w };
  }
  return out;
}

/** A new name for a page image turned by hand, so no browser or CDN copy of the old image is shown under it. */
export function turnedImagePath(path: string, stamp: number): string {
  return path.replace(/(-t\d+)?(\.[a-z]+)$/i, `-t${stamp}$2`);
}
