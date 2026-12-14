/**
 * Spotting a reading that may be a misread of the handwriting. Pure; no I/O and no model.
 *
 * A reader does not see the mark scheme, so a word it gets one letter wrong ("tendan" for "tendon",
 * "Harm up" for "warm up") reaches the markers as a wrong answer. A word in the reading that is not
 * a word the paper uses, but is one letter away from a word the mark scheme wants, is the sign: the
 * markers are then shown the image of the answer, and an answer that still loses marks is flagged for
 * the teacher. The reading itself is never changed. Science has many pairs of near words that mean
 * different things, and turning a student's wrong word into the right one would give a mark that was
 * not earned.
 */
export interface Misread { written: string; expected: string }

/** The review flag an answer carries when it lost marks and may have been misread. */
export const MISREAD_REASON = "possible misread";

/** Shorter words are too alike by chance ("can" and "cat") to say anything. */
export const MIN_WORD = 4;

/** Everyday words that sit one letter from a science word ("might" and "light") far more often than a misread does. */
const EVERYDAY = new Set("about after again also back because been being both came come could does down each even every from gets give goes gone have here into just like made make many might more most much must only other over right same shall should some such take than that their them then there these they thing this those through time under very want well went were what when where which while will with would your".split(" "));

const wordsOf = (text: string) => text.toLowerCase().replace(/\[[^\]]*\]/g, " ").split(/[^a-z]+/).filter((w) => w.length >= MIN_WORD);

/** The same word in another form (muscle and muscles, absorb and absorbed) is not a misread. */
function sameWord(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return long.startsWith(short) && ["", "s", "es", "d", "ed", "ing", "ly"].includes(long.slice(short.length));
}

/** True when one letter changed, added, dropped, or two neighbouring letters swapped. */
export function oneLetterApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.slice(i) === long.slice(i + 1);
}

/**
 * The first word of a reading that may be a misread of a word the mark scheme wants, or null.
 * `wanted` is the mark scheme with its accepted wordings and key words. The question's own wording
 * gives no exemption: "Harm up" was read for "warm up" under a question that asked how a dancer
 * avoids harm, and that is the reading this has to catch.
 */
export function possibleMisread(transcription: string, wanted: string[]): Misread | null {
  const targets = [...new Set(wanted.flatMap(wordsOf))];
  for (const written of wordsOf(transcription)) {
    if (EVERYDAY.has(written) || targets.some((t) => sameWord(written, t))) continue;
    const expected = targets.find((t) => oneLetterApart(written, t));
    if (expected) return { written, expected };
  }
  return null;
}

/** The review flag on an answer area where writing was found but the reader returned nothing. */
export const NOT_READ_REASON = "writing found but not read";

/**
 * Whether the markers, sent the image of an answer the reader returned nothing for, all found it blank.
 * Such an answer is not flagged "writing found but not read": the ink check is fooled by print showing
 * through from the back of the sheet, and a blank 6(c), 8(d) and 10(c) on one script were all flagged.
 * A single marker who saw writing, or who was unsure, keeps the flag.
 */
export const seenBlank = (verdicts: (string | null | undefined)[]) => verdicts.length > 0 && verdicts.every((v) => v === "unattempted");

/**
 * Why a marker should read this answer from its image rather than trust the reading, or null.
 * - "not_read": the ink check found writing in the answer area (it was not filed as blank), but the
 *   reader returned nothing. A faint "rainbow" in light pencil was marked unattempted this way.
 * - "short": the whole answer is one number or a letter or two. A 1 written with a flag on top was
 *   read as 4; such an answer has no other words to show a misread.
 * - "misread": a word one letter away from a word the mark scheme wants (possibleMisread).
 * - "unclear": the reader itself was unsure of the handwriting, or two readers read it differently.
 *   A reader does not know the question, so "24 N" came back as "241" and as "2Cf"; a marker who
 *   knows what is being asked reads such an answer far more surely from the image.
 * Not asked of a reading the teacher has checked, an answer the student typed, an answer filed as blank, or one not found.
 * `inkChecked` is false on a paper read as whole pages, where no ink check is made, so an empty reading
 * there is just a blank answer.
 */
export type LookReason = "not_read" | "short" | "misread" | "unclear";
/** Readings the reader was not sure of. */
const UNSURE_READINGS = new Set(["unclear", "differ", "illegible"]);
export function lookAgain(a: { transcription: string; reading_status: string }, wanted: string[], inkChecked = true): LookReason | null {
  if (["teacher", "typed", "blank_auto", "not_found"].includes(a.reading_status)) return null;
  const text = a.transcription.replace(/~~[^~]*~~/g, " ").trim();
  if (!text) return inkChecked ? "not_read" : null;
  if (/^[A-Za-z0-9]{1,2}[.)]?$/.test(text)) return "short";
  if (possibleMisread(text, wanted)) return "misread";
  return UNSURE_READINGS.has(a.reading_status) ? "unclear" : null;
}
