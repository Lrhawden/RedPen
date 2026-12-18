/**
 * The class cover sheet: the teacher's decisions on the class report's key takeaways, printed first, ahead
 * of the student sheets. Pure; no I/O. The PDF is drawn in cover-sheet.browser.ts.
 *
 * Why (owner's design): Red Pen is to be a CPD tool as much as a marking tool. For each takeaway, what the
 * students do not know and what to do about it, the teacher picks what they will do with this class, and
 * that record is what a head of department or senior leader sees: evidence that the test changed the
 * teaching. It is one sheet for the class, in the teacher's language, and never goes on a student's own
 * sheet, because a class-wide action may not apply to that student.
 */
import type { Priority } from "./examiner-report";

/** The three fixed choices (owner's decision: the ways that work best, so homework on its own is not one), then the teacher's own. */
export const TAKEAWAY_ACTIONS = [
  { id: "reteach", label: "Reteach it with a worked example" },
  { id: "retrieval", label: "Build it into retrieval starters over the next few weeks" },
  { id: "practice", label: "Set targeted practice questions on this gap" },
] as const;
export type TakeawayAction = (typeof TAKEAWAY_ACTIONS)[number]["id"] | "own";
export interface TakeawayDecision { action: TakeawayAction; own?: string }

/** At most this many takeaways are put to the teacher, and printed. */
export const MAX_TAKEAWAYS = 4;

/** A decision in words, or "" when none has been made (or the teacher's own was left empty). */
export function decisionText(d: TakeawayDecision | null | undefined): string {
  if (!d) return "";
  if (d.action === "own") return d.own?.trim() ?? "";
  return TAKEAWAY_ACTIONS.find((a) => a.id === d.action)?.label ?? "";
}

export interface CoverTakeaway { title: string; questions: string[]; students: number; marksLost: number; dontKnow: string; todo: string; minutes: number | null; decision: string }

/** The takeaways as the cover sheet prints them: the report's priorities in order, each with the teacher's decision. */
export function coverTakeaways(priorities: Priority[], decisions: (TakeawayDecision | null | undefined)[]): CoverTakeaway[] {
  return priorities.slice(0, MAX_TAKEAWAYS).map((p, i) => ({ title: p.title, questions: p.questions, students: p.students, marksLost: p.marks_lost, dontKnow: p.misconception, todo: p.action, minutes: p.minutes, decision: decisionText(decisions[i]) }));
}
