import { describe, expect, it } from "vitest";
import { coverPayload, pagePayload, parseQr } from "./qr-payload";
import { assignPages, centredPageLeft, cropQualityFlags, darkRatio, isBlank, isDoubleSheet, looseNumbers, numbersFromMatches, pageCountMessage, rotatePoint, rotationFromCorners, sheetLayout, sortFilesByName, splitIssues, spreadDetection, spreadPageNumbers } from "./scan-analysis";
import { alignRect, bookletLines, computeAlignment, stampRect, STAMP_SIZE_FRAC } from "./stamp";

const A = "11111111-1111-1111-1111-111111111111";
describe("QR payloads", () => {
  it("round-trips cover and page payloads", () => {
    expect(parseQr(coverPayload(A, "s1"))).toEqual({ v: 1, t: "c", a: A, s: "s1" });
    expect(parseQr(pagePayload(A, "s1", 3))).toEqual({ v: 1, t: "p", a: A, s: "s1", p: 3 });
  });
  it("rejects other versions and junk", () => {
    expect(parseQr(JSON.stringify({ v: 2, t: "c", a: A, s: "s" }))).toBeNull();
    expect(parseQr("https://example.com")).toBeNull();
    expect(parseQr(JSON.stringify({ v: 1, t: "p", a: A, s: "s", p: 0 }))).toBeNull();
  });
});

function page(w: number, h: number, darkPixels: number) {
  const d = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let k = 0; k < darkPixels; k++) { const x = 10 + (k % 80), y = 10 + Math.floor(k / 80); const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 0; }
  return d;
}
describe("blank detection", () => {
  it("under 0.25% dark pixels is blank", () => {
    expect(isBlank(page(100, 100, 15), 100, 100)).toBe(true); // 15/8464 ≈ 0.18%
    expect(isBlank(page(100, 100, 40), 100, 100)).toBe(false);
  });
  it("ignores a 4% border", () => {
    const d = new Uint8ClampedArray(100 * 100 * 4).fill(255);
    for (let x = 0; x < 100; x++) { const i = x * 4; d[i] = d[i + 1] = d[i + 2] = 0; }
    expect(darkRatio(d, 100, 100)).toBe(0);
  });
});

describe("orientation", () => {
  it("detects page rotation from QR top edge", () => {
    expect(rotationFromCorners({ x: 0, y: 0 }, { x: 10, y: 0 })).toBe(0);
    expect(rotationFromCorners({ x: 10, y: 0 }, { x: 10, y: 10 })).toBe(270); // page turned 90° cw → rotate 270° cw
    expect(rotationFromCorners({ x: 10, y: 10 }, { x: 0, y: 10 })).toBe(180);
    expect(rotationFromCorners({ x: 0, y: 10 }, { x: 0, y: 0 })).toBe(90);
  });
  it("rotating corners by the detected angle makes the top edge horizontal", () => {
    const tl = { x: 10, y: 0 }, tr = { x: 10, y: 10 }, deg = rotationFromCorners(tl, tr);
    const a = rotatePoint(tl, 20, 30, deg), b = rotatePoint(tr, 20, 30, deg);
    expect(b.y - a.y).toBe(0); expect(b.x > a.x).toBe(true);
  });
});

describe("assignPages", () => {
  const ids = new Set(["s1", "s2", "s3"]);
  const c = (s: string) => ({ qr: { v: 1 as const, t: "c" as const, a: A, s }, blank: false });
  const n = { qr: null, blank: false }, b = { qr: null, blank: true };
  it("cover-sheet batch of 3 students numbers following pages", () => {
    const out = assignPages([c("s1"), n, n, c("s2"), n, c("s3"), n, n, n], A, ids);
    expect(out.map((p) => [p.student_id, p.template_page_number])).toEqual([["s1", null], ["s1", 1], ["s1", 2], ["s2", null], ["s2", 1], ["s3", null], ["s3", 1], ["s3", 2], ["s3", 3]]);
  });
  it("duplex blank backs are skipped and not numbered", () => {
    const out = assignPages([c("s1"), b, n, b, n, b], A, ids);
    expect(out.map((p) => p.kind)).toEqual(["cover", "blank", "answer", "blank", "answer", "blank"]);
    expect(out[4]!.template_page_number).toBe(2);
  });
  it("keeps a paper's own blank page in its place, so the pages after it keep their numbers", () => {
    // A 4-page paper whose page 3 is "This page is intentionally left blank", behind a cover with an empty back.
    const out = assignPages([c("s1"), b, n, n, b, n, c("s2"), n, n, b, n], A, ids, 4);
    expect(out.map((p) => [p.kind, p.template_page_number])).toEqual([
      ["cover", null], ["blank", null], ["answer", 1], ["answer", 2], ["blank", 3], ["answer", 4],
      ["cover", null], ["answer", 1], ["answer", 2], ["blank", 3], ["answer", 4],
    ]);
  });
  it("still skips empty backs when the set is not the paper's length", () => {
    const out = assignPages([c("s1"), b, n, b, n, b], A, ids, 2);
    expect(out.map((p) => p.template_page_number)).toEqual([null, null, 1, null, 2, null]);
  });
  it("personalised pages out of order keep their printed page numbers", () => {
    const p = (s: string, n: number) => ({ qr: { v: 1 as const, t: "p" as const, a: A, s, p: n }, blank: false });
    const out = assignPages([p("s2", 3), p("s1", 1), p("s2", 1), p("s1", 2)], A, ids);
    expect(out.map((x) => `${x.student_id}:${x.template_page_number}`)).toEqual(["s2:3", "s1:1", "s2:1", "s1:2"]);
  });
  it("pages before any cover are unassigned", () => {
    const out = assignPages([n, c("s1"), n], A, ids);
    expect(out[0]).toMatchObject({ kind: "unassigned", student_id: null });
    expect(out[2]).toMatchObject({ student_id: "s1", template_page_number: 1 });
  });
  it("sheets printed for another assessment still go to a student in this class, flagged to check", () => {
    const otherCover = { qr: { v: 1 as const, t: "c" as const, a: "other", s: "s1" }, blank: false };
    const otherPage = { qr: { v: 1 as const, t: "p" as const, a: "other", s: "s2", p: 2 }, blank: false };
    const out = assignPages([otherCover, n, n, otherPage], A, ids);
    expect(out[0]).toMatchObject({ kind: "cover", student_id: "s1", flags: ["printed_for_other_assessment"] });
    expect(out.slice(1, 3).map((p) => [p.student_id, p.template_page_number])).toEqual([["s1", 1], ["s1", 2]]);
    expect(out[3]).toMatchObject({ kind: "personalised", student_id: "s2", template_page_number: 2, flags: ["printed_for_other_assessment"] });
  });
  it("a sheet for a student who is not in this class stays unassigned", () => {
    const stranger = { qr: { v: 1 as const, t: "c" as const, a: "other", s: "nobody" }, blank: false };
    const out = assignPages([stranger, n], A, ids);
    expect(out[0]).toMatchObject({ kind: "unassigned", flags: ["other_assessment"] });
    expect(out[1]).toMatchObject({ kind: "unassigned", student_id: null });
  });
});

describe("booklets scanned as A3 sides", () => {
  const A = "a1", ids = new Set(["s1", "s2"]);
  const c = (s: string) => ({ qr: { v: 1 as const, t: "c" as const, a: A, s }, blank: false });
  /** Both halves of scanned side `source`; `blank` lists the halves (0 left, 1 right) with nothing on them. */
  const side = (source: number, blank: number[] = []) => ([0, 1] as const).map((s) => ({ qr: null, blank: blank.includes(s), spread: { source, side: s } }));
  const numbers = (out: ReturnType<typeof assignPages>) => out.map((p) => p.template_page_number);

  it("numbers a folded booklet in reading order, with the padding page at the back blank", () => {
    // 3 sheets, 12 pages, 11 written: sides are [12|1] [2|11] [10|3] [4|9] [8|5] [6|7].
    expect(spreadPageNumbers([[true, false], [false, false], [false, false], [false, false], [false, false], [false, false]]))
      .toEqual([[12, 1], [2, 11], [10, 3], [4, 9], [8, 5], [6, 7]]);
  });
  it("uses the blank pages to tell a stack fed inner sheet first, or printed in reading order", () => {
    expect(spreadPageNumbers([[false, false], [false, false], [false, false], [false, true]])).toEqual([[1, 2], [3, 4], [5, 6], [7, 8]]);
    expect(spreadPageNumbers([[false, false], [false, false], [false, false], [true, false]])).toEqual([[4, 5], [6, 3], [2, 7], [8, 1]]);
  });
  it("takes a booklet when no page is blank, and refuses a half sheet", () => {
    expect(spreadPageNumbers([[false, false], [false, false]])).toEqual([[4, 1], [2, 3]]);
    expect(spreadPageNumbers([[false, false], [false, false], [false, false]])).toBeNull();
    expect(spreadPageNumbers([])).toBeNull();
  });
  it("reorders only between one QR code and the next", () => {
    const blankBack = { qr: null, blank: true };
    const out = assignPages([c("s1"), blankBack, ...side(2, [0]), ...side(3), c("s2"), blankBack, ...side(6), ...side(7)], A, ids);
    // The blank half of the first side is the booklet's padding page, 4: it keeps its place though it is not read.
    expect(numbers(out)).toEqual([null, null, 4, 1, 2, 3, null, null, 4, 1, 2, 3]);
    expect(out.map((p) => p.student_id)).toEqual(["s1", "s1", "s1", "s1", "s1", "s1", "s2", "s2", "s2", "s2", "s2", "s2"]);
    expect(out[2]!.kind).toBe("blank");
  });
  // A 17-page paper printed as a 20-page booklet, with "Blank page" pages of its own at 6 and 12.
  // Sides are [20|1] [2|19] [18|3] [4|17] [16|5] [6|15] [14|7] [8|13] [12|9] [10|11].
  const BOOKLET: [number, number][] = [[20, 1], [2, 19], [18, 3], [4, 17], [16, 5], [6, 15], [14, 7], [8, 13], [12, 9], [10, 11]];
  const EMPTY = new Set([6, 12, 18, 19]);
  /** Pages whose print is too like another page, or too covered in writing, to be named. */
  const UNNAMED = new Set([15, 17, 20]);
  const named = (n: number) => (EMPTY.has(n) || UNNAMED.has(n) ? null : n);

  it("numbers a booklet from the pages its print names, where the blank pages alone would mislead", () => {
    const blank = BOOKLET.map(([l, r]): [boolean, boolean] => [EMPTY.has(l), EMPTY.has(r)]);
    const matched = BOOKLET.map(([l, r]): [number | null, number | null] => [named(l), named(r)]);
    expect(spreadPageNumbers(blank, matched)).toEqual(BOOKLET);
    // Fed inner sheet first, the blank pages alone say nothing (they are not all at the back), so the
    // guess is outer sheet first and every page is misnumbered. The print gets it right.
    const inner = [...BOOKLET].reverse();
    expect(spreadPageNumbers([...blank].reverse())).toEqual(BOOKLET);
    expect(spreadPageNumbers([...blank].reverse(), [...matched].reverse())).toEqual(inner);
  });
  it("outvotes one stray match", () => {
    const matched = BOOKLET.map(([l, r]): [number | null, number | null] => [named(l), named(r)]);
    matched[5] = [null, 7];
    const blank = BOOKLET.map(([l, r]): [boolean, boolean] => [EMPTY.has(l), EMPTY.has(r)]);
    expect(spreadPageNumbers(blank, matched)).toEqual(BOOKLET);
  });
  it("numbers shuffled sheets side by side: an even page on the left, and the two make N + 1", () => {
    const shuffled: [number, number][] = [[4, 5], [8, 1], [2, 7], [6, 3]];
    // One half of each side named; the last side not at all, so it takes the pair left over.
    expect(spreadPageNumbers(shuffled.map((): [boolean, boolean] => [false, false]), [[4, null], [null, 1], [2, null], [null, null]])).toEqual(shuffled);
    // Two sides unnamed: no guessing.
    expect(spreadPageNumbers(shuffled.map((): [boolean, boolean] => [false, false]), [[4, null], [null, 1], [null, null], [null, null]])).toBeNull();
  });
  it("numbers a booklet that went through upside down, each side's halves being the other way round", () => {
    // As scanned, a turned side shows its right-hand page on the left.
    const scanned = BOOKLET.flatMap(([l, r], source) => ([r, l] as const).map((n, s) => ({ qr: null, blank: EMPTY.has(n), spread: { source, side: s as 0 | 1, turned: true }, match: named(n) })));
    const out = assignPages([c("s1"), ...scanned], A, ids);
    expect(numbers(out).slice(1)).toEqual(BOOKLET.flatMap(([l, r]) => [r, l]));
    // The paper's own blank pages keep their numbers and stay blank.
    expect(out.slice(1).filter((p) => p.kind === "blank").map((p) => p.template_page_number).sort((a, b) => a! - b!)).toEqual([6, 12, 18, 19]);
  });
  it("gives loose pages out of order the numbers their print names, and flags what it cannot place", () => {
    const loose = (match: number | null) => ({ qr: null, blank: false, match });
    // In order already: counting stands, matched or not.
    expect(numbers(assignPages([c("s1"), loose(1), loose(null), loose(3)], A, ids))).toEqual([null, 1, 2, 3]);
    // Out of order, one page unnamed: it takes the number left over.
    expect(numbers(assignPages([c("s1"), loose(3), loose(null), loose(1)], A, ids))).toEqual([null, 3, 2, 1]);
    // Two unnamed: they keep their counted numbers, and the duplicate stops the split until the teacher has looked.
    expect(numbers(assignPages([c("s1"), loose(4), loose(null), loose(null), loose(1)], A, ids))).toEqual([null, 4, 2, 3, 1]);
    expect(numbers(assignPages([c("s1"), loose(2), loose(null), loose(null), loose(1)], A, ids))).toEqual([null, 2, 2, 3, 1]);
  });
  it("leaves scan order alone when a set is not whole sides, or follows a page QR", () => {
    const loose = { qr: null, blank: false };
    expect(numbers(assignPages([c("s1"), ...side(1), loose, ...side(3)], A, ids))).toEqual([null, 1, 2, 3, 4, 5]);
    expect(numbers(assignPages([c("s1"), ...side(1), ...side(2), ...side(3)], A, ids))).toEqual([null, 1, 2, 3, 4, 5, 6]);
    const p = { qr: { v: 1 as const, t: "p" as const, a: A, s: "s1", p: 1 }, blank: false };
    expect(numbers(assignPages([p, ...side(1), ...side(2)], A, ids))).toEqual([1, 2, 3, 4, 5]);
  });

  /** A white w x h image with black boxes given as fractions of the page. */
  const page = (w: number, h: number, boxes: [number, number, number, number][]) => {
    const d = new Uint8ClampedArray(w * h * 4).fill(255);
    for (const [x0, y0, x1, y1] of boxes) for (let y = Math.floor(h * y0); y < h * y1; y++) for (let x = Math.floor(w * x0); x < w * x1; x++) { const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 0; }
    return d;
  };
  it("knows an A3 side from A4, Letter and Legal by its size", () => {
    expect(isDoubleSheet(1190.64, 841.92)).toBe(true); // A3
    expect(isDoubleSheet(1032, 729)).toBe(true); // B4
    expect(isDoubleSheet(1224, 792)).toBe(true); // tabloid
    expect(isDoubleSheet(841.92, 595.32)).toBe(false); // A4 landscape
    expect(isDoubleSheet(1008, 612)).toBe(false); // Legal landscape
    expect(isDoubleSheet(841.92, 1190.64)).toBe(false); // A3 portrait
  });
  it("cuts an A3 side in two even when one page is blank or the fold is dark", () => {
    expect(sheetLayout(page(400, 283, [[0.6, 0.2, 0.9, 0.8]]), 400, 283, true)).toBe("spread");
    expect(sheetLayout(page(400, 283, [[0.1, 0.2, 0.4, 0.8], [0.6, 0.2, 0.9, 0.8], [0.495, 0, 0.505, 1]]), 400, 283, true)).toBe("spread");
  });
  it("keeps one page in the middle of an A3 side whole, and a blank side as it is", () => {
    const cover = page(400, 283, [[0.4, 0.3, 0.6, 0.6]]);
    expect(sheetLayout(cover, 400, 283, true)).toBe("centred");
    expect(centredPageLeft(cover, 400, 283)).toBeGreaterThanOrEqual(98);
    expect(centredPageLeft(cover, 400, 283)).toBeLessThanOrEqual(102);
    expect(sheetLayout(page(400, 283, []), 400, 283, true)).toBe("single");
  });
  it("leaves a landscape image of unknown size to the teacher unless its gutter is clear", () => {
    expect(sheetLayout(page(400, 283, [[0.6, 0.2, 0.9, 0.8]]), 400, 283, false)).toBe("unsure");
    expect(sheetLayout(page(400, 283, [[0.1, 0.2, 0.4, 0.8], [0.6, 0.2, 0.9, 0.8]]), 400, 283, false)).toBe("spread");
    expect(sheetLayout(page(283, 400, [[0.1, 0.2, 0.9, 0.8]]), 283, 400, true)).toBe("single");
  });
});

describe("splitIssues", () => {
  it("reports count, duplicates and missing pages", () => {
    expect(splitIssues([1, 2, 2, 4], 4)).toEqual({ countMismatch: false, duplicates: [2], missing: [3] });
    expect(splitIssues([1, 2], 3).countMismatch).toBe(true);
  });
  it("only misses pages that have somewhere to write an answer, when it is told which those are", () => {
    // A 17-page paper: page 1 is the cover, 6 and 12 are printed "Blank page". The booklet's back cover came through as page 20.
    const answerPages = new Set([2, 3, 4, 5, 7, 8, 9, 10, 11, 13, 14, 15, 16, 17]);
    const scanned = [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 13, 14, 15, 16, 17, 20];
    expect(splitIssues(scanned, 17)).toMatchObject({ countMismatch: true, missing: [6, 12] });
    expect(splitIssues(scanned, 17, answerPages)).toEqual({ countMismatch: false, duplicates: [], missing: [] });
    expect(splitIssues(scanned.filter((n) => n !== 9), 17, answerPages).missing).toEqual([9]);
    expect(splitIssues([2, 2, 3], 17, answerPages).duplicates).toEqual([2]);
    // A paper with no answer regions yet falls back to wanting every page.
    expect(splitIssues([1, 2], 3, new Set()).missing).toEqual([3]);
  });
  it("gives the exact blocking page-count message", () => {
    expect(pageCountMessage(6, 4)).toBe("Expected 6 pages, found 4");
  });
});

describe("spread detection", () => {
  it("detects a landscape two-page spread with a clear gutter", () => {
    const d = new Uint8ClampedArray(200 * 100 * 4).fill(255);
    for (let y = 20; y < 80; y++) for (const x of [30, 150]) { const i = (y * 200 + x) * 4; d[i] = d[i + 1] = d[i + 2] = 0; }
    expect(spreadDetection(d, 200, 100)).toEqual({ landscape: true, clearGutter: true });
  });
  it("does not split portrait pages or a gutter full of writing", () => {
    expect(spreadDetection(new Uint8ClampedArray(100 * 140 * 4).fill(255), 100, 140).landscape).toBe(false);
    const d = new Uint8ClampedArray(200 * 100 * 4).fill(255);
    for (let y = 10; y < 90; y++) for (let x = 20; x < 180; x++) { const i = (y * 200 + x) * 4; d[i] = d[i + 1] = d[i + 2] = 0; }
    expect(spreadDetection(d, 200, 100).clearGutter).toBe(false);
  });
  it("flags an almost empty crop as background", () => {
    expect(cropQualityFlags(new Uint8ClampedArray(100 * 100 * 4).fill(255), 100, 100)).toEqual(["mostly_background"]);
  });
});

it("sorts files with numeric ordering", () => {
  expect(sortFilesByName([{ name: "scan10.pdf" }, { name: "scan2.pdf" }, { name: "Scan1.jpg" }]).map((f) => f.name)).toEqual(["Scan1.jpg", "scan2.pdf", "scan10.pdf"]);
});

describe("stamp and alignment", () => {
  it("places an 18 mm stamp in the chosen corner", () => {
    const r = stampRect("top_right", 297 / 210);
    expect(r.w).toBeCloseTo(18 / 210); expect(r.x + r.w).toBeCloseTo(1 - 7 / 210); expect(r.y).toBeCloseTo(7 / 297);
    expect(stampRect("bottom_right", 297 / 210).y + stampRect("bottom_right", 297 / 210).h).toBeCloseTo(1 - 7 / 297);
  });
  it("maps a template region using QR offset and scale", () => {
    const exp = { x: 0.8, y: 0.02, w: STAMP_SIZE_FRAC, h: 0.06 };
    const det = { x: 0.81, y: 0.03, w: STAMP_SIZE_FRAC * 1.02, h: 0.06 * 1.02 };
    const a = computeAlignment(exp, det);
    const qr = alignRect(exp, a);
    expect(qr.x).toBeCloseTo(det.x); expect(qr.y).toBeCloseTo(det.y); expect(qr.w).toBeCloseTo(det.w);
    expect(alignRect({ x: 0.1, y: 0.5, w: 0.5, h: 0.1 }, computeAlignment(exp, exp))).toEqual({ x: 0.1, y: 0.5, w: 0.5, h: 0.1 });
  });
  it("booklet lines = max(3, marks + 2)", () => {
    expect(bookletLines(1)).toBe(3); expect(bookletLines(4)).toBe(6);
  });
});

describe("looseNumbers", () => {
  it("numbers every page in place when the set is the paper's length", () => {
    expect(looseNumbers([false, true, false, false], [null, null, null, null], 4)).toEqual([1, 2, 3, 4]);
  });
  it("leaves out an empty cover back in front of a whole paper", () => {
    expect(looseNumbers([true, false, true, false], [null, null, null, null], 3)).toEqual([null, 1, 2, 3]);
  });
  it("counts only written pages when the length does not fit, or the paper is not known", () => {
    expect(looseNumbers([false, true, false, true, false], [null, null, null, null, null], 4)).toEqual([1, null, 2, null, 3]);
    expect(looseNumbers([false, true, false], [null, null, null], null)).toEqual([1, null, 2]);
  });
  it("lets a page's print name it, and counts on from where a student's pages left off", () => {
    expect(looseNumbers([false, true, false], [1, null, 4], null)).toEqual([1, null, 4]);
    expect(looseNumbers([false, false], [null, null], 2, 3)).toEqual([3, 4]);
  });
});

describe("numbersFromMatches on a pile in order", () => {
  // A real Year 11 upload: 34 A3 halves of a 35-page paper, the school's own front sheet first, so
  // paper page 1 was the third page scanned, and two pages (scans 27 and 32) both matched page 31.
  const MATCHED = [null, null, 1, null, null, 4, 5, 6, 7, 8, 9, null, null, 12, 13, null, null, null, null, 18, null, null, null, 23, 24, null, 31, 27, null, null, 30, 31, 33, 35];
  const counted = MATCHED.map((_, i) => i + 1);

  it("numbers every page from the matches around it, not in scan order", () => {
    const out = numbersFromMatches(counted, MATCHED);
    // The front sheet and its back come before page 1: no number, never read.
    expect(out.slice(0, 2)).toEqual([null, null]);
    // Scans 3 to 20 are paper pages 1 to 18.
    expect(out.slice(2, 20)).toEqual(Array.from({ length: 18 }, (_, k) => k + 1));
    // A paper page is missing somewhere in scans 21 to 23: which one cannot be told, so they are not guessed.
    expect(out.slice(20, 23)).toEqual([null, null, null]);
    // The stray match (scan 27, "31") is dropped and the page takes 26 from its neighbours.
    expect(out.slice(23, 32)).toEqual([23, 24, 25, 26, 27, 28, 29, 30, 31]);
    expect(out.slice(32)).toEqual([33, 35]);
    const numbered = out.filter((n): n is number => n != null);
    expect(new Set(numbered).size).toBe(numbered.length);
  });

  it("keeps the shuffled-pile rules when the matches do not rise", () => {
    expect(numbersFromMatches([1, 2, 3], [3, null, 1])).toEqual([3, 2, 1]);
    expect(numbersFromMatches([1, 2, 3, 4], [2, null, null, 1])).toEqual([2, 2, 3, 1]);
  });

  it("steps over a paper's own blank page kept in place", () => {
    // Pages 1, 2 and 4 written, 3 the paper's blank page (left out of the written list), all one page late.
    expect(looseNumbers([false, false, false, true, false], [null, 1, null, null, 4], 5)).toEqual([null, 1, 2, 3, 4]);
  });
});

describe("looseNumbers with a paper's own blank pages in the pile", () => {
  it("counts the paper's blank pages in their places, so matches either side of one agree", () => {
    // Paper pages 1 to 8, page 3 and page 6 its own blank pages; the copy has all of them.
    const blank = [false, false, true, false, false, true, false, false];
    const matched = [1, null, null, 4, null, null, 7, null];
    expect(looseNumbers(blank, matched, 10)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
  it("still leaves out the empty backs of single-sided sheets scanned double-sided", () => {
    const blank = [false, true, false, true, false, true];
    expect(looseNumbers(blank, [1, null, 2, null, 3, null], 3)).toEqual([1, null, 2, null, 3, null]);
  });
  it("numbers a pile one page short from its matches, leaving only the gap that cannot be placed", () => {
    // Pages 1 to 10, page 2 and 7 blank, page 5 not in the scan.
    const pages = [1, 2, 3, 4, 6, 7, 8, 9, 10];
    const blank = pages.map((p) => p === 2 || p === 7);
    const matched = pages.map((p) => ([1, 3, 6, 9].includes(p) ? p : null));
    expect(looseNumbers(blank, matched, 10)).toEqual([1, 2, 3, null, 6, 7, 8, 9, 10]);
  });
});

describe("looseNumbers with pages the copy left out", () => {
  // The Year 11 upload again, without its old cover sheet: the copy has no paper pages 22, 32 or 34
  // (blank pages of the paper, no answer boxes), and pages 19 to 21 matched nothing.
  const blankScans = [2, 11, 14, 24, 28];
  const m: Record<number, number> = { 1: 1, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 12: 12, 13: 13, 18: 18, 22: 23, 23: 24, 25: 31, 26: 27, 29: 30, 30: 31, 31: 33, 32: 35 };
  const blank = Array.from({ length: 32 }, (_, i) => blankScans.includes(i + 1));
  const matched = Array.from({ length: 32 }, (_, i) => m[i + 1] ?? null);
  const answerPages = new Set(Array.from({ length: 35 }, (_, i) => i + 1).filter((n) => ![1, 2, 11, 14, 22, 25, 29, 32, 34].includes(n)));

  it("places pages around a missing page that has no answer box", () => {
    const out = looseNumbers(blank, matched, 35, 1, { answerPages });
    expect(out.slice(18, 21)).toEqual([19, 20, 21]);
    expect(out).toEqual(Array.from({ length: 32 }, (_, i) => i + 1).map((s) => (s <= 21 ? s : s + 1 + (s >= 31 ? 1 : 0) + (s >= 32 ? 1 : 0))));
  });
  it("leaves the gap unnumbered when the missing page could be one with an answer box", () => {
    const out = looseNumbers(blank, matched, 35, 1, { answerPages: new Set([...answerPages, 22]) });
    expect(out.slice(18, 21)).toEqual([null, null, null]);
  });
  it("leaves it unnumbered without the paper's answer boxes to go on", () => {
    expect(looseNumbers(blank, matched, 35).slice(18, 21)).toEqual([null, null, null]);
  });
});
