import type { Pass } from "./resolveMarks";

/** Exact, confident agreement between Strict and Meaning settles an ordinary answer; anything else goes to the Sceptic. */
export function needsSceptic(passes: Pass[]): boolean {
  if (passes.length < 2) return true;
  const [a, b] = passes;
  if (!a || !b || a.verdict === "unsure" || b.verdict === "unsure") return true;
  return a.marks !== b.marks || a.exam_marks !== b.exam_marks || a.verdict !== b.verdict;
}
