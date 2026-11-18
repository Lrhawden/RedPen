import { isUnsure } from "./combineReadings";
import { isExtendedAnswer } from "./question-depth";

export interface ReaderReading {
  text: string;
  legibility: "clear" | "some_uncertain" | "illegible";
}

/** Answers whose image the markers are sent anyway, so a second reading of them buys nothing. */
const MARKED_FROM_IMAGE = new Set(["multiple_choice", "graph_diagram"]);

/** An answer that is one number, with or without a unit: "36", "0.5 A", "3000N", "9.8 m/s^2". */
const ONE_NUMBER = /^[-−+]?\d[\d\s.,]*\s?[a-zA-Z°%/^²³Ωμ]{0,6}\d?$/;

/**
 * Whether the second reader checks the first reading of an answer against its image.
 *
 * - A calculation that contains a digit, and any answer that is one number, always: a dropped line of
 *   working or a wrong digit changes the mark, and the first reader is sometimes sure of a wrong digit
 *   (a stray stroke read as a third digit), which nothing else would show.
 * - Any other written answer the first reader was unsure of ([a/b], [?], or not "clear"). The first
 *   reader's own doubt is a good guide: on a hand-checked class set it had flagged nearly every answer
 *   it misread, and the check put right about two in three of those.
 * Not checked: tick boxes and diagrams (the markers are sent the image), and extended answers (the
 * largest images, flagged for the teacher every time, and the check changed almost nothing in them).
 */
export function needsSecondReader(question: { type: string | null; max_marks?: number }, reading: ReaderReading | undefined): boolean {
  if (!reading || reading.text.trim() === "") return false;
  if (question.type === "calculation") return /\d/.test(reading.text) || isUnsure(reading);
  if (MARKED_FROM_IMAGE.has(question.type ?? "") || isExtendedAnswer({ type: question.type, max_marks: question.max_marks ?? 0 })) return false;
  return isUnsure(reading) || ONE_NUMBER.test(reading.text.trim());
}
