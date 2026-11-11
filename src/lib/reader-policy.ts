export interface ReaderReading {
  text: string;
  legibility: "clear" | "some_uncertain" | "illegible";
}

/**
 * Whether an answer is read a second time, independently. Almost every answer is read once.
 *
 * A second reading only earns its cost where a disagreement would raise a flag that nothing else
 * raises. An answer the first reader was unsure of is flagged for the teacher anyway, and so is every
 * extended answer and every diagram, so none of those is read again. A calculation is: a dropped line
 * of working or a wrong digit changes the mark, and nothing else would show it.
 */
export function needsSecondReader(question: { type: string | null }, reading: ReaderReading | undefined): boolean {
  return question.type === "calculation" && !!reading && /\d/.test(reading.text);
}
