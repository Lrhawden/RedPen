/**
 * Reading ages, for writing feedback a student can read. Pure; no I/O.
 *
 * Stored in years (9.5 is 9 years 6 months). Schools write them in several ways, so the parser
 * accepts "9", "9.5", "9y 6m", "9 years 6 months", "9:06" and "9-06". A student's own reading age
 * wins over the class's; with neither, feedback is written as before, at GCSE level.
 */

export const MIN_READING_AGE = 5;
export const MAX_READING_AGE = 18;

/** A reading age in years, or null if the text is empty or not one. Out-of-range values are null. */
export function parseReadingAge(text: string | null | undefined): number | null {
  const t = (text ?? "").trim().toLowerCase();
  if (!t) return null;
  let years: number | null = null;
  const ym = t.match(/^(\d{1,2})\s*(?:y|yr|yrs|years?)\s*(?:(\d{1,2})\s*(?:m|mo|mths?|months?))?$/);
  const colon = t.match(/^(\d{1,2})\s*[:-]\s*(\d{1,2})$/);
  if (ym) years = Number(ym[1]) + (ym[2] ? Number(ym[2]) / 12 : 0);
  else if (colon) years = Number(colon[1]) + Number(colon[2]) / 12;
  else if (/^\d{1,2}(\.\d+)?\+?$/.test(t)) years = Number(t.replace("+", ""));
  if (years == null || !Number.isFinite(years)) return null;
  if (colon && Number(colon[2]) > 11) return null;
  if (ym?.[2] && Number(ym[2]) > 11) return null;
  const rounded = Math.round(years * 100) / 100;
  return rounded >= MIN_READING_AGE && rounded <= MAX_READING_AGE ? rounded : null;
}

/** "9y 6m", for showing a stored reading age. */
export function formatReadingAge(years: number | null | undefined): string {
  if (years == null) return "";
  const whole = Math.floor(years);
  const months = Math.round((years - whole) * 12);
  return months === 12 ? `${whole + 1}y` : months ? `${whole}y ${months}m` : `${whole}y`;
}

/** The reading age feedback is written for: the student's own, else the class's, else none. */
export function effectiveReadingAge(student: number | string | null | undefined, cls: number | string | null | undefined): number | null {
  const n = (v: number | string | null | undefined) => (v == null || v === "" ? null : Number(v));
  const s = n(student), c = n(cls);
  return s != null && Number.isFinite(s) ? s : c != null && Number.isFinite(c) ? c : null;
}

/** How sentences and words are kept for a reading age: the part of the guidance that depends on the age alone. */
export function readingAgeStyle(years: number): string {
  if (years < 8) return "Use very short sentences of no more than 8 words, everyday words of one or two syllables, and explain any science word in a few simple words the first time you use it.";
  if (years < 10) return "Use short sentences of no more than 12 words, one idea in each, and everyday words. Explain any science word the first time you use it.";
  if (years < 12) return "Use sentences of no more than 15 words and common words. Give a short meaning for any science word that is not in the question.";
  if (years < 14) return "Use clear sentences of no more than 20 words. Science words from the question and mark scheme are fine.";
  return "Exam-style wording and science vocabulary are fine.";
}

/**
 * How to write for a reading age, as prompt text. The science is never watered down: a key word
 * is still taught, but explained in plain words when the reader is young.
 */
export function readingAgeGuidance(years: number | null): string {
  if (years == null) return "";
  return `WRITE FOR A READING AGE OF ${formatReadingAge(years)}. Keep the science correct and still name the key word, but write so this student can read every sentence on their own. This replaces any reading age mentioned above. ${readingAgeStyle(years)}`;
}
