/**
 * Class examiner report: what one class needs to be taught next, ranked by where the most marks were
 * lost, with the misconceptions behind them and a short lesson action for each. Pure; no I/O.
 *
 * The owner asked for a report that tells a teacher where the most progress can be made in the
 * least time, not a page of comments on every question. So the model groups the class's lost marks
 * into at most three priorities by the idea behind them, names the misconceptions with a typical
 * answer, and suggests a short activity and a check question for each. Every figure (marks lost,
 * students affected, the share of all lost marks, the secure questions) is worked out here from the
 * marks, never by the model, and the priorities are ranked by those figures. Names are never used:
 * a student is counted by an anonymous script id only.
 */
import { z } from "zod";
import { examMark } from "./analysis";
import { examinerNotesFor, type NotesPaper } from "./examiner-notes";
import { questionKey } from "./question-number";

export interface ReportQuestion { id: string; number: string; max_marks: number; type?: string | null; question_text: string; mark_scheme: string; topic?: string | null }
export interface ReportAnswer {
  /** Used only to count how many different students lost marks; never sent to the model. */
  script_id?: string;
  question_id: string;
  marks: number | null;
  exam_marks: number | null;
  teacher_marks: number | null;
  teacher_marks_status?: string | null;
  reading_status: string;
  transcription: string;
  reason: string | null;
  /** The kind of error the student's feedback was about (migration 0025), on answers chosen for feedback. */
  feedback_level?: string | null;
}

export type LevelCounts = { task: number; process: number; exam_technique: number };

/** How many answers' feedback was about each kind of error. Null when none was labelled. */
export function levelCounts(answers: ReportAnswer[]): LevelCounts | null {
  const out: LevelCounts = { task: 0, process: 0, exam_technique: 0 };
  let any = false;
  for (const a of answers) {
    const l = a.feedback_level;
    if (l === "task" || l === "process" || l === "exam_technique") { out[l]++; any = true; }
  }
  return any ? out : null;
}

export interface QuestionStats {
  /** Answers counted: everything but answers that were not found on the scans. */
  answered: number;
  /** Mean mark as a percentage of the maximum, to the nearest whole number. */
  mean_pct: number;
  full_pct: number;
  zero_pct: number;
  /** How many students got each mark, from 0 to the maximum. */
  spread: number[];
}

export interface ReportInputQuestion {
  number: string;
  max_marks: number;
  type: string | null;
  question: string;
  mark_scheme: string;
  stats: QuestionStats;
  marker_reasons: string[];
  sample_answers: { marks: number; answer: string }[];
  /** Marks the whole class lost on this question, and how many students lost any. */
  marks_lost: number;
  students_losing_marks: number;
  /** What exam board examiners report students nationally getting wrong on this topic (examiner-notes.ts; AQA physics papers only). */
  national_notes?: string[];
  /**
   * How many students' feedback on this question was about a knowledge error (task), a method error
   * (process) or not meeting the command word (exam_technique). Only answers chosen for feedback are labelled.
   */
  feedback_levels?: LevelCounts;
}

const clip = (t: string, n: number) => { const s = t.replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

/** The class's figures for one question, at exam standard, with the teacher's mark counting first. */
export function questionStats(q: ReportQuestion, answers: ReportAnswer[], rigour: string): QuestionStats {
  const counted = answers.filter((a) => a.reading_status !== "not_found" || a.teacher_marks != null);
  const marks = counted.map((a) => Math.max(0, Math.min(q.max_marks, examMark(a, rigour))));
  const spread = Array.from({ length: q.max_marks + 1 }, (_, m) => marks.filter((x) => x === m).length);
  const total = marks.reduce((n, m) => n + m, 0);
  return {
    answered: marks.length,
    mean_pct: pct(total, marks.length * q.max_marks),
    full_pct: pct(marks.filter((m) => m === q.max_marks).length, marks.length),
    zero_pct: pct(marks.filter((m) => m === 0).length, marks.length),
    spread,
  };
}

/**
 * Up to `max` anonymous answers spread across the marks awarded, lowest first, so the model sees
 * what weak, middling and strong answers looked like. Blank answers are left out; each is clipped.
 */
export function sampleAnswers(q: ReportQuestion, answers: ReportAnswer[], rigour: string, max = 6): { marks: number; answer: string }[] {
  const written = answers
    .filter((a) => a.transcription.trim() && a.reading_status !== "not_found" && a.reading_status !== "blank_auto")
    .map((a) => ({ marks: examMark(a, rigour), answer: clip(a.transcription, 300) }))
    .sort((a, b) => a.marks - b.marks || a.answer.localeCompare(b.answer));
  if (written.length <= max) return written;
  const picked = new Set<number>();
  for (let i = 0; i < max; i++) picked.add(Math.round((i * (written.length - 1)) / (max - 1)));
  return [...picked].sort((a, b) => a - b).map((i) => written[i]!);
}

/** The markers' reasons for answers below full marks, most common first, duplicates once. */
export function commonReasons(q: ReportQuestion, answers: ReportAnswer[], rigour: string, max = 8): string[] {
  const counts = new Map<string, number>();
  for (const a of answers) {
    const r = (a.reason ?? "").trim();
    if (!r || examMark(a, rigour) >= q.max_marks) continue;
    const key = clip(r, 200);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([r]) => r);
}

/** Marks the class lost on one question, and how many answers lost any (answers not found are left out). */
function lossOf(q: ReportQuestion, answers: ReportAnswer[], rigour: string): { marks_lost: number; students_losing_marks: number } {
  const counted = answers.filter((a) => a.reading_status !== "not_found" || a.teacher_marks != null);
  const lost = counted.map((a) => q.max_marks - Math.max(0, Math.min(q.max_marks, examMark(a, rigour))));
  return { marks_lost: lost.reduce((n, l) => n + l, 0), students_losing_marks: lost.filter((l) => l > 0).length };
}

/** For each question (by questionKey), the marks each script lost on it. */
export function lossByScript(questions: ReportQuestion[], answers: ReportAnswer[], rigour: string): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const q of questions) {
    const m = new Map<string, number>();
    for (const a of answers) {
      if (a.question_id !== q.id || !a.script_id || (a.reading_status === "not_found" && a.teacher_marks == null)) continue;
      const lost = q.max_marks - Math.max(0, Math.min(q.max_marks, examMark(a, rigour)));
      if (lost > 0) m.set(a.script_id, (m.get(a.script_id) ?? 0) + lost);
    }
    out.set(questionKey(q.number), m);
  }
  return out;
}

/** How many different students lost marks on any of these questions, and how many marks in all. */
export function reach(numbers: string[], loss: Map<string, Map<string, number>>): { students: number; marks: number } {
  const students = new Set<string>();
  let marks = 0;
  for (const k of new Set(numbers.map(questionKey))) for (const [script, lost] of loss.get(k) ?? []) { students.add(script); marks += lost; }
  return { students: students.size, marks };
}

/** Everything the model is given for one class, question by question, in paper order. */
export function reportInput(questions: ReportQuestion[], answers: ReportAnswer[], rigour: string, paper?: NotesPaper | null): ReportInputQuestion[] {
  return questions.map((q) => {
    const mine = answers.filter((a) => a.question_id === q.id);
    return {
      number: q.number, max_marks: q.max_marks, type: q.type ?? null,
      question: clip(q.question_text, 400), mark_scheme: clip(q.mark_scheme, 700),
      stats: questionStats(q, mine, rigour),
      marker_reasons: commonReasons(q, mine, rigour),
      sample_answers: sampleAnswers(q, mine, rigour),
      ...lossOf(q, mine, rigour),
      ...((n) => (n.length ? { national_notes: n } : {}))(examinerNotesFor(q, paper)),
      ...((l) => (l ? { feedback_levels: l } : {}))(levelCounts(mine)),
    };
  });
}

const text = z.string().nullable().optional().transform((v) => v ?? "");
const numbers = z.array(z.union([z.string(), z.number()]).transform((v) => String(v).trim())).nullable().optional().catch(undefined).transform((v) => v ?? []);

export const examinerReportSchema = z.object({
  headline: text,
  /** Older reports called the headline "overview". */
  overview: text,
  priorities: z.array(z.object({
    title: text, questions: numbers, misconception: text, action: text,
    minutes: z.coerce.number().nullable().optional().catch(null).transform((v) => (v == null || !Number.isFinite(v) || v <= 0 ? null : Math.round(v))),
    check_question: text, check_answer: text,
  })).nullable().optional().catch(undefined).transform((v) => v ?? []),
  misconceptions: z.array(z.object({ belief: text, correct: text, questions: numbers, example: text })).nullable().optional().catch(undefined).transform((v) => v ?? []),
  exam_technique: z.array(z.string()).nullable().optional().catch(undefined).transform((v) => v ?? []),
  questions: z.array(z.object({
    number: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
    summary: text, did_well: text, errors: text, teaching: text,
  })).default([]),
  next_steps: z.array(z.string()).nullable().optional().transform((v) => v ?? []),
});
export type ExaminerReportOut = z.infer<typeof examinerReportSchema>;

/** At most this many priorities, misconceptions and exam technique points are kept. */
export const MAX_PRIORITIES = 3, MAX_MISCONCEPTIONS = 6, MAX_TECHNIQUE = 3;
/** A question the class averaged at least this on is secure: no need to teach it again. */
export const SECURE_PCT = 85;

export interface Priority { title: string; questions: string[]; misconception: string; action: string; minutes: number | null; check_question: string; check_answer: string; students: number; marks_lost: number }
export interface Misconception { belief: string; correct: string; questions: string[]; example: string; students: number }

/** The stored report: the model's words with the class's own figures. Reports written before priorities existed have none. */
export interface ExaminerReport {
  overview: string;
  priorities?: Priority[];
  misconceptions?: Misconception[];
  exam_technique?: string[];
  /** Questions the class averaged SECURE_PCT or more on. */
  secure?: string[];
  /** All marks the class lost, and how many of them the priorities' questions account for. */
  marks_lost?: number;
  priority_marks_lost?: number;
  questions: { number: string; max_marks: number; topic?: string | null; stats: QuestionStats; summary: string; did_well: string; errors: string; teaching: string }[];
  next_steps: string[];
  scripts: number;
  written_at: string;
}

const norm = questionKey;

/**
 * Joins the model's words to the computed figures. Question numbers the model gives are checked
 * against the paper and written as the paper writes them; a priority or misconception left with none
 * is dropped. Priorities are ranked by the marks the class lost on their questions, most first.
 */
export function assembleReport(input: ReportInputQuestion[], out: ExaminerReportOut, scripts: number, writtenAt: string, loss: Map<string, Map<string, number>> = new Map(), topics: Map<string, string | null> = new Map()): ExaminerReport {
  const byNum = new Map(out.questions.map((q) => [norm(q.number), q]));
  const onPaper = new Map(input.map((q) => [norm(q.number), q.number]));
  const known = (list: string[]) => [...new Set(list.map(norm))].filter((k) => onPaper.has(k)).map((k) => onPaper.get(k)!);
  const priorities = out.priorities
    .map((p) => { const questions = known(p.questions); const r = reach(questions, loss); return { title: p.title.trim(), questions, misconception: p.misconception.trim(), action: p.action.trim(), minutes: p.minutes, check_question: p.check_question.trim(), check_answer: p.check_answer.trim(), students: r.students, marks_lost: r.marks }; })
    .filter((p) => p.title && p.questions.length)
    .sort((a, b) => b.marks_lost - a.marks_lost || b.students - a.students)
    .slice(0, MAX_PRIORITIES);
  const misconceptions = out.misconceptions
    .map((m) => { const questions = known(m.questions); return { belief: m.belief.trim(), correct: m.correct.trim(), questions, example: m.example.trim(), students: reach(questions, loss).students }; })
    .filter((m) => m.belief && m.questions.length)
    .sort((a, b) => b.students - a.students)
    .slice(0, MAX_MISCONCEPTIONS);
  return {
    overview: (out.headline || out.overview).trim(),
    priorities, misconceptions,
    exam_technique: out.exam_technique.map((t) => t.trim()).filter(Boolean).slice(0, MAX_TECHNIQUE),
    secure: input.filter((q) => q.stats.answered > 0 && q.stats.mean_pct >= SECURE_PCT).map((q) => q.number),
    marks_lost: input.reduce((n, q) => n + q.marks_lost, 0),
    priority_marks_lost: reach(priorities.flatMap((p) => p.questions), loss).marks,
    questions: input.map((q) => {
      const x = byNum.get(norm(q.number));
      return { number: q.number, max_marks: q.max_marks, topic: topics.get(norm(q.number)) ?? null, stats: q.stats, summary: x?.summary.trim() ?? "", did_well: x?.did_well.trim() ?? "", errors: x?.errors.trim() ?? "", teaching: x?.teaching.trim() ?? "" };
    }),
    // The class report's "next steps" are the priorities' actions, in rank order; older reports have their own.
    next_steps: priorities.length ? priorities.map((p) => `${p.title}: ${p.action}`) : out.next_steps.map((s) => s.trim()).filter(Boolean).slice(0, 6),
    scripts,
    written_at: writtenAt,
  };
}

/** A stored report, or null if there is none yet or it cannot be read. */
export function readReport(value: unknown): ExaminerReport | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Partial<ExaminerReport>;
  return Array.isArray(r.questions) && typeof r.overview === "string" ? (r as ExaminerReport) : null;
}

/** "Mean 45% · full marks 20% · no marks 10% · 28 answers", for a question heading. */
export function statsLine(s: QuestionStats): string {
  return `Mean ${s.mean_pct}% · full marks ${s.full_pct}% · no marks ${s.zero_pct}% · ${s.answered} answer${s.answered === 1 ? "" : "s"}`;
}

/** A misconception as it reads under a "Students think" heading: the lead-in dropped, the first letter a capital. */
export function beliefText(belief: string): string {
  const rest = belief.replace(/^Students (think|believe) (that )?/i, "").trim();
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}
