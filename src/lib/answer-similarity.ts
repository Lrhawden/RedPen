/**
 * Finding answers that say the same thing, so one teacher decision settles them all. Pure; no I/O.
 *
 * Wording is compared for free: case, punctuation, spelling-of-endings, small filler words and word
 * order are ignored, and two answers are alike when nearly all their words are shared. Answers that
 * make the same point in other words are left to a cheap AI check (similar-answers.functions.ts).
 */

/** Words that carry no science and vary from student to student. */
const FILLER = new Set(["a", "an", "the", "it", "its", "is", "are", "was", "be", "of", "to", "and", "so", "this", "that", "they", "there", "will", "would", "because", "as", "in", "on", "by", "then", "also", "very"]);

/** A word reduced to a rough stem, so "reacts", "reacting" and "reacted" match. */
function stem(word: string): string {
  let w = word;
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  // "collide" and "collid(ing)", "decrease" and "decreas(es)" meet at the same stem.
  return w.length > 4 && w.endsWith("e") ? w.slice(0, -1) : w;
}

/**
 * The words of an answer that matter, as a set of stems. Reader notes are reduced to their content:
 * "[reflection/refraction]" keeps both words, crossed-out "~~text~~" is dropped, "[?]" is dropped.
 * Subscript digits count as ordinary digits, so H₂O and H2O match.
 */
export function answerWords(text: string): Set<string> {
  const t = text
    .replace(/~~[^~]*~~/g, " ")
    .replace(/\[\?\]/g, " ")
    .replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 0x2080))
    .toLowerCase()
    .replace(/[^a-z0-9.^+-]+/g, " ");
  return new Set(t.split(/\s+/).map((w) => w.replace(/^[.\-+]+|[.\-+]+$/g, "")).filter((w) => w && !FILLER.has(w)).map(stem));
}

/** Share of words two answers have in common (Jaccard), 0 to 1. Two empty answers are alike. */
export function wordingSimilarity(a: string, b: string): number {
  const x = answerWords(a), y = answerWords(b);
  if (!x.size && !y.size) return 1;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / (x.size + y.size - shared);
}

/** At or above this share of shared words, two answers count as the same wording. */
export const SAME_WORDING = 0.8;

export type MatchKind = "same_wording" | "same_meaning";

/**
 * Groups answers to one question whose wording is alike, largest group first, each group in the
 * order given. An answer joins the first group whose first answer it matches; blank answers form
 * their own group.
 */
export function groupByWording<T extends { transcription: string }>(answers: T[], threshold = SAME_WORDING): T[][] {
  const groups: T[][] = [];
  for (const a of answers) {
    const g = groups.find((x) => wordingSimilarity(x[0]!.transcription, a.transcription) >= threshold);
    if (g) g.push(a); else groups.push([a]);
  }
  return groups.sort((a, b) => b.length - a.length);
}

/**
 * Whether a reading holds a reader's note rather than only the student's words: a described drawing or
 * tick box ("[diagram: ...]", "[chosen: C Pupil]", "[mark in top box]"), two possible readings ("[7/1]")
 * or an unreadable word ("[?]"). Such a reading is not wording a mark scheme can accept or refuse: a
 * teacher once saved "[ticked box: second option shown]" as an accepted answer, and every student who
 * ticked that question's first box, the right one, was then marked wrong.
 */
export function hasReaderNote(text: string): boolean {
  return /\[\?\]|\[[^\]]*(?::|\/)[^\]]*\]|\[[^\]]*\b(?:box|boxes|tick|ticked|cross|crossed|circled|ringed|drawn|diagram|graph|arrow|line|blank)\b[^\]]*\]/i.test(text);
}

/** Guidance lists as the markers see them: entries that are reader's notes, not wording, are left out. */
export const guidanceWordings = (entries: string[] | null | undefined): string[] => (entries ?? []).filter((e) => !hasReaderNote(e));

/** Why a reading can't be saved as guidance, for the teacher. */
export const READER_NOTE_MESSAGE = "This answer is a drawing, a tick box or an unclear reading, so there is no wording to save. Your mark for it is kept.";

/**
 * The line saved to the mark scheme guidance, so future marking makes the same decision without a
 * flag: full marks go to "accept", no marks to "do not accept", and part marks to "accept" with the
 * marks the teacher gave. Every entry says it is the teacher's, because markers follow a teacher's ruling
 * but treat the lists written at paper set-up only as examples. Null when there is no wording to save
 * (empty, or a reader's note).
 */
export function guidanceEntry(answer: string, marks: number, maxMarks: number): { list: "accept" | "reject"; text: string } | null {
  const wording = answer.replace(/\s+/g, " ").trim().slice(0, 300);
  if (!wording || hasReaderNote(wording)) return null;
  if (marks >= maxMarks) return { list: "accept", text: `${wording} (full marks, teacher's decision)` };
  if (marks <= 0) return { list: "reject", text: `${wording} (teacher gave 0)` };
  return { list: "accept", text: `${wording} (worth ${marks} of ${maxMarks} marks, teacher's decision)` };
}
