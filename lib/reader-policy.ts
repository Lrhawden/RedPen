export interface ReaderReading {
  text: string;
  legibility: "clear" | "some_uncertain" | "illegible";
}

/** Economy's second reader is reserved for answers where independent checking adds information. */
export function needsSecondReader(question: { type: string | null }, reading: ReaderReading | undefined): boolean {
  if (question.type === "extended" || question.type === "graph_diagram") return true;
  if (!reading || reading.legibility !== "clear") return true;
  return /\d/.test(reading.text) || reading.text.includes("[?]") || /\[[^\]\n]*\/[^\]\n]*\]/.test(reading.text);
}
