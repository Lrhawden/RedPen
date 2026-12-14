/**
 * How much AI attention one question gets. Pure; no I/O.
 *
 * There is one way of marking, and it spends where a mistake is likely:
 * - simple: a tick box or a one-word answer. One marker on the cheapest model.
 * - ordinary: everything in between. Two markers with different briefs; the referee only if they disagree.
 * - extended: the long written answers. A stronger model marks them, three markers every time.
 * Reading is separate: one reader, and a second who checks numbers and doubtful readings (see reader-policy.ts).
 */
export type Depth = "simple" | "ordinary" | "extended";

interface DepthQuestion { type?: string | null; max_marks: number; mark_scheme?: string | null }

/** Marks at which a question counts as extended even if it was not typed as one. */
export const EXTENDED_MIN_MARKS = 6;

/** Extended answers are the long written ones: typed "extended" when the paper was read, or worth six marks or more. */
export function isExtendedAnswer(q: { type?: string | null; max_marks: number }): boolean {
  return q.type === "extended" || q.max_marks >= EXTENDED_MIN_MARKS;
}

const MARK_TALLY = /[([]\s*1(?:\s*marks?)?\s*[)\]]/gi;
const ALTERNATIVES = /\s*\/\s*|\s+or\s+/i;
const MAX_ALTERNATIVES = 4;
const MAX_WORDS = 2;

/**
 * Whether a mark scheme is nothing more than the answer itself: one line holding a word or two,
 * or a few such alternatives ("three/3", "gas", "B-C"). Anything with notes, a list or a sentence is not.
 */
export function isFixedShortAnswer(markScheme: string | null | undefined): boolean {
  const text = (markScheme ?? "").replace(MARK_TALLY, " ").trim().replace(/[.;:]+$/, "").trim();
  if (!text || /[\n●•]/.test(text)) return false;
  const alternatives = text.split(ALTERNATIVES);
  return alternatives.length <= MAX_ALTERNATIVES && alternatives.every((a) => {
    const words = a.trim().split(/\s+/).filter(Boolean);
    return words.length >= 1 && words.length <= MAX_WORDS;
  });
}

/** A one-mark written question, before anything is known about what its mark scheme asks for. */
const isOneMarkShort = (q: DepthQuestion) => q.max_marks === 1 && (q.type == null || q.type === "short");

/** The depth a question calls for on its own, before the student's answer has been read. */
export function questionDepth(q: DepthQuestion): Depth {
  if (isExtendedAnswer(q)) return "extended";
  if (q.type === "multiple_choice") return "simple";
  return isOneMarkShort(q) && isFixedShortAnswer(q.mark_scheme) ? "simple" : "ordinary";
}

/** A reading one reader was sure of, both readers agreed on, the teacher checked, or the student typed. */
const CLEAN_READINGS = new Set(["agree", "single", "teacher", "typed"]);

/**
 * The depth an answer is marked at. A simple question stays simple only while its reading is clean:
 * a tick box the reader was unsure of gets a second marker and, if needed, the referee,
 * who is shown the image.
 */
export function markingDepth(q: DepthQuestion, readingStatus: string): Depth {
  const depth = questionDepth(q);
  return depth === "simple" && !CLEAN_READINGS.has(readingStatus) ? "ordinary" : depth;
}

export type MarkerName = "Strict" | "Meaning" | "Sceptic";

/**
 * Which markers see an answer. An ordinary answer the two disagree on goes straight to the referee:
 * a third marker in between agreed with the teacher on barely more than half of what it was sent.
 */
export function markersFor(depth: Depth): MarkerName[] {
  if (depth === "simple") return ["Strict"];
  if (depth === "extended") return ["Strict", "Meaning", "Sceptic"];
  return ["Strict", "Meaning"];
}
