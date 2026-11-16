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

/** A sub-label a reader adds to a question's own number: (i), (ii), (a), (b), (1). */
const SUB_LABEL = /^(?:i{1,3}|iv|vi{0,3}|ix|x|[a-h]|\d)$/;

/**
 * The question on the paper that a reader's number belongs to, and the sub-label it added, or null.
 * A question printed as 2(e) with its answer lines labelled (i) mass and (ii) weight came back as
 * "2(e)(i)" and "2(e)(ii)", which match no question on the paper, so the whole answer was filed as
 * not found. A number that is a paper question's own number with one sub-label added belongs to that
 * question, unless the paper has a question with exactly that number.
 */
export function parentQuestion(k: string, paperKeys: ReadonlySet<string>): { parent: string; label: string } | null {
  if (paperKeys.has(k)) return null;
  for (const parent of paperKeys) {
    if (k.length > parent.length && k.startsWith(parent) && SUB_LABEL.test(k.slice(parent.length))) return { parent, label: k.slice(parent.length) };
  }
  return null;
}

/**
 * One entry per question, in first-seen order. `key` says which numbers are the same question
 * (the caller's own normalisation, applied after the part suffix is removed). With `paperKeys` (the
 * keys of the questions on the paper), an entry numbered as a sub-part of one of them is joined to
 * it, its text starting with its label: "(i) push off, cat will float".
 */
export function mergeReaderAnswers(answers: ReaderAnswer[], key: (number: string) => string, paperKeys?: ReadonlySet<string>): ReaderAnswer[] {
  const merged = new Map<string, ReaderAnswer>();
  for (const raw of answers) {
    let x = raw;
    let number = baseQuestionNumber(x.number);
    let k = key(number);
    const sub = paperKeys ? parentQuestion(k, paperKeys) : null;
    if (sub) {
      k = sub.parent;
      // Drop the trailing sub-label, written "(i)" or "i": "2(e)(i)" is question 2(e).
      number = [...merged.values()].find((m) => key(m.number) === k)?.number ?? number.replace(/\s*\(?\s*[a-z0-9]+\s*\)?\s*$/i, "");
      x = { ...x, text: x.text.trim() ? `(${sub.label}) ${x.text}` : x.text };
    }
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
