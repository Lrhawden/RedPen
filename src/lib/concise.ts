/**
 * The figures behind the "concise" downloads: a one-page question-level analysis for each student
 * and a short class report for the teacher. Pure; no I/O and no model. The PDFs are drawn in
 * concise.browser.ts.
 *
 * Why: the full marked papers ran to ten pages a student and the class report to seven, and what a
 * student or a teacher would act on was lost in them. A student gets where the marks went by topic
 * and by skill, every question beside the class average, and at most FIXES questions explained in
 * full, with extension questions on them overleaf (extensionPlan).
 * A teacher gets the whole class on one grid and only the questions that need teaching again.
 *
 * Marks are the marks the student was given (a teacher's mark first), the same as the full marked
 * papers print, so a student's two sheets never disagree.
 */
import { effectiveMark } from "./analysis";
import { DEFAULT_EXTENSION_COUNT, extensionFor, hasSheetParts, readBreakdown, type ExtensionItem } from "./feedback-tailoring";

export interface CQuestion { id: string; number: string; max_marks: number; topic: string | null; type: string | null; question_text: string; breakdown?: unknown }
export interface CAnswer { question_id: string; marks: number | null; teacher_marks: number | null; feedback: string; keyword: string; feedback_selected?: boolean; retry?: string }
export interface CScript { name: string; answers: CAnswer[] }

/** How many questions a student has explained in full (the owner cut this from three so each could be explained properly). */
export const FIXES = 2;
/** Below RED_BELOW per cent is red, below AMBER_BELOW amber, otherwise green. */
export const RED_BELOW = 40, AMBER_BELOW = 70;
/** A question the class averaged under this is one to go over. */
export const GO_OVER_BELOW = 40;
/** A class smaller than this is reported in counts ("1 of 5"), where a percentage would mislead. */
export const SMALL_CLASS = 10;

export type Rag = "red" | "amber" | "green";
export const rag = (pct: number): Rag => (pct < RED_BELOW ? "red" : pct < AMBER_BELOW ? "amber" : "green");
/**
 * The colour of a mark on a student's own sheet (owner's decision: "less stick, more carrot"). What was
 * gained is green, light green for part of it, and what was missed is left white: a sheet that is mostly
 * red is demoralising for a class that found the paper hard. The teacher's class report keeps red and amber.
 */
export type Shade = "full" | "part" | "none";
/** One question's mark: all of it, some of it, none of it. */
export const markShade = (mark: number, max: number): Shade => (max > 0 && mark >= max ? "full" : mark > 0 ? "part" : "none");
/**
 * How a topic stands, in a word, on a student's sheet in place of a bare percentage (owner's decision:
 * "17%" beside a topic is a verdict; "Building" says where the student is on the way).
 */
export type Status = "Secure" | "Developing" | "Building";
export const statusOf = (percent: number): Status => (percent < RED_BELOW ? "Building" : percent < AMBER_BELOW ? "Developing" : "Secure");
/** Topics with the one to work on first at the top, then by percentage, lowest first; the paper's order breaks ties. */
export const weakestFirst = (topics: GroupRow[]): GroupRow[] => topics.map((t, i) => ({ t, i })).sort((a, b) => a.t.you / a.t.max - b.t.you / b.t.max || a.i - b.i).map((x) => x.t);
/** A topic's or skill's percentage, on the same boundaries as red, amber and green. */
export const pctShade = (pct: number): Shade => (pct < RED_BELOW ? "none" : pct < AMBER_BELOW ? "part" : "full");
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

/** One question explained on the student's sheet: what this student missed, then the paper's breakdown of it. */
export interface Fix {
  id: string; number: string; topic: string; mark: number; max: number;
  /** Written for this student: what their answer missed. */
  todo: string;
  /** From the paper's breakdown: the idea, how to answer it, the facts it rests on, where marks are lost, a full-mark answer. */
  explainer: string; steps: string[]; keyFacts: string[]; mistake: string; modelAnswer: string;
  /** This student's key words, printed when the breakdown has no key facts. */
  keywords: string;
}
export interface StudentSummary {
  name: string;
  total: number; max: number; pct: number;
  classMean: number; classPct: number;
  topics: GroupRow[]; skills: GroupRow[];
  /** The topic to revise first: the lowest percentage among topics with marks lost, or null with full marks throughout. */
  reviseFirst: GroupRow | null;
  /** The topic with the highest percentage, to say what is going well; null with no marks, or when it is the one to revise first. */
  strongest: GroupRow | null;
  questions: { number: string; topic: string; max: number; mark: number | null; classAvg: number }[];
  fixes: Fix[];
}

/**
 * One student's sheet. The questions explained are those that lost marks and have feedback written,
 * the ones chosen for this student's feedback first, then by marks lost, then in paper order.
 */
export function studentSummary(student: CScript, questions: CQuestion[], scripts: CScript[]): StudentSummary {
  const figures = classFigures(questions, scripts);
  const max = questions.reduce((n, q) => n + q.max_marks, 0);
  const total = totalOf(student, questions);
  const classMean = scripts.length ? scripts.reduce((n, s) => n + totalOf(s, questions), 0) / scripts.length : 0;
  const topics = grouped(figures, "topic", student);
  const reviseFirst = topics.filter((t) => t.you < t.max).sort((a, b) => a.you / a.max - b.you / b.max)[0] ?? null;
  const fixes = questions
    .map((q, order) => ({ q, order, a: answerOf(student, q.id) }))
    .filter((x): x is typeof x & { a: CAnswer } => !!x.a && effectiveMark(x.a) < x.q.max_marks && !!x.a.feedback.trim())
    .sort((x, y) => Number(!!y.a.feedback_selected) - Number(!!x.a.feedback_selected) || (y.q.max_marks - effectiveMark(y.a)) - (x.q.max_marks - effectiveMark(x.a)) || x.order - y.order)
    .slice(0, FIXES)
    .sort((x, y) => x.order - y.order)
    .map(({ q, a }) => {
      const b = readBreakdown(q.breakdown);
      const lines = (xs: string[] | undefined) => (xs ?? []).map((x) => x.trim()).filter(Boolean);
      return { id: q.id, number: q.number, topic: topicOf(q), mark: effectiveMark(a), max: q.max_marks, todo: a.feedback.trim(), keywords: a.keyword.trim(), explainer: b?.explainer.trim() ?? "", steps: lines(b?.steps), keyFacts: lines(b?.key_facts), mistake: b?.mistake.trim() ?? "", modelAnswer: b?.model_answer.trim() ?? "" };
    });
  return {
    name: student.name, total, max, pct: pct(total, max), classMean, classPct: pct(classMean, max),
    topics, skills: grouped(figures, "skill", student),
    reviseFirst,
    strongest: topics.filter((t) => t.you > 0 && t !== reviseFirst).sort((a, b) => b.you / b.max - a.you / a.max || b.max - a.max)[0] ?? null,
    questions: figures.map((f) => ({ number: f.question.number, topic: f.topic, max: f.question.max_marks, mark: markOf(student, f.question.id), classAvg: f.avg })),
    fixes,
  };
}

/** One question's extension questions on the second side. */
export interface ExtensionBlock {
  id: string; number: string; topic: string;
  /** A question this student did not have explained on the front, added from those the class found hardest. */
  stretch: boolean;
  items: ExtensionItem[];
}

/**
 * The "Extension questions" side (owner's design): the student has just read two questions explained on
 * the front, model answers included, so the second side asks new questions on the same two ideas, a ladder
 * of up to four on each (extensionFor), to close the gap. A student with fewer than FIXES questions
 * explained is topped up with the questions the class found hardest (stretch), those the student scored
 * full marks on first, since nothing on their sheet explains them; a student with full marks gets FIXES
 * stretch questions. Only a question whose breakdown has extension questions can have a block.
 */
export function extensionPlan(student: CScript, questions: CQuestion[], scripts: CScript[], fixes: Fix[], count: number = DEFAULT_EXTENSION_COUNT): ExtensionBlock[] {
  const byId = new Map(questions.map((q, order) => [q.id, { q, order, items: extensionFor(readBreakdown(q.breakdown), count) }]));
  const has = (id: string) => !!byId.get(id)?.items.length;
  const block = (id: string, stretch: boolean): ExtensionBlock => { const { q, items } = byId.get(id)!; return { id, number: q.number, topic: topicOf(q), stretch, items }; };
  const own = fixes.filter((f) => has(f.id)).map((f) => f.id);
  const secure = (id: string) => { const q = byId.get(id)!.q; return (markOf(student, id) ?? 0) >= q.max_marks; };
  const hardest = classFigures(questions, scripts)
    .filter((f) => f.answered > 0 && f.question.max_marks > 0 && has(f.question.id) && !own.includes(f.question.id))
    .sort((a, b) => a.avg / a.question.max_marks - b.avg / b.question.max_marks || b.question.max_marks - a.question.max_marks || byId.get(a.question.id)!.order - byId.get(b.question.id)!.order)
    .map((f) => f.question.id);
  const extra = [...hardest.filter(secure), ...hardest.filter((id) => !secure(id))].slice(0, Math.max(0, FIXES - own.length));
  return [...own.map((id) => block(id, false)), ...extra.map((id) => block(id, true))];
}

/** Which of these questions still need the explainer or the extension questions written (breakdowns from before them, or none). */
export function missingSheetParts(ids: Iterable<string>, questions: CQuestion[]): string[] {
  const want = new Set(ids);
  return questions.filter((q) => want.has(q.id) && !hasSheetParts(readBreakdown(q.breakdown))).map((q) => q.id);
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
