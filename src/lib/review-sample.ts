/**
 * Pure: the random check of 6-mark answers. Every 6-mark answer used to be flagged, which on a triple paper
 * with two of them and 35 students is 70 checks before anything else (owner's decision, December 2026). Now a
 * 6-mark answer is flagged when its markers differed, and a few more are picked at random so the teacher still
 * sees the AI's marking of long answers.
 *
 * The pick is fixed, not random each run: the SAMPLE_SIZE students of the class who rank first by a hash of
 * the assessment and student id each have one 6-mark answer checked, chosen the same way. Marking a script again
 * picks the same answers, and every script can work out its own share without knowing how far the others are.
 * A student in the sample who did not sit the test means one fewer check.
 */
export const SAMPLE_SIZE = 5;

/** FNV-1a: a small, stable string hash. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/** The 6-mark question picked for this student's random check, or null when the student is not in the sample. */
export function sampledQuestion(assessmentId: string, studentId: string | null, classStudentIds: string[], extendedQuestionIds: string[], size = SAMPLE_SIZE): string | null {
  if (!studentId || !extendedQuestionIds.length || size <= 0) return null;
  const ranked = [...new Set([...classStudentIds, studentId])].sort((a, b) => hash(`${assessmentId}:${a}`) - hash(`${assessmentId}:${b}`) || a.localeCompare(b));
  if (!ranked.slice(0, size).includes(studentId)) return null;
  return extendedQuestionIds[hash(`${assessmentId}:${studentId}:q`) % extendedQuestionIds.length]!;
}
