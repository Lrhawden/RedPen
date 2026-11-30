/**
 * What feedback a student gets, as the teacher chose it for the assessment. Pure; no I/O.
 *
 * Only questions the student lost marks on get feedback, and at most `limit` of them, picked in
 * the teacher's order of priority. Each picked question gets the parts the teacher ticked: the
 * per-student ones are written for this student (what was missed, the key word); the rest come from
 * the question's breakdown, written once per paper and editable by the teacher.
 */
import { z } from "zod";
import { isExtendedAnswer } from "./question-depth";

export const FEEDBACK_PARTS = ["missed", "keyword", "steps", "model_answer", "mistake", "practice", "hint"] as const;
export type FeedbackPart = (typeof FEEDBACK_PARTS)[number];

export const FEEDBACK_PART_LABELS: Record<FeedbackPart, string> = {
  missed: "What you missed",
  keyword: "Key word",
  steps: "How to answer it",
  model_answer: "Model answer",
  mistake: "Common mistake",
  practice: "Try this question",
  hint: "Give hints instead of answers on near misses",
};

/** Ticked when an assessment is made. Matches the column default in migration 0020. */
export const DEFAULT_FEEDBACK_PARTS: FeedbackPart[] = ["missed", "keyword", "model_answer", "practice"];
export const DEFAULT_FEEDBACK_LIMIT = 5;
export const MAX_FEEDBACK_LIMIT = 50;

/** The parts that come from the paper's breakdown rather than from this student's answer. */
export const BREAKDOWN_PARTS: FeedbackPart[] = ["steps", "model_answer", "mistake", "practice"];

export const FEEDBACK_PRIORITIES = ["long_first", "most_lost", "paper_order"] as const;
export type FeedbackPriority = (typeof FEEDBACK_PRIORITIES)[number];
export const FEEDBACK_PRIORITY_LABELS: Record<FeedbackPriority, string> = {
  long_first: "Longest answers first (6-markers, then longer written answers)",
  most_lost: "Most marks lost first",
  paper_order: "In paper order",
};

/** The parts an assessment asks for, in a fixed order, ignoring anything unknown. */
export function feedbackParts(stored: readonly string[] | null | undefined): FeedbackPart[] {
  if (!stored) return [...DEFAULT_FEEDBACK_PARTS];
  return FEEDBACK_PARTS.filter((p) => stored.includes(p));
}

export function feedbackPriority(stored: string | null | undefined): FeedbackPriority {
  return (FEEDBACK_PRIORITIES as readonly string[]).includes(stored ?? "") ? (stored as FeedbackPriority) : "long_first";
}

/** A limit of null means every question the student lost marks on. */
export function feedbackLimit(stored: number | null | undefined): number | null {
  if (stored == null) return null;
  return Math.min(MAX_FEEDBACK_LIMIT, Math.max(1, Math.round(stored)));
}

export interface FeedbackCandidate {
  number: string;
  max_marks: number;
  type?: string | null;
  /** Exam marks the student earned. */
  marks: number;
  /** Position on the paper, 0 first. */
  order: number;
}

/**
 * How much a question is worth giving feedback on, lower first:
 * 0 extended answers (6+ marks or typed extended), 1 longer written answers (3+ marks),
 * 2 calculations, 3 other written answers and diagrams, 4 multiple choice.
 */
export function feedbackTier(q: { max_marks: number; type?: string | null }): number {
  if (isExtendedAnswer(q)) return 0;
  if (q.type === "multiple_choice") return 4;
  if (q.type === "calculation") return 2;
  return q.max_marks >= 3 ? 1 : 3;
}

const lost = (c: FeedbackCandidate) => Math.max(0, c.max_marks - c.marks);

const byOrder = (a: FeedbackCandidate, b: FeedbackCandidate) => a.order - b.order;

/**
 * The questions the student lost marks on, most worth feedback first, in the teacher's order of
 * priority. Ties are broken by marks lost and then by paper order, so the order is the same every time.
 */
export function rankFeedbackQuestions<T extends FeedbackCandidate>(candidates: T[], priority: FeedbackPriority): T[] {
  return candidates.filter((c) => lost(c) > 0).sort((a, b) => {
    if (priority === "paper_order") return byOrder(a, b);
    if (priority === "most_lost") return lost(b) - lost(a) || feedbackTier(a) - feedbackTier(b) || byOrder(a, b);
    return feedbackTier(a) - feedbackTier(b) || lost(b) - lost(a) || byOrder(a, b);
  });
}

/** The questions that get feedback, returned in paper order. A question at full marks never does. */
export function chooseFeedbackQuestions<T extends FeedbackCandidate>(candidates: T[], limit: number | null, priority: FeedbackPriority): T[] {
  const ranked = rankFeedbackQuestions(candidates, priority);
  const kept = limit == null ? ranked : ranked.slice(0, Math.max(0, limit));
  return kept.sort(byOrder);
}

/** At most this many chosen questions get a retry question written for this student. */
export const MAX_RETRIES = 2;

/**
 * The chosen questions that get a retry question: the first MAX_RETRIES in the teacher's order of
 * priority (most lost or highest tier first), so only one or two short questions are written.
 * Returned in the same priority order.
 */
export function retryTargets<T extends FeedbackCandidate>(chosen: T[], priority: FeedbackPriority, max = MAX_RETRIES): T[] {
  return rankFeedbackQuestions(chosen, priority).slice(0, Math.max(0, max));
}

export type FeedbackStyle = "hint" | "fix";

/**
 * Whether a question's feedback points to the error (hint) or gives the fix. With hints on, a near
 * miss gets a hint: an answer that lost exactly one mark (a 1-mark question scored 0 included, the
 * owner's decision), or lost less than half the marks. Every other answer keeps the fix.
 */
export function feedbackStyle(marks: number, max: number, hintsOn: boolean): FeedbackStyle {
  if (!hintsOn || !(max > 0)) return "fix";
  const lostMarks = Math.max(0, max - marks);
  if (lostMarks <= 0) return "fix";
  return lostMarks === 1 || lostMarks < max / 2 ? "hint" : "fix";
}

export const breakdownSchema = z.object({
  steps: z.array(z.string()).default([]),
  model_answer: z.string().default(""),
  mistake: z.string().default(""),
  practice_question: z.string().default(""),
  practice_answer: z.string().default(""),
  /** For the "Try it again" side: the idea behind the question in two or three sentences, and in more depth. */
  explainer: z.string().default(""),
  explainer_deep: z.string().default(""),
  /** Sentence starters, for classes given support: one for the practice question and one for the question itself. */
  practice_starter: z.string().default(""),
  question_starter: z.string().default(""),
  /** Key words a full-mark answer uses. */
  key_words: z.array(z.string()).default([]),
  /**
   * "What full marks looks like", for the partner marking with an answer slip: each creditable point in plain
   * words with its marks, or for a question marked in levels, what each level looks like. Printed on the slip in
   * place of the exam board's own wording, which a student cannot mark from.
   */
  mark_points: z.array(z.string()).default([]),
  /** Set once the teacher changes it, so writing the breakdowns again leaves it alone. */
  edited: z.boolean().default(false),
});
export type Breakdown = z.infer<typeof breakdownSchema>;

/** A stored breakdown, or null if there is none or it cannot be read. */
export function readBreakdown(value: unknown): Breakdown | null {
  if (value == null) return null;
  const parsed = breakdownSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Whether a breakdown has the "Try it again" explainers (breakdowns written before them do not). */
export const hasExplainers = (b: Breakdown | null): boolean => !!b?.explainer.trim();

/** Whether a breakdown has everything the "Try it again" side and the answer slips use (older ones lack some). */
export const hasSlipParts = (b: Breakdown | null): boolean => hasExplainers(b) && !!b?.mark_points.some((l) => l.trim());

/** Whether a question still needs a breakdown written for the parts asked for. */
export function needsBreakdown(value: unknown, parts: readonly FeedbackPart[]): boolean {
  return parts.some((p) => BREAKDOWN_PARTS.includes(p)) && !readBreakdown(value);
}

/**
 * The breakdown lines printed under a question's feedback, one paragraph each, in a fixed order.
 * The practice answer is for the teacher and is never printed for the student.
 */
export function breakdownLines(value: unknown, parts: readonly FeedbackPart[]): string[] {
  const b = readBreakdown(value);
  if (!b) return [];
  const has = (p: FeedbackPart) => parts.includes(p);
  const steps = b.steps.map((s) => s.trim().replace(/[.\s]+$/, "")).filter(Boolean);
  return [
    has("steps") && steps.length ? `How to answer it: ${steps.join(". ")}.` : "",
    has("model_answer") && b.model_answer.trim() ? `Model answer: ${b.model_answer.trim()}` : "",
    has("mistake") && b.mistake.trim() ? `Common mistake: ${b.mistake.trim()}` : "",
    has("practice") && b.practice_question.trim() ? `Try this: ${b.practice_question.trim()}` : "",
  ].filter(Boolean);
}

/**
 * The practice question a student is given for one answer: the retry written for their own error
 * when there is one, else the paper's breakdown practice question, else "".
 */
export function practiceFor(retry: string | null | undefined, breakdown: unknown): string {
  return retry?.trim() || readBreakdown(breakdown)?.practice_question.trim() || "";
}
