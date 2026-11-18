/**
 * The marking request, split so that its opening is identical for every script of a paper.
 * Pure; no I/O.
 *
 * The opening holds the rules and the whole paper's mark scheme. It is the bulk of the request
 * and is marked for caching, so after the first script of a class the model re-reads it at the
 * cache rate. Anything that differs per student or per marker goes in the closing part only:
 * a single changed character in the opening would make every script pay full price again.
 */
export function sharedMarkingPrefix({ header, precedence, transcriptNote, notes = [], board, guidance }: {
  header: string;
  precedence: string;
  transcriptNote: string;
  /** Further standing instructions (how drawings and tick boxes are marked, the teacher's own rulings). The same for every script. */
  notes?: string[];
  board: string;
  guidance: unknown;
}): string {
  return `${header}
${precedence}
${transcriptNote}
${notes.map((n) => `${n}\n`).join("")}For every question give two marks:
- marks: the mark at this class's rigour
- exam_marks: what a ${board} examiner would award applying the board rules strictly
At exam-strict rigour these are the same. exam_marks can never be higher than marks.
- Blank answer in a visible answer area: verdict "unattempted", 0 marks. Missing and automatically handled areas are excluded before marking.
- Unreadable, or genuinely unsure which marking points are met: verdict "unsure" with your best-estimate marks.
- verdict describes marks: "correct" = full marks, "partial" = some marks, "incorrect" = attempted but 0.
- Marks are whole numbers from 0 to max_marks.
- reason: at most 25 words naming the marking points awarded and missed.
- Include calc only for calculation questions: the equation, substitution exactly as written, stated final answer and unit. Omit calc otherwise.
QUESTIONS, MARK SCHEME AND GUIDANCE
${JSON.stringify(guidance)}
Return only JSON, every requested question number exactly once:
{"answers":[{"number":"","marks":0,"exam_marks":0,"verdict":"","reason":"","calc":{"equation":"","substitution":"","stated_answer":"","stated_unit":""}}]}`;
}

/** The part that changes: which questions this marker is asked for, its role, and this student's answers. */
export function scopedMarkingSuffix(role: string, numbers: string[], transcripts: unknown): string {
  return `QUESTION NUMBERS TO MARK\n${JSON.stringify(numbers)}\n${role}\nTHIS STUDENT'S TRANSCRIPT\n${JSON.stringify(transcripts)}`;
}

/**
 * The same closing part cut in two, for markers who are all asked for the same answers (the three who
 * mark an extended answer). This student's answers come first and are cached with their images, so the
 * second and third markers re-read them at the cache rate; each marker's role comes last.
 */
export function studentMarkingPart(numbers: string[], transcripts: unknown): string {
  return `QUESTION NUMBERS TO MARK\n${JSON.stringify(numbers)}\nTHIS STUDENT'S TRANSCRIPT\n${JSON.stringify(transcripts)}`;
}
export function markerRolePart(role: string): string {
  return `${role}\nMark the question numbers listed above, from this student's transcript and any images attached with it.`;
}

/** Feedback is written only for answers below full marks, so it needs only their guidance. */
export function guidanceForFeedback<T extends { number: string }>(questions: T[], items: { number: string }[]): T[] {
  const numbers = new Set(items.map((item) => item.number));
  return questions.filter((question) => numbers.has(question.number));
}
