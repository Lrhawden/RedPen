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
  /** The idea behind the question in two or three sentences, printed first where the question is explained. */
  explainer: z.string().default(""),
  /**
   * No longer written or printed (they belonged to the "Try it again" side, which the extension questions
   * replaced). Kept so a breakdown stored with them still reads and a teacher's wording is not lost.
   */
  explainer_deep: z.string().default(""),
  practice_starter: z.string().default(""),
  question_starter: z.string().default(""),
  mark_points: z.array(z.string()).default([]),
  /** Key words a full-mark answer uses. */
  key_words: z.array(z.string()).default([]),
  /** Facts or terms the question rests on, each as "Term: what it means". Printed on the student's sheet. */
  key_facts: z.array(z.string()).default([]),
  /**
   * The extension ladder (EXTENSION_LADDER): new questions a student answers after reading this breakdown,
   * each a small step harder than the one before, and their answers in the same order. The answers are
   * printed only on the answer slips.
   */
  extension_questions: z.array(z.string()).default([]),
  extension_answers: z.array(z.string()).default([]),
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

/**
 * The extension ladder, in the order it is stored: the same four steps as the owner's EduAdapt question
 * breakdowns, so a question leads on from what the breakdown has just taught.
 */
export const EXTENSION_LADDER = ["recall", "same", "apply", "stretch"] as const;
/** How many extension questions a student gets on each question: the teacher picks, starting on all four. */
export const EXTENSION_COUNTS = [1, 2, 3, 4] as const;
export const DEFAULT_EXTENSION_COUNT = 4;
/** Fewer questions keep the later, harder steps (as EduAdapt does): one is "apply"; two add "stretch"; three add "recall". */
const LADDER_PICKS: Record<number, number[]> = { 1: [2], 2: [2, 3], 3: [0, 2, 3], 4: [0, 1, 2, 3] };

export interface ExtensionItem { question: string; answer: string }

/**
 * The extension questions printed for one question, with their answers for the slip. A full ladder is cut
 * down by step; a shorter one (a teacher's own questions) is taken from the top.
 */
export function extensionFor(b: Breakdown | null, count: number = DEFAULT_EXTENSION_COUNT): ExtensionItem[] {
  if (!b) return [];
  const all = b.extension_questions.map((q, i) => ({ question: q.trim(), answer: b.extension_answers[i]?.trim() ?? "" }));
  const n = Math.min(EXTENSION_LADDER.length, Math.max(1, Math.round(count)));
  const picked = all.length === EXTENSION_LADDER.length ? LADDER_PICKS[n]!.map((i) => all[i]!) : all.slice(0, n);
  return picked.filter((x) => x.question);
}

/** Whether a breakdown has what the student sheet prints: the explainer and the extension questions (older ones lack them). */
export const hasSheetParts = (b: Breakdown | null): boolean => !!b?.explainer.trim() && !!b.extension_questions.some((q) => q.trim());

/** A breakdown with nothing in it, to build one from. */
export const EMPTY_BREAKDOWN: Breakdown = breakdownSchema.parse({});

/**
 * An older breakdown with the parts it lacks filled in from a freshly written one. Everything it already
 * has is kept, a teacher's wording above all. The extension questions and answers are only ever taken
 * together, so an answer is never printed against another question.
 */
export function addMissingParts(now: Breakdown, fresh: Breakdown): Breakdown {
  const keep = (have: string, other: string) => (have.trim() ? have : other);
  const keepList = (have: string[], other: string[]) => (have.some((x) => x.trim()) ? have : other);
  const ownLadder = now.extension_questions.some((x) => x.trim());
  return {
    ...now,
    explainer: keep(now.explainer, fresh.explainer),
    key_words: keepList(now.key_words, fresh.key_words),
    key_facts: keepList(now.key_facts, fresh.key_facts),
    extension_questions: ownLadder ? now.extension_questions : fresh.extension_questions,
    extension_answers: ownLadder ? now.extension_answers : fresh.extension_answers,
  };
}

/** At most this many questions are written in one request: a reply of about ten thousand tokens, a couple of minutes. */
export const BREAKDOWN_GROUP = 8;

/** A paper's questions in groups for writing, in order and as even as they go (17 questions: 6, 6 and 5). */
export function breakdownGroups<T>(questions: T[], size = BREAKDOWN_GROUP): T[][] {
  const groups = Math.ceil(questions.length / size);
  const per = Math.ceil(questions.length / Math.max(1, groups));
  return Array.from({ length: groups }, (_, i) => questions.slice(i * per, (i + 1) * per));
}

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
