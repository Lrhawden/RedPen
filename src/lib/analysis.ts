/** Pure: class analysis and CSV exports. Analysis uses exam-standard marks. */
import { gradeFor, type GradeScale } from "./grades";
export interface AStudent { id: string; first_name: string; last_name: string; candidate_number: string | null }
export interface AQuestion { id: string; number: string; max_marks: number; topic: string | null; type: string | null }
export interface AAnswer { student_id: string | null; question_id: string; marks: number | null; exam_marks: number | null; teacher_marks: number | null; needs_review: boolean }

export const effectiveMark = (a: Pick<AAnswer, "marks" | "teacher_marks">) => a.teacher_marks ?? a.marks ?? 0;
/** A mark read off a teacher-marked script counts at every standard (see resolveMarks.effectiveMarks). */
export function examMark(a: Pick<AAnswer, "marks" | "exam_marks" | "teacher_marks"> & { teacher_marks_status?: string | null }, rigour: string) {
  const eff = effectiveMark(a);
  return a.teacher_marks != null && (rigour === "exam" || a.teacher_marks_status != null) ? a.teacher_marks : Math.min(a.exam_marks ?? 0, eff);
}
const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);

export function buildAnalysis(students: AStudent[], questions: AQuestion[], answers: AAnswer[], rigour: string, threshold: number) {
  const key = (s: string | null, q: string) => `${s}|${q}`;
  const byKey = new Map(answers.map((a) => [key(a.student_id, a.question_id), a]));
  const marked = students.filter((s) => answers.some((a) => a.student_id === s.id));
  const max = questions.reduce((n, q) => n + q.max_marks, 0);
  const rows = marked.map((s) => {
    const cells = questions.map((q) => { const a = byKey.get(key(s.id, q.id)); return a ? examMark(a, rigour) : null; });
    const total = cells.reduce<number>((n, c) => n + (c ?? 0), 0);
    return { student: s, cells, cellPct: cells.map((c, i) => (c == null ? null : pct(c, questions[i]!.max_marks))), total, pct: pct(total, max) };
  });
  const perQuestion = questions.map((q, i) => {
    const vals = rows.map((r) => r.cells[i]).filter((v): v is number => v != null);
    const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
    return { question: q, avg: Math.round(avg * 100) / 100, pct: pct(avg, q.max_marks), count: vals.length };
  });
  const topics = new Map<string, { got: number; max: number }>();
  for (const [i, q] of questions.entries()) {
    const t = q.topic?.trim() || "Other";
    const cur = topics.get(t) ?? { got: 0, max: 0 };
    for (const r of rows) { const c = r.cells[i]; if (c != null) { cur.got += c; cur.max += q.max_marks; } }
    topics.set(t, cur);
  }
  const perTopic = [...topics].map(([topic, v]) => ({ topic, pct: pct(v.got, v.max) })).sort((a, b) => a.pct - b.pct);
  const weakest = perQuestion.filter((p) => p.count > 0 && p.question.max_marks > 0).sort((a, b) => a.pct - b.pct).slice(0, 5);
  const below = rows.filter((r) => r.pct < threshold).sort((a, b) => a.pct - b.pct);
  return { rows, perQuestion, perTopic, weakest, below, max };
}

/** CSV cell: quotes and guards against spreadsheet formula injection. */
export function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

/**
 * Marks export: student, candidate number, each question's mark, total, %, grade (when the paper has grade
 * boundaries, from the total as given, as on the student's sheet), exam total, exam %, answers flagged.
 */
export function marksCsv(students: AStudent[], questions: AQuestion[], answers: AAnswer[], rigour: string, grades: GradeScale | null = null) {
  const max = questions.reduce((n, q) => n + q.max_marks, 0);
  const head = ["Student", "Candidate number", ...questions.map((q) => `Q${q.number}`), "Total", "%", ...(grades ? ["Grade"] : []), "Exam-standard total", "Exam %", "Answers flagged"];
  const body = students.filter((s) => answers.some((a) => a.student_id === s.id)).map((s) => {
    const mine = answers.filter((a) => a.student_id === s.id);
    const cells = questions.map((q) => { const a = mine.find((x) => x.question_id === q.id); return a ? effectiveMark(a) : ""; });
    const total = mine.reduce((n, a) => n + effectiveMark(a), 0);
    const exam = mine.reduce((n, a) => n + examMark(a, rigour), 0);
    const flagged = mine.filter((a) => a.needs_review && a.teacher_marks == null).length;
    return [`${s.first_name} ${s.last_name}`, s.candidate_number ?? "", ...cells, total, pct(total, max), ...(grades ? [gradeFor(grades, total, max) ?? ""] : []), exam, pct(exam, max), flagged];
  });
  return toCsv([head, ...body]);
}

export function analysisCsv(a: ReturnType<typeof buildAnalysis>) {
  const rows: unknown[][] = [["Question", "Topic", "Max", "Average (exam standard)", "%"]];
  for (const p of a.perQuestion) rows.push([p.question.number, p.question.topic ?? "", p.question.max_marks, p.avg, p.pct]);
  rows.push([], ["Topic", "%"], ...a.perTopic.map((t) => [t.topic, t.pct]));
  rows.push([], ["Student", ...a.perQuestion.map((p) => `Q${p.question.number} %`), "Total %"]);
  for (const r of a.rows) rows.push([`${r.student.first_name} ${r.student.last_name}`, ...r.cellPct.map((c) => c ?? ""), r.pct]);
  return toCsv(rows);
}
