/**
 * Scripts the teacher has already marked on paper. Pure; no I/O.
 *
 * The teacher's pen (usually red) is separated from the student's writing by colour, so readers
 * transcribe only the student's work and a separate step reads off the teacher's marks. A scan with
 * no colour cannot be separated; then both steps see the whole page and are told so.
 * The teacher's mark always counts. The AI still marks each answer, blind to the teacher's mark,
 * so feedback can say what was missed and a large difference can be flagged for the teacher.
 */

/** A pixel of red, pink or orange-red pen: clearly more red than green or blue. Scanner noise and blue or black ink fail this. */
export function isRedInk(r: number, g: number, b: number): boolean {
  return r >= 110 && r - g >= 45 && r - b >= 35;
}

/** A pixel with any noticeable colour at all, of any hue. */
function isColoured(r: number, g: number, b: number): boolean {
  return Math.max(r, g, b) - Math.min(r, g, b) >= 40;
}

/** Below this share of coloured pixels, a page is treated as a black-and-white scan. */
export const COLOUR_SCAN_MIN_SHARE = 0.0005;

export interface InkCount { red: number; coloured: number; total: number }

/**
 * Whitens every red-pen pixel of an RGBA image in place and counts what it found.
 * Whitening rather than blurring keeps the student's own strokes where a tick crosses them.
 */
export function removeRedInk(rgba: Uint8Array): InkCount {
  let red = 0, coloured = 0;
  const total = Math.floor(rgba.length / 4);
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const r = rgba[i]!, g = rgba[i + 1]!, b = rgba[i + 2]!;
    if (isColoured(r, g, b)) coloured++;
    if (isRedInk(r, g, b)) { red++; rgba[i] = 255; rgba[i + 1] = 255; rgba[i + 2] = 255; }
  }
  return { red, coloured, total };
}

/** Whether a page looks like a colour scan, so the teacher's red pen can be told apart. */
export function isColourScan(count: InkCount): boolean {
  return count.total > 0 && count.coloured / count.total >= COLOUR_SCAN_MIN_SHARE;
}

export type TeacherMarkStatus = "read" | "unsure" | "not_marked";
export interface PageMark { marks: number | null; status: TeacherMarkStatus; seen: string; page: number }

/**
 * One question's teacher mark, from what each page showed. A question whose answer runs over two
 * pages may show marks on both, so a read mark on any page wins over "not marked", and two pages
 * that read different marks make it unsure for the teacher to settle rather than guessed.
 */
export function combinePageMarks(pages: PageMark[], maxMarks: number): { marks: number | null; status: TeacherMarkStatus; seen: string } {
  const ordered = [...pages].sort((a, b) => a.page - b.page);
  const valid = (m: number | null) => m != null && Number.isInteger(m) && m >= 0 && m <= maxMarks;
  const read = ordered.filter((p) => p.status === "read" && valid(p.marks));
  const seen = ordered.map((p) => p.seen.trim()).filter(Boolean).join(" Next page: ");
  if (read.length) {
    const first = read[0]!;
    return read.some((p) => p.marks !== first.marks) ? { marks: null, status: "unsure", seen } : { marks: first.marks, status: "read", seen };
  }
  if (ordered.some((p) => p.status === "unsure" || (p.status === "read" && !valid(p.marks)))) return { marks: null, status: "unsure", seen };
  return { marks: null, status: "not_marked", seen };
}

/**
 * Whether the AI's own mark differs enough from the teacher's to show the teacher.
 * Small differences are normal between any two markers; this catches a mark read off wrongly,
 * a missed page or a slip in adding up.
 */
export function marksDifferALot(teacher: number, ai: number, maxMarks: number): boolean {
  const diff = Math.abs(teacher - ai);
  if (maxMarks <= 2) return diff >= Math.max(1, maxMarks);
  return diff >= Math.max(2, Math.ceil(maxMarks / 3));
}

export const DIFFERS_REASON = "differs from teacher's mark";
export const NOT_READ_REASON = "teacher's mark not read";

export interface MarkingExample { seen: string; read_marks: number | null; correct_marks: number; max_marks: number }

/** How many of the teacher's corrections are shown to the reader of their marks. */
export const MAX_EXAMPLES = 25;

/** The teacher's description and corrections, as prompt text. Only descriptions of marks, never student work. */
export function markingStyleText(description: string, examples: MarkingExample[]): string {
  const lines: string[] = [];
  const d = description.trim();
  if (d) lines.push(`HOW THIS TEACHER MARKS, IN THEIR OWN WORDS\n${d.slice(0, 2000)}`);
  const ex = examples.slice(0, MAX_EXAMPLES).filter((e) => e.seen.trim());
  if (ex.length) {
    lines.push("THIS TEACHER'S PAST CORRECTIONS (what was on the page, and the mark they meant)");
    for (const e of ex) lines.push(`- Seen: ${e.seen.trim().slice(0, 300)} -> ${e.correct_marks} out of ${e.max_marks}${e.read_marks != null && e.read_marks !== e.correct_marks ? ` (it had been read as ${e.read_marks})` : ""}`);
  }
  return lines.join("\n");
}
