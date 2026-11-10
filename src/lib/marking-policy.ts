import type { Pass } from "./resolveMarks";

/** Standard finalises exact, confident Strict+Meaning agreement; everything else needs Sceptic. */
export function standardNeedsSceptic(passes: Pass[]): boolean {
  if (passes.length < 2) return true;
  const [a, b] = passes;
  if (!a || !b || a.verdict === "unsure" || b.verdict === "unsure") return true;
  return a.marks !== b.marks || a.exam_marks !== b.exam_marks || a.verdict !== b.verdict;
}
