/**
 * What a reader is told about a question besides its number. Pure; no I/O.
 *
 * A reader never sees the mark scheme or the correct answer. It is given the printed question, because
 * a word or a digit that could be read two ways is usually settled by what was asked: with the question
 * in the label, the first reader's readings of a hand-checked class set went from 79% right to 83%.
 */
import { optionsForReader } from "./mcq-options";

/** The most of a printed question a label quotes: enough for any one question part, and a bound on what each page costs. */
export const MAX_QUESTION_CONTEXT = 400;

/** The printed question on one line, without the Options line a tick-box question carries, cut at a word. */
export function questionForReader(questionText: string | null | undefined): string {
  const text = (questionText ?? "").split("\n").filter((line) => !/^\s*options\s*:/i.test(line)).join(" ").replace(/\s+/g, " ").trim();
  if (text.length <= MAX_QUESTION_CONTEXT) return text;
  const cut = text.slice(0, MAX_QUESTION_CONTEXT);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), MAX_QUESTION_CONTEXT - 40)).trimEnd()}…`;
}

/**
 * The label above one answer image. A tick-box question names its options, so the reader can say which
 * was chosen; any other question quotes its printed wording above its first image.
 */
export function readerLabel(q: { number: string; type: string | null; question_text?: string | null }, regionIndex = 0): string {
  const part = regionIndex > 0 ? ` (part ${regionIndex + 1})` : "";
  const options = q.type === "multiple_choice" ? optionsForReader(q.question_text) : "";
  if (options) return `Question ${q.number} (${options}):${part}`;
  const printed = regionIndex > 0 ? "" : questionForReader(q.question_text);
  return printed ? `Question ${q.number}. The printed question, for context only: ${JSON.stringify(printed)}. The student's answer:` : `Question ${q.number}:${part}`;
}

/** The note that shows the second reader what the first reader made of an answer. */
export const firstReadingNote = (text: string) => `First reading (may be wrong): ${JSON.stringify(text)}`;
