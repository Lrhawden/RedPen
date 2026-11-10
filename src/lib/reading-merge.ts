/**
 * A reader should return one entry per question, but a question with several answer areas
 * sometimes comes back once per area. Keeping only the last entry loses the rest of the answer,
 * so entries for the same question are joined in the order they were returned. Pure; no I/O.
 */
import type { Legibility } from "./combineReadings";
import type { Where } from "./answer-band";

export interface ReaderAnswer { number: string; text: string; legibility: Legibility; answer_area_visible: boolean; where?: Where | null | undefined }

/** "3(d) (part 2)" and "3(d) part 2" are question 3(d). */
export const baseQuestionNumber = (number: string) => number.replace(/[\s,:-]*\(?\bpart\s*\d+\)?\s*$/i, "").trim();

const WORST: Legibility[] = ["clear", "some_uncertain", "illegible"];

/** Where the joined answer sits: the span covering both when they are on the same image, otherwise the first known place. */
function joinWhere(a: Where | null | undefined, b: Where | null | undefined): Where | null | undefined {
  if (!a) return b;
  if (!b || a.image !== b.image) return a;
  return { image: a.image, top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) };
}

/**
 * One entry per question, in first-seen order. `key` says which numbers are the same question
 * (the caller's own normalisation, applied after the part suffix is removed).
 */
export function mergeReaderAnswers(answers: ReaderAnswer[], key: (number: string) => string): ReaderAnswer[] {
  const merged = new Map<string, ReaderAnswer>();
  for (const x of answers) {
    const number = baseQuestionNumber(x.number);
    const k = key(number);
    const seen = merged.get(k);
    if (!seen) { merged.set(k, { ...x, number }); continue; }
    // A part whose area is not visible adds nothing; a visible one must not be hidden by it.
    const visible = [seen, x].filter((p) => p.answer_area_visible);
    const parts = visible.length ? visible : [seen, x];
    merged.set(k, {
      number: seen.number,
      text: parts.map((p) => p.text).filter((t) => t.trim() !== "").join("\n"),
      legibility: WORST[Math.max(...parts.map((p) => WORST.indexOf(p.legibility)))]!,
      answer_area_visible: visible.length > 0,
      where: parts.map((p) => p.where).reduce(joinWhere, undefined),
    });
  }
  return [...merged.values()];
}
