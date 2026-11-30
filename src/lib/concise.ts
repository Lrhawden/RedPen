/**
 * The figures behind the "concise" downloads: a one-page question-level analysis for each student
 * and a short class report for the teacher. Pure; no I/O and no model. The PDFs are drawn in
 * concise.browser.ts.
 *
 * Why: the full marked papers ran to ten pages a student and the class report to seven, and what a
 * student or a teacher would act on was lost in them. A student gets where the marks went by topic
 * and by skill, every question beside the class average, and at most FIXES questions to put right.
 * A teacher gets the whole class on one grid and only the questions that need teaching again.
 *
 * Marks are the marks the student was given (a teacher's mark first), the same as the full marked
 * papers print, so a student's two sheets never disagree.
 */
import { effectiveMark } from "./analysis";
import { hasSlipParts, practiceFor, readBreakdown } from "./feedback-tailoring";
import { parseOptions } from "./mcq-options";

export interface CQuestion { id: string; number: string; max_marks: number; topic: string | null; type: string | null; question_text: string; breakdown?: unknown }
export interface CAnswer { question_id: string; marks: number | null; teacher_marks: number | null; feedback: string; keyword: string; feedback_selected?: boolean; retry?: string }
export interface CScript { name: string; answers: CAnswer[] }

/** How many questions a student is given to put right. */
export const FIXES = 3;
/** Below RED_BELOW per cent is red, below AMBER_BELOW amber, otherwise green. */
export const RED_BELOW = 40, AMBER_BELOW = 70;
/** A question the class averaged under this is one to go over. */
export const GO_OVER_BELOW = 40;
/** A class smaller than this is reported in counts ("1 of 5"), where a percentage would mislead. */
export const SMALL_CLASS = 10;

export type Rag = "red" | "amber" | "green";
export const rag = (pct: number): Rag => (pct < RED_BELOW ? "red" : pct < AMBER_BELOW ? "amber" : "green");
export const pct = (got: number, max: number) => (max > 0 ? Math.round((got / max) * 100) : 0);
/** One decimal place, as a class average is shown ("1.6"). */
export const oneDp = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

export const SKILLS = ["Recall", "Explain", "Apply", "Calculate", "Diagram or graph"] as const;
export type Skill = (typeof SKILLS)[number];

/**
 * The skill a question tests, from its type and its command words. A rule, so it is the same every
 * time, costs nothing and works for papers set up before this existed.
 */
export function skillOf(q: { type: string | null; question_text: string }): Skill {
  const text = q.question_text.split(/\n\s*Options:/i)[0]!.toLowerCase();
  if (q.type === "calculation" || /\b(calculate|work out|show your working)\b/.test(text)) return "Calculate";
  if (q.type === "graph_diagram" || /\b(draw|plot|sketch|label|use the graph|from the graph|complete the (diagram|graph|table))\b/.test(text)) return "Diagram or graph";
  if (/\b(explain|why|how can you tell|how does|how do|give a reason|justify)\b/.test(text)) return "Explain";
  if (/\b(suggest|describe|predict|compare|what conclusion|what would|evaluate|plan|design)\b/.test(text)) return "Apply";
  return "Recall";
}

export const topicOf = (q: { topic: string | null }) => q.topic?.trim() || "Other";

const answerOf = (s: CScript, questionId: string) => s.answers.find((a) => a.question_id === questionId);
const markOf = (s: CScript, questionId: string) => { const a = answerOf(s, questionId); return a ? effectiveMark(a) : null; };
export const totalOf = (s: CScript, questions: CQuestion[]) => questions.reduce((n, q) => n + (markOf(s, q.id) ?? 0), 0);

export interface QuestionFigure { question: CQuestion; topic: string; skill: Skill; answered: number; avg: number; full: number }

/** Each question's class average and how many scored full marks, over the scripts that hold an answer to it. */
export function classFigures(questions: CQuestion[], scripts: CScript[]): QuestionFigure[] {
  return questions.map((question) => {
    const marks = scripts.map((s) => markOf(s, question.id)).filter((m): m is number => m != null);
    return { question, topic: topicOf(question), skill: skillOf(question), answered: marks.length, avg: marks.length ? marks.reduce((a, b) => a + b, 0) / marks.length : 0, full: marks.filter((m) => m >= question.max_marks).length };
  });
}

export interface GroupRow { name: string; max: number; you: number; classAvg: number }
/** Marks by topic or by skill, in the order each first appears on the paper (skills in their fixed order). */
function grouped(figures: QuestionFigure[], key: "topic" | "skill", student: CScript | null): GroupRow[] {
  const rows = new Map<string, GroupRow>();
  for (const f of figures) {
    const row = rows.get(f[key]) ?? { name: f[key], max: 0, you: 0, classAvg: 0 };
    row.max += f.question.max_marks; row.classAvg += f.avg;
    if (student) row.you += markOf(student, f.question.id) ?? 0;
    rows.set(f[key], row);
  }
  const out = [...rows.values()];
  return key === "skill" ? out.sort((a, b) => SKILLS.indexOf(a.name as Skill) - SKILLS.indexOf(b.name as Skill)) : out;
}

export interface Fix {
  id: string; number: string; mark: number; max: number; todo: string; keywords: string;
  /** The paper's practice question ("Now try"), and its answer, which is printed only on the answer slips. */
  practice: string; practiceAnswer: string;
  /** The paper's model answer for the question itself, for the answer slip when the mark scheme is not to hand. */
  modelAnswer: string;
}
export interface StudentSummary {
  name: string;
  total: number; max: number; pct: number;
  classMean: number; classPct: number;
  topics: GroupRow[]; skills: GroupRow[];
  /** The topic to revise first: the lowest percentage among topics with marks lost, or null with full marks throughout. */
  reviseFirst: GroupRow | null;
  questions: { number: string; topic: string; max: number; mark: number | null; classAvg: number }[];
  fixes: Fix[];
}

/**
 * One student's sheet. The questions to fix are those that lost marks and have feedback written,
 * the ones chosen for this student's feedback first, then by marks lost, then in paper order.
 */
export function studentSummary(student: CScript, questions: CQuestion[], scripts: CScript[]): StudentSummary {
  const figures = classFigures(questions, scripts);
  const max = questions.reduce((n, q) => n + q.max_marks, 0);
  const total = totalOf(student, questions);
  const classMean = scripts.length ? scripts.reduce((n, s) => n + totalOf(s, questions), 0) / scripts.length : 0;
  const topics = grouped(figures, "topic", student);
  const fixes = questions
    .map((q, order) => ({ q, order, a: answerOf(student, q.id) }))
    .filter((x): x is typeof x & { a: CAnswer } => !!x.a && effectiveMark(x.a) < x.q.max_marks && !!x.a.feedback.trim())
    .sort((x, y) => Number(!!y.a.feedback_selected) - Number(!!x.a.feedback_selected) || (y.q.max_marks - effectiveMark(y.a)) - (x.q.max_marks - effectiveMark(x.a)) || x.order - y.order)
    .slice(0, FIXES)
    .sort((x, y) => x.order - y.order)
    .map(({ q, a }) => {
      const b = readBreakdown(q.breakdown);
      // A retry written for this student's own error takes the place of the paper's practice question, and the
      // paper's practice answer does not answer it.
      const own = !!a.retry?.trim();
      return { id: q.id, number: q.number, mark: effectiveMark(a), max: q.max_marks, todo: a.feedback.trim(), keywords: a.keyword.trim(), practice: practiceFor(a.retry, q.breakdown), practiceAnswer: own ? "" : b?.practice_answer.trim() ?? "", modelAnswer: b?.model_answer.trim() ?? "" };
    });
  return {
    name: student.name, total, max, pct: pct(total, max), classMean, classPct: pct(classMean, max),
    topics, skills: grouped(figures, "skill", student),
    reviseFirst: topics.filter((t) => t.you < t.max).sort((a, b) => a.you / a.max - b.you / b.max)[0] ?? null,
    questions: figures.map((f) => ({ number: f.question.number, topic: f.topic, max: f.question.max_marks, mark: markOf(student, f.question.id), classAvg: f.avg })),
    fixes,
  };
}

/** What the class report says about one question, from the examiner report if one has been written. */
/**
 * How much help a class is given on the "Try it again" side, chosen on the download for lower sets:
 * key words under the test question; then its sentence starter too; then starters on the short questions
 * as well and a bank of key words to tick off at the top of the side.
 */
export type Support = "none" | "keywords" | "starters" | "full";
export const SUPPORT_LEVELS: { value: Support; label: string }[] = [
  { value: "none", label: "No support" },
  { value: "keywords", label: "Key words" },
  { value: "starters", label: "Key words and sentence starters" },
  { value: "full", label: "Full support" },
];

/** The short questions on the "Try it again" side. */
export const SHORT_QUESTIONS = 3;
/** At most this many words in the key word bank. */
export const KEY_WORD_BANK = 12;

export interface TryItem {
  id: string; number: string;
  /** The explainer: short, or in more depth for the one that leads into the test question. */
  explainer: string; deep: boolean;
  practice: string; practiceAnswer: string; starter: string;
  /** A question the student did not lose marks on, added from those the class found hardest. */
  stretch: boolean;
}
export interface TryPlan {
  /** The short questions, the one linked to the test question last. */
  items: TryItem[];
  /** The test question printed again word for word: the student's fix with most marks lost. */
  test: { id: string; number: string; mark: number | null; max: number; starter: string; keyWords: string[] } | null;
  /** Every key word on the side, for the bank (full support). */
  keyWords: string[];
}

const splitWords = (s: string) => s.split(/[,;\n]/).map((w) => w.trim()).filter(Boolean);

/**
 * The "Try it again" side (owner's design): three short questions, each with a short explainer, and one
 * question from the test word for word. The test question is the fix with the most marks lost (on a tie,
 * the one worth more, then paper order); its practice question comes last, with the explainer in more
 * depth, leading straight into it. The other two are the student's other fixes, topped up with questions
 * the class found hardest (stretch); a student with full marks gets three stretch questions and the
 * hardest question on the paper. Only a question whose breakdown has a practice question can be a short one.
 */
export function tryAgainPlan(student: CScript, questions: CQuestion[], scripts: CScript[], fixes: Fix[]): TryPlan {
  const byId = new Map(questions.map((q, order) => [q.id, { q, order, b: readBreakdown(q.breakdown) }]));
  const practised = (id: string) => !!byId.get(id)?.b?.practice_question.trim();
  const hardest = classFigures(questions, scripts)
    .filter((f) => f.answered > 0 && f.question.max_marks > 0)
    .sort((a, b) => a.avg / a.question.max_marks - b.avg / b.question.max_marks || b.question.max_marks - a.question.max_marks || byId.get(a.question.id)!.order - byId.get(b.question.id)!.order)
    .map((f) => f.question.id);

  const lost = (f: Fix) => f.max - f.mark;
  const ranked = [...fixes].sort((a, b) => lost(b) - lost(a) || b.max - a.max || byId.get(a.id)!.order - byId.get(b.id)!.order);
  const testId = (ranked.find((f) => practised(f.id)) ?? ranked[0])?.id ?? hardest.find(practised) ?? hardest[0] ?? null;

  const item = (id: string, deep: boolean, stretch: boolean): TryItem => {
    const { q, b } = byId.get(id)!;
    return { id, number: q.number, deep, stretch, explainer: (deep ? b?.explainer_deep || b?.explainer : b?.explainer)?.trim() ?? "", practice: b?.practice_question.trim() ?? "", practiceAnswer: b?.practice_answer.trim() ?? "", starter: b?.practice_starter.trim() ?? "" };
  };
  const others = fixes.filter((f) => f.id !== testId && practised(f.id)).map((f) => f.id);
  const fixIds = new Set(fixes.map((f) => f.id));
  const want = SHORT_QUESTIONS - (testId && practised(testId) ? 1 : 0);
  for (const id of hardest) {
    if (others.length >= want) break;
    if (id !== testId && !others.includes(id) && practised(id)) others.push(id);
  }
  const items = [
    ...others.slice(0, want).map((id) => item(id, false, !fixIds.has(id))),
    ...(testId && practised(testId) ? [item(testId, true, !fixIds.has(testId))] : []),
  ];

  let test: TryPlan["test"] = null;
  if (testId) {
    const { q, b } = byId.get(testId)!;
    const own = answerOf(student, testId);
    const keyWords = b?.key_words.length ? b.key_words : splitWords(own?.keyword ?? "");
    test = { id: testId, number: q.number, mark: markOf(student, testId), max: q.max_marks, starter: b?.question_starter.trim() ?? "", keyWords };
  }
  const bank: string[] = [];
  for (const w of [...(test?.keyWords ?? []), ...items.flatMap((i) => byId.get(i.id)?.b?.key_words ?? [])]) {
    if (bank.length < KEY_WORD_BANK && !bank.some((x) => x.toLowerCase() === w.toLowerCase())) bank.push(w);
  }
  return { items, test, keyWords: bank };
}

/** Which of these questions still need the "Try it again" explainers or the slips' marking points written (breakdowns from before them, or none). */
export function missingExplainers(ids: Iterable<string>, questions: CQuestion[]): string[] {
  const want = new Set(ids);
  return questions.filter((q) => want.has(q.id) && !hasSlipParts(readBreakdown(q.breakdown))).map((q) => q.id);
}

export interface QuestionWords { errors: string; teaching: string }
export interface ClassSummary {
  scripts: number; max: number;
  mean: number; meanPct: number; median: number; highest: number; lowest: number;
  /** Students in order of total, highest first, with each question's mark (null when no answer was found). */
  grid: { name: string; marks: (number | null)[]; total: number; pct: number }[];
  figures: QuestionFigure[];
  topics: (GroupRow & { below: string[] })[];
  skills: (GroupRow & { below: string[] })[];
  /** Questions the class averaged under GO_OVER_BELOW per cent, hardest first. */
  goOver: { number: string; topic: string; full: number; answered: number; lost: string[]; everyone: boolean; errors: string; teaching: string }[];
  /** Questions every student scored full marks on. */
  secure: string[];
}

export function classSummary(questions: CQuestion[], scripts: CScript[], words: Map<string, QuestionWords> = new Map()): ClassSummary {
  const figures = classFigures(questions, scripts);
  const max = questions.reduce((n, q) => n + q.max_marks, 0);
  const grid = scripts.map((s) => { const total = totalOf(s, questions); return { name: s.name, marks: questions.map((q) => markOf(s, q.id)), total, pct: pct(total, max) }; })
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const totals = grid.map((g) => g.total).sort((a, b) => a - b);
  const mid = totals.length >> 1;
  const mean = totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : 0;
  const withBelow = (key: "topic" | "skill") => grouped(figures, key, null)
    .map((row) => ({ ...row, below: scripts.filter((s) => { const mine = grouped(figures, key, s).find((r) => r.name === row.name)!; return mine.you / mine.max < 0.5; }).map((s) => s.name) }))
    .sort((a, b) => a.classAvg / a.max - b.classAvg / b.max);
  return {
    scripts: scripts.length, max, mean, meanPct: pct(mean, max),
    median: !totals.length ? 0 : totals.length % 2 ? totals[mid]! : (totals[mid - 1]! + totals[mid]!) / 2,
    highest: totals[totals.length - 1] ?? 0, lowest: totals[0] ?? 0,
    grid, figures, topics: withBelow("topic"), skills: withBelow("skill"),
    goOver: figures
      .filter((f) => f.answered > 0 && f.question.max_marks > 0 && pct(f.avg, f.question.max_marks) < GO_OVER_BELOW)
      .sort((a, b) => a.avg / a.question.max_marks - b.avg / b.question.max_marks || b.question.max_marks - a.question.max_marks)
      .map((f) => {
        const lost = scripts.filter((s) => { const m = markOf(s, f.question.id); return m != null && m < f.question.max_marks; }).map((s) => s.name);
        const w = words.get(f.question.number);
        return { number: f.question.number, topic: f.topic, full: f.full, answered: f.answered, lost, everyone: lost.length === f.answered, errors: w?.errors ?? "", teaching: w?.teaching ?? "" };
      }),
    secure: figures.filter((f) => f.answered > 0 && f.full === f.answered).map((f) => f.question.number),
  };
}

/** "3 of 5" in a small class, "60%" in a larger one. */
export const share = (n: number, of: number) => (of < SMALL_CLASS ? `${n} of ${of}` : `${pct(n, of)}%`);

/** The question's wording without its tick-box options line, for a narrow column. */
export const shortQuestion = (q: CQuestion) => (parseOptions(q.question_text).length ? q.question_text.replace(/\n?[ \t]*Options:.*$/im, "") : q.question_text).trim();

/** Text cut at a word so it fits `width`, with an ellipsis; whole when it already fits. */
export function clipped(text: string, width: number, measure: (s: string) => number): string {
  if (measure(text) <= width) return text;
  const words = text.split(" ");
  while (words.length > 1) {
    words.pop();
    const cut = `${words.join(" ").replace(/[,;:]$/, "")}…`;
    if (measure(cut) <= width) return cut;
  }
  let one = words[0] ?? "";
  while (one.length > 1 && measure(`${one}…`) > width) one = one.slice(0, -1);
  return `${one}…`;
}
