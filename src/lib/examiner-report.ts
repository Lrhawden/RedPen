/**
 * Class examiner report: how one class did on each question of a paper, written briefly in the
 * style of an exam board's examiner report, to help the teacher plan what to teach next. Pure; no I/O.
 *
 * The numbers (average, full marks, no marks, spread) are worked out here, never by the model.
 * The model sees those numbers, the question and mark scheme, the markers' short reasons and a few
 * anonymous sample answers across the range of marks, and writes the words. Names are never used.
 */
import { z } from "zod";
import { examMark } from "./analysis";
import { examinerNotesFor, type NotesPaper } from "./examiner-notes";
import { questionKey } from "./question-number";

export interface ReportQuestion { id: string; number: string; max_marks: number; type?: string | null; question_text: string; mark_scheme: string; topic?: string | null }
export interface ReportAnswer {
  question_id: string;
  marks: number | null;
  exam_marks: number | null;
  teacher_marks: number | null;
  teacher_marks_status?: string | null;
  reading_status: string;
  transcription: string;
  reason: string | null;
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
  /** What exam board examiners report students nationally getting wrong on this topic (examiner-notes.ts; AQA physics papers only). */
  national_notes?: string[];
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
      ...((n) => (n.length ? { national_notes: n } : {}))(examinerNotesFor(q, paper)),
    };
  });
}

export const examinerReportSchema = z.object({
  overview: z.string().nullable().optional().transform((v) => v ?? ""),
  questions: z.array(z.object({
    number: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
    summary: z.string().nullable().optional().transform((v) => v ?? ""),
    did_well: z.string().nullable().optional().transform((v) => v ?? ""),
    errors: z.string().nullable().optional().transform((v) => v ?? ""),
    teaching: z.string().nullable().optional().transform((v) => v ?? ""),
  })).default([]),
  next_steps: z.array(z.string()).nullable().optional().transform((v) => v ?? []),
});
export type ExaminerReportOut = z.infer<typeof examinerReportSchema>;

/** The stored report: the model's words with the class's own figures beside each question. */
export interface ExaminerReport {
  overview: string;
  questions: { number: string; max_marks: number; stats: QuestionStats; summary: string; did_well: string; errors: string; teaching: string }[];
  next_steps: string[];
  scripts: number;
  written_at: string;
}

const norm = questionKey;

/** Joins the model's words to the computed figures, in paper order; a question the model skipped keeps its figures. */
export function assembleReport(input: ReportInputQuestion[], out: ExaminerReportOut, scripts: number, writtenAt: string): ExaminerReport {
  const byNum = new Map(out.questions.map((q) => [norm(q.number), q]));
  return {
    overview: out.overview.trim(),
    questions: input.map((q) => {
      const x = byNum.get(norm(q.number));
      return { number: q.number, max_marks: q.max_marks, stats: q.stats, summary: x?.summary.trim() ?? "", did_well: x?.did_well.trim() ?? "", errors: x?.errors.trim() ?? "", teaching: x?.teaching.trim() ?? "" };
    }),
    next_steps: out.next_steps.map((s) => s.trim()).filter(Boolean).slice(0, 6),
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
