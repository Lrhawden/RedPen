/** Pure: combine independent marker passes, recompute verdicts, decide review flags. */
export type Verdict = "correct" | "partial" | "incorrect" | "unattempted" | "unsure";
export interface Pass { marks: number; exam_marks: number; verdict: Verdict; reason: string }
export type Resolved =
  | { dispute: false; marks: number; exam_marks: number; reason: string; agreement: "single" | "unanimous" | "majority" }
  | { dispute: true };

const majority = (xs: number[]) => {
  const counts = new Map<number, number>();
  for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
  for (const [v, n] of counts) if (n > xs.length / 2) return v;
  return undefined;
};

export function clampMarks(marks: number, exam: number, max: number) {
  const m = Math.min(max, Math.max(0, Math.round(Number.isFinite(marks) ? marks : 0)));
  const e = Math.min(m, Math.max(0, Math.round(Number.isFinite(exam) ? exam : 0)));
  return { marks: m, exam_marks: e };
}

export function resolveMarks(passes: Pass[], readingStatus: string): Resolved {
  if (passes.length === 1) { const p = passes[0]!; return { dispute: false, marks: p.marks, exam_marks: Math.min(p.exam_marks, p.marks), reason: p.reason, agreement: "single" }; }
  const ms = passes.map((p) => p.marks);
  const spread = Math.max(...ms) - Math.min(...ms);
  // Every marker gave the same mark: there is nothing for a referee to settle, even if one of them was unsure
  // or the reading was in doubt. The answer keeps its "AI unsure" and reading flags for the teacher, which come
  // from the verdicts and the reading. Where only the exam marks differ, the strictest stands. Measured on a
  // class of 440 answers: the referee changed 2 of the 32 marks sent to it only because the readers had
  // disagreed, and was right no more often than the markers it overruled.
  if (spread === 0) return { dispute: false, marks: ms[0]!, exam_marks: Math.min(ms[0]!, ...passes.map((p) => p.exam_marks)), reason: passes[0]!.reason, agreement: "unanimous" };
  const legible = readingStatus !== "differ" && readingStatus !== "illegible" && readingStatus !== "not_found";
  const unsure = passes.some((p) => p.verdict === "unsure");
  const m = majority(ms), e = majority(passes.map((p) => p.exam_marks));
  if (!unsure && legible && m !== undefined && spread <= 1 && e !== undefined) return { dispute: false, marks: m, exam_marks: Math.min(m, e), reason: passes.find((p) => p.marks === m)!.reason, agreement: "majority" };
  return { dispute: true };
}

export function verdictFor(marks: number, max: number, transcription: string): Exclude<Verdict, "unsure"> {
  if (marks >= max && max > 0) return "correct";
  if (marks === 0) return transcription.trim() ? "incorrect" : "unattempted";
  return "partial";
}

/** Whether the markers actually awarded different marks. An answer can also reach the referee because a marker was unsure or the reading was unclear. */
export function marksDiffer(passes: { marks: number | null; exam_marks: number | null }[]): boolean {
  return new Set(passes.map((p) => `${p.marks ?? 0}/${p.exam_marks ?? 0}`)).size > 1;
}

export const SIX_MARK_DIFFERED = "6-mark question, markers differed";
export const RANDOM_CHECK = "random check";

/**
 * Why an answer goes to the teacher. Two options keep the list to answers whose mark is really in doubt
 * (owner's request, December 2026: a triple class came back with about 500 things to check, many of them
 * "unclear handwriting" on clear writing and disagreements the referee had already settled):
 * - `refereeSettled`: the referee gave a sure verdict and its mark matches one of the markers'. The
 *   disagreement is then settled, and "markers disagreed" is not listed.
 * - `imageChecked`: the markers (and any referee) were shown the answer's image and told to read it
 *   themselves. If none of them was unsure, the reading doubt is settled, and the handwriting flags
 *   ("readers disagree", "unclear handwriting", "hard to read") are not listed.
 * - `extended`: for a 6-mark answer, whether its markers gave different marks and whether it is in the
 *   random check. A 6-mark answer is then flagged only for one of those, not every time.
 * Left out, each behaves as before.
 */
export function reviewReasons(o: { refereed: boolean; marksDiffered?: boolean; refereeSettled?: boolean; unsure: boolean; imageChecked?: boolean; extended?: { differed: boolean; sampled: boolean }; type: string | null; reading: string; calcFail: boolean }): string[] {
  const r: string[] = [];
  // Only say the markers disagreed when their marks differed; identical marks sent up for a second look are covered by "AI unsure" or the reading flags.
  if (o.refereed && o.marksDiffered !== false && !o.refereeSettled) r.push("markers disagreed");
  if (o.unsure) r.push("AI unsure");
  // A 6-mark answer: with `extended` given, only when its markers gave different marks (and "markers disagreed"
  // is not already listed) or it is in the random check (review-sample.ts); without it, always, as before.
  if (o.type === "extended") {
    if (!o.extended) r.push("6-mark question");
    else {
      if (o.extended.differed && !r.includes("markers disagreed")) r.push(SIX_MARK_DIFFERED);
      if (o.extended.sampled) r.push(RANDOM_CHECK);
    }
  }
  if (o.type === "graph_diagram") r.push("graph or diagram");
  const readingSettled = o.imageChecked === true && !o.unsure;
  if (!readingSettled) {
    if (o.reading === "differ") r.push("readers disagree");
    if (o.reading === "unclear") r.push("unclear handwriting");
    if (o.reading === "illegible") r.push("hard to read");
  }
  if (o.reading === "not_found") r.push("answer not found");
  if (o.calcFail) r.push("calculation doesn't add up");
  return r;
}

/** Script totals. exam rigour: a teacher mark is the exam mark too. */
/**
 * The marks that count. A teacher's mark always wins. A mark read off a teacher-marked script
 * (teacher_marks_status set) is the mark at every standard; a review override on an AI-marked
 * script still keeps the AI's stricter exam mark unless the class marks at exam standard.
 */
export function effectiveMarks(a: { marks: number | null; exam_marks: number | null; teacher_marks: number | null; teacher_marks_status?: string | null }, rigour: string) {
  const marks = a.teacher_marks ?? a.marks ?? 0;
  return { marks, exam_marks: a.teacher_marks != null && (rigour === "exam" || a.teacher_marks_status != null) ? a.teacher_marks : Math.min(a.exam_marks ?? 0, marks) };
}

export function scriptTotals(answers: { marks: number | null; exam_marks: number | null; teacher_marks: number | null; teacher_marks_status?: string | null; needs_review: boolean }[], rigour: string) {
  let total = 0, exam = 0, review = 0;
  for (const a of answers) {
    const eff = effectiveMarks(a, rigour);
    total += eff.marks;
    exam += eff.exam_marks;
    if (a.needs_review && a.teacher_marks == null) review++;
  }
  return { total_marks: total, exam_total: exam, needs_review_count: review };
}

/**
 * A rough count for the progress line: one read per page, a second read of the few pages with a
 * calculation on them, two to four marker requests, sometimes a referee, and feedback.
 */
export function estimateRequests(pagesPerScript: number, scripts: number) {
  return Math.round((1.2 * pagesPerScript + 5) * scripts);
}
