import { isExtendedAnswer, readsOnce } from "./question-depth";

export interface ReaderReading {
  text: string;
  legibility: "clear" | "some_uncertain" | "illegible";
}

/** none: the first reading stands. second: an independent second reader. best: the strongest reader. */
export type SecondRead = "none" | "second" | "best";

const UNSURE = (text: string) => text.includes("[?]") || /\[[^\]\n]*\/[^\]\n]*\]/.test(text);

/**
 * Which second reading, if any, an answer gets after the first. A second reader is paid for only
 * where an independent look adds information:
 * - an extended answer is always read again, by the strongest reader;
 * - a diagram, an answer the first reader was unsure of, and any other answer containing a digit are read again;
 * - a tick box or one-mark answer the first reader was sure of is not.
 */
export function secondReadFor(question: { type: string | null; max_marks: number }, reading: ReaderReading | undefined): SecondRead {
  if (isExtendedAnswer(question)) return "best";
  if (question.type === "graph_diagram") return "second";
  if (!reading || reading.legibility !== "clear" || UNSURE(reading.text)) return "second";
  if (readsOnce(question)) return "none";
  return /\d/.test(reading.text) ? "second" : "none";
}
