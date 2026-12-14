/**
 * "I'm happy": accept every flagged answer on the Check flagged answers step in one go (owner's request, December
 * 2026). Accepting keeps the AI's mark and reading exactly as they are and records that mark as the teacher's, which is
 * what clears the flag (scriptTotals counts an answer as to check only while teacher_marks is null). Pure, so the
 * choice of what can be accepted is tested.
 */

/** A flagged answer as the review list holds it. */
export interface AcceptCandidate { id: string; marks: number | null }

/**
 * The answers that can be accepted, grouped by the AI's mark so each mark is one update, and the ones left for the
 * teacher: an answer the AI gave no mark (not found, or marking did not finish) has nothing to accept, and is never
 * turned into a 0 here, because a missing answer is not a wrong one.
 */
export function acceptPlan(answers: AcceptCandidate[]): { byMark: Map<number, string[]>; accepted: number; skipped: string[] } {
  const byMark = new Map<number, string[]>();
  const skipped: string[] = [];
  let accepted = 0;
  for (const a of answers) {
    if (a.marks == null || !Number.isFinite(a.marks)) { skipped.push(a.id); continue; }
    byMark.set(a.marks, [...(byMark.get(a.marks) ?? []), a.id]);
    accepted++;
  }
  return { byMark, accepted, skipped };
}
