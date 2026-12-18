/**
 * Browser-only: the "concise" downloads as PDFs. Import dynamically.
 *
 * Each student's sheet is one side of A4: marks by topic and skill, every question's mark, and two
 * questions explained in full (the explanations go overleaf only when nothing else makes them fit), with,
 * when asked for, an "Extension questions" side behind it: new questions on the two ideas just explained
 * (extensionPlan, concise.ts). Their answers go on slips, one per student, in a file of their own for
 * marking in class. The class report is a landscape grid followed by one page on what to teach next. Both
 * are laid out as tables cut from a spreadsheet, at the owner's request: the Calibri-like paper font, thin
 * grey gridlines, a grey bold header row, numbers to the right, and the fills of conditional formatting:
 * green only on a student's sheet (SHADE), red, amber and green on the teacher's report (RAG). The figures
 * come from concise.ts.
 */
import type { jsPDF as JsPDF } from "jspdf";
import { supabase } from "@/integrations/supabase/client";
import { addPaperFonts } from "./pdf-fonts.browser";
import { finish, pen } from "./marked-papers.browser";
import { gradeCounts, gradeFor, gradeText, type GradeScale } from "./grades";
import { clipped, classSummary, extensionPlan, markShade, oneDp, pct, pctShade, rag, share, studentSummary, type CQuestion, type ExtensionBlock, type Fix, type CScript, type ClassSummary, type GroupRow, type QuestionWords, type Rag, type Shade, type StudentSummary } from "./concise";

type RGB = [number, number, number];
export const INK: RGB = [0, 0, 0], GRID: RGB = [128, 128, 128], HEAD: RGB = [217, 217, 217];
/** The fills and text colours a spreadsheet's own conditional formatting uses. */
export const RAG: Record<Rag, { fill: RGB; color: RGB }> = {
  red: { fill: [255, 199, 206], color: [156, 0, 6] },
  amber: { fill: [255, 235, 156], color: [156, 87, 0] },
  green: { fill: [198, 239, 206], color: [0, 97, 0] },
};

type Align = "left" | "right" | "center";
export interface Cell { t: string | number; bold?: boolean; fill?: RGB; color?: RGB; align?: Align; span?: number; wrap?: boolean; minH?: number }
export type CellIn = Cell | string | number;
export interface Col { w: number; align?: Align }
export interface TableStyle { pt?: number; rowH?: number; pad?: number }

export const H = (t: string | number, extra: Partial<Cell> = {}): Cell => ({ t, bold: true, fill: HEAD, ...extra });
export const R = (t: string | number, extra: Partial<Cell> = {}): Cell => ({ t, align: "right", ...extra });
export const ragCell = (t: string | number, percent: number, extra: Partial<Cell> = {}): Cell => ({ t, ...RAG[rag(percent)], ...extra });
/** A student's own sheet: green for marks gained, light green for some of them, and no fill for none (markShade, concise.ts). */
export const SHADE: Record<Shade, { fill?: RGB; color?: RGB }> = {
  full: { fill: [160, 218, 171], color: [0, 80, 0] },
  part: { fill: [218, 240, 222] },
  none: {},
};
const shadeCell = (t: string | number, shade: Shade): Cell => ({ t, ...SHADE[shade] });

/** A ruled table, like a range pasted from a spreadsheet. Returns where it ends; with `draw` false it only measures. */
export function table(doc: JsPDF, x: number, y: number, cols: Col[], rows: CellIn[][], { pt = 9, rowH = 4.8, pad = 1.2 }: TableStyle = {}, draw = true): number {
  const t = pen(doc);
  t.size(pt); doc.setLineWidth(0.12); doc.setDrawColor(...GRID);
  const lineH = pt * 0.3528 * 1.18;
  for (const row of rows) {
    let ci = 0;
    const cells = row.map((raw) => {
      const c: Cell = typeof raw === "object" ? raw : { t: raw };
      const span = c.span ?? 1;
      const w = cols.slice(ci, ci + span).reduce((n, k) => n + k.w, 0);
      const style = c.bold ? "bold" as const : "normal" as const;
      const text = String(c.t ?? "");
      const lines = c.wrap ? text.split("\n").flatMap((p) => t.wrap(p, w - 2 * pad, style)) : [text];
      const align = c.align ?? cols[ci]?.align ?? "left";
      ci += span;
      return { c, w, style, lines: lines.length ? lines : [""], align };
    });
    const h = Math.max(rowH, ...cells.map((k) => k.c.minH ?? 0), ...cells.map((k) => k.lines.length * lineH + (rowH - lineH)));
    if (draw) {
      let cx = x;
      for (const k of cells) {
        if (k.c.fill) { doc.setFillColor(...k.c.fill); doc.rect(cx, y, k.w, h, "FD"); } else doc.rect(cx, y, k.w, h, "S");
        doc.setTextColor(...(k.c.color ?? INK));
        k.lines.forEach((l, i) => {
          const ty = y + (rowH - lineH) / 2 + lineH * 0.78 + i * lineH;
          if (k.align === "center") t.text(l, cx + k.w / 2 - t.width(l, k.style) / 2, ty, k.style);
          else t.text(l, k.align === "right" ? cx + k.w - pad : cx + pad, ty, k.style, k.align);
        });
        cx += k.w;
      }
      doc.setTextColor(...INK);
    }
    y += h;
  }
  return y;
}

export const M = 15, W = 180, PAGE_BOTTOM = 297 - 12;
/** More topics than this go in two columns on a student's sheet. */
const MANY_TOPICS = 9;

/** Text cut at a word to fit a narrow cell, with an ellipsis, as a spreadsheet cell shows a long entry. */
function clip(text: string, width: number, pt = 8.5): string {
  return clipped(text, width, (x) => measure(x, pt));
}
let measure: (text: string, pt: number) => number = (x) => x.length;


export function heading(doc: JsPDF, x: number, y: number, w: number, title: string, right: string, sub: string, subRight: string) {
  const t = pen(doc);
  doc.setTextColor(...INK);
  t.size(16); t.text(title, x, y + 5, "bold"); if (right) t.text(right, x + w, y + 5, "bold", "right");
  t.size(11); t.text(sub, x, y + 11); if (subRight) t.text(subRight, x + w, y + 11, "normal", "right");
  return y + 17;
}

export interface ConciseOptions {
  showClassAverage: boolean;
  /** An "Extension questions" side behind each sheet, and a file of answer slips for marking it in class. */
  extension?: boolean;
  /** How many extension questions each explained question gets (EXTENSION_COUNTS). */
  extensionCount?: number;
}
/** grades: the paper's grade boundaries (grades.ts), when it has any; every total is then shown with its grade. */
interface Ctx { title: string; className: string; questions: CQuestion[]; author?: string; grades?: GradeScale | null }

/** The explained questions' table: a label beside each part, and the question's topic and the student's mark in its header row. */
const FIX_COLS: Col[] = [{ w: 34 }, { w: 114 }, { w: 32, align: "right" }];
/** Tried in turn until the sheet fits one side: the type the explained questions are set in. */
const FIX_STYLES: TableStyle[] = [{ pt: 9.5, rowH: 5 }, { pt: 9, rowH: 4.7 }, { pt: 8.5, rowH: 4.4 }];

/** The type an explanation is set in when it has moved overleaf, and the space between two explanations. */
const CARRY_STYLE: TableStyle = { pt: 9, rowH: 4.7 }, FIX_GAP = 2.5;
const explainedTitle = (n: number, more = false) => `${n === 1 ? "One" : "Two"} ${more ? "more " : ""}question${n === 1 ? "" : "s"} explained`;

/** One question explained: what this student missed, then the paper's breakdown of it, a labelled row for each part it has. */
function fixRows(f: Fix): CellIn[][] {
  const row = (label: string, text: string): CellIn[][] => (text.trim() ? [[{ t: label, bold: true }, { t: text, wrap: true, span: 2 }]] : []);
  return [
    [H(`Question ${f.number}`), H(clip(f.topic, 111, 9)), H(`Your mark ${f.mark}/${f.max}`, { align: "right" })],
    ...row("What you missed", f.todo),
    ...row("The idea", f.explainer),
    ...row("How to answer it", f.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")),
    ...(f.keyFacts.length ? row("Key facts", f.keyFacts.map((k) => `• ${k}`).join("\n")) : row("Key words", f.keywords)),
    ...row("Where marks are lost", f.mistake),
    ...row("Model answer", f.modelAnswer),
  ];
}

/**
 * Draws one student's sheet and returns the explained questions that would not fit on it, for the top of
 * the next side (backPage). It is meant to be one side: with two questions explained in full, a long
 * paper's list of questions goes to three columns (without the topic, which the table above it gives),
 * then the explanations are set smaller. Only a long paper with a long question (a 49-part mock and its
 * six-marker) still does not fit, and then whole explanations move overleaf, in order. No part of an
 * explanation is ever dropped or split to make it fit.
 */
function studentSheet(doc: JsPDF, ctx: Ctx, s: StudentSummary, opt: ConciseOptions): Fix[] {
  const t = pen(doc);
  measure = (x, pt) => { t.size(pt); return t.width(x); };
  const cls = opt.showClassAverage;
  const grade = gradeFor(ctx.grades ?? null, s.total, s.max);
  let y = heading(doc, M, M, W, s.name, `${grade != null ? `${gradeText(grade)}     ` : ""}${s.total} / ${s.max}`, [ctx.className, ctx.title].filter(Boolean).join(", "), `${s.pct}%${cls ? `   Class average ${s.classPct}%` : ""}`);

  // Marks by topic and by skill, side by side. A paper set up with many small topics (one Year 8 paper had
  // 21) gets its topics in two columns across the page and the skills beneath, so the sheet still fits one side.
  const summary = (title: string, rows: GroupRow[], x: number, nameW: number, top = y) => table(doc, x, top,
    [{ w: nameW + 10 }, { w: 12, align: "right" }, { w: 13, align: "right" }, ...(cls ? [{ w: 14, align: "right" as const }] : [])],
    [[H(title), H("Score", { align: "right" }), H("You %", { align: "right" }), ...(cls ? [H("Class %", { align: "right" })] : [])],
      ...rows.map((r) => [{ t: r.name, wrap: true }, score(r.you, r.max), shadeCell(`${pct(r.you, r.max)}%`, pctShade(pct(r.you, r.max))), ...(cls ? [`${pct(r.classAvg, r.max)}%`] : [])])]);
  const revise = (x: number, top: number) => {
    if (!s.reviseFirst) return;
    t.size(10); const label = "Revise first: ";
    t.text(label, x, top + 3.5, "bold"); t.text(`${s.reviseFirst.name} (${s.reviseFirst.you} of ${s.reviseFirst.max} marks)`, x + t.width(label, "bold"), top + 3.5);
  };
  if (s.topics.length <= MANY_TOPICS) {
    y = Math.max(summary("Topic", s.topics, M, cls ? 43 : 57), summary("Skill", s.skills, M + 96, cls ? 35 : 49)) + 2;
    revise(M, y);
    y += 8;
  } else {
    const half = Math.ceil(s.topics.length / 2);
    y = Math.max(summary("Topic", s.topics.slice(0, half), M, cls ? 39 : 53), summary("Topic", s.topics.slice(half), M + 92, cls ? 39 : 53)) + 3;
    revise(M, y);
    y = summary("Skill", s.skills, M + 92, cls ? 39 : 53) + 5;
  }

  // Every question, in blocks side by side: two with the topic, or three without it.
  // Each question's mark is a score ("1/3"): green for all of it, light green for some, white for none (SHADE).
  const questionList = (blocks: number, draw: boolean): number => {
    const per = Math.ceil(s.questions.length / blocks);
    const gap = 4, blockW = (W - gap * (blocks - 1)) / blocks;
    const fixed = 14 + 13 + 9 + (cls ? 12 : 0);
    const cols: Col[] = [{ w: 14 }, ...(blocks === 2 ? [{ w: blockW - fixed }] : []), { w: blocks === 2 ? 13 : blockW - 14 - 9 - (cls ? 12 : 0), align: "right" }, { w: 9, align: "right" }, ...(cls ? [{ w: 12, align: "right" as const }] : [])];
    let end = y;
    for (let b = 0; b < blocks; b++) {
      const rows: CellIn[][] = [[H("Q"), ...(blocks === 2 ? [H("Topic")] : []), H("Score", { align: "right" }), H("Lost", { align: "right" }), ...(cls ? [H("Class", { align: "right" })] : [])],
        ...s.questions.slice(b * per, (b + 1) * per).map((q) => {
          const mark = q.mark;
          const you: Cell = mark == null ? { t: `–/${q.max}` } : shadeCell(score(mark, q.max), markShade(mark, q.max));
          return [q.number, ...(blocks === 2 ? [clip(q.topic, blockW - fixed - 2.4)] : []), you, mark == null || mark >= q.max ? "" : q.max - mark, ...(cls ? [`${oneDp(q.classAvg)}/${q.max}`] : [])];
        })];
      end = Math.max(end, table(doc, M + b * (blockW + gap), y, cols, rows, { pt: 8.5, rowH: 4.5 }, draw));
    }
    return end;
  };

  /** Where these explained questions end when they start at `top`; drawn or only measured. */
  const explained = (list: Fix[], top: number, style: TableStyle, draw: boolean): number => {
    if (!list.length) return top;
    if (draw) { t.size(11); doc.setTextColor(...INK); t.text(explainedTitle(list.length), M, top, "bold"); }
    return list.reduce((at, f) => table(doc, M, at, FIX_COLS, fixRows(f), style, draw) + FIX_GAP, top + 2) - FIX_GAP;
  };

  const wide = s.questions.length > 46 ? 3 : 2;
  const layouts = [...new Set([wide, 3])].flatMap((blocks) => FIX_STYLES.map((style) => ({ blocks, style })));
  const fit = layouts.find((l) => explained(s.fixes, questionList(l.blocks, false) + 6, l.style, false) <= PAGE_BOTTOM);
  y = questionList(fit?.blocks ?? 3, true) + 6;
  // Nothing fits them all: as many whole explanations as there is room for stay here, the rest go overleaf.
  const style = fit?.style ?? CARRY_STYLE;
  let here = s.fixes;
  while (here.length && explained(here, y, style, false) > PAGE_BOTTOM) here = here.slice(0, -1);
  explained(here, y, style, true);
  return s.fixes.slice(here.length);
}

export async function newDoc(orientation: "portrait" | "landscape"): Promise<JsPDF> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation, compress: true });
  await addPaperFonts(doc);
  doc.setTextColor(...INK);
  return doc;
}

/**
 * The paper's breakdowns as stored now, read through the teacher's own session: the page's copy of the
 * questions may be from before the explainers and extension questions were written.
 */
export async function loadBreakdowns(questions: CQuestion[]): Promise<{ paperId: string | null; questions: CQuestion[] }> {
  const { data: rows } = await supabase.from("questions").select("id, paper_id, breakdown").in("id", questions.map((q) => q.id));
  const stored = new Map((rows ?? []).map((r) => [r.id, r.breakdown]));
  return { paperId: rows?.[0]?.paper_id ?? null, questions: questions.map((q) => ({ ...q, breakdown: stored.get(q.id) ?? q.breakdown })) };
}

const EXT_STYLE = { pt: 10, rowH: 5.2 };
const EXT_COLS: Col[] = [{ w: 10 }, { w: 170 }];
/** Answer boxes on the "Extension questions" side, tallest first: the tallest that keeps the side to one page is used. */
const EXT_BOXES = [24, 20, 17, 14, 12, 10, 8];

/**
 * The second side. First any explained question the front had no room for (studentSheet), then the
 * "Extension questions": under each explained question, new questions on the same idea (extensionPlan),
 * numbered straight through so the answer slip can be matched to them, each with a box to answer in.
 * Nothing here is from a student's script.
 */
function backPage(doc: JsPDF, ctx: Ctx, name: string, carried: Fix[], blocks: ExtensionBlock[]) {
  const t = pen(doc);
  doc.addPage("a4", "portrait");
  let y = heading(doc, M, M, W, name, blocks.length && !carried.length ? "Extension questions" : "", [ctx.className, ctx.title].filter(Boolean).join(", "), "");
  if (carried.length) {
    y += 2;
    t.size(11); t.text(explainedTitle(carried.length, true), M, y, "bold");
    y = carried.reduce((at, f) => table(doc, M, at, FIX_COLS, fixRows(f), CARRY_STYLE) + FIX_GAP, y + 2) + 6;
    if (blocks.length) { t.size(11); t.text("Extension questions", M, y, "bold"); y += 5; }
  }
  if (!blocks.length) return;
  const own = blocks.some((b) => !b.stretch);
  const intro = `${own ? "The questions below are explained on this sheet, each with a model answer. Read the explanations again, then answer these new questions on the same ideas." : "These questions stretch the ideas your class found hardest on this paper."} Then swap with a partner and mark each other's with the answer slip.`;
  t.size(10);
  for (const l of t.wrap(intro, W)) { t.text(l, M, y); y += 4.4; }
  y += 2;

  const tables = (box: number) => {
    let n = 0;
    return blocks.map((b): CellIn[][] => [
      [H(`Question ${b.number}${b.stretch ? " (stretch)" : ""}`, { span: 2 })],
      ...b.items.flatMap((it): CellIn[][] => [[{ t: `${++n}`, bold: true }, { t: it.question, wrap: true }], [{ t: "", span: 2, minH: box }]]),
    ]);
  };
  const height = (rows: CellIn[][]) => table(doc, M, 0, EXT_COLS, rows, EXT_STYLE, false);
  // The tallest answer boxes that keep the side to one page; with the smallest, a block that does not fit starts a new page.
  const box = EXT_BOXES.find((b) => y + tables(b).reduce((h, rows) => h + height(rows) + 4, 0) - 4 <= PAGE_BOTTOM) ?? EXT_BOXES[EXT_BOXES.length - 1]!;
  for (const rows of tables(box)) {
    if (y + height(rows) > PAGE_BOTTOM) { doc.addPage("a4", "portrait"); y = M + 4; }
    y = table(doc, M, y, EXT_COLS, rows, EXT_STYLE) + 4;
  }
}

/** One answer slip: the student's name and the answer to each of their extension questions, numbered as on their sheet. */
function slipRows(ctx: Ctx, name: string, blocks: ExtensionBlock[]): CellIn[][] {
  const paper = [ctx.className, ctx.title].filter(Boolean).join(", ");
  let n = 0;
  return [
    [H(name, { span: 2 }), H(paper, { align: "right" })],
    ...blocks.flatMap((b) => b.items.map((it): CellIn[] => [{ t: `${++n}`, bold: true }, { t: `Q${b.number}`, wrap: true }, { t: it.answer || "No answer was written for this one: ask your teacher.", wrap: true }])),
  ];
}

/** Answer slips for the class, stacked down A4 with a dashed line to cut along between them. A slip is never split. */
async function answerSlips(ctx: Ctx, slips: { name: string; blocks: ExtensionBlock[] }[]): Promise<JsPDF> {
  const doc = await newDoc("portrait");
  const t = pen(doc);
  const cols: Col[] = [{ w: 10 }, { w: 22 }, { w: 148 }];
  const style = { pt: 9, rowH: 4.8 };
  let y = heading(doc, M, M, W, "Answer slips", "", [ctx.className, ctx.title].filter(Boolean).join(", "), "Cut along the dashed lines");
  t.size(9.5); t.text("Give each slip to the partner marking that student's extension questions.", M, y); y += 5;
  for (const s of slips) {
    const rows = slipRows(ctx, s.name, s.blocks);
    const h = table(doc, M, 0, cols, rows, style, false);
    if (y + h > PAGE_BOTTOM) { doc.addPage("a4", "portrait"); y = M; }
    table(doc, M, y, cols, rows, style);
    y += h + 4;
    if (y < PAGE_BOTTOM) {
      doc.setLineWidth(0.2); doc.setDrawColor(...GRID); doc.setLineDashPattern([2, 1.5], 0);
      doc.line(0, y, 210, y);
      doc.setLineDashPattern([], 0);
    }
    y += 4;
  }
  return doc;
}

/**
 * One sheet per student, in one file or one file each, with the "Extension questions" side and the answer
 * slips when asked for. In the one file each student's pages are made even, so printed double-sided no
 * student starts on the back of another's sheet.
 */
export async function conciseSheets(ctx: Ctx, scripts: CScript[], opt: ConciseOptions, perStudent: boolean, onProgress?: (n: number) => void) {
  const paper = [ctx.className, ctx.title].filter(Boolean).join(" ");
  const files: { name: string; bytes: Uint8Array }[] = [];
  const slips: { name: string; blocks: ExtensionBlock[] }[] = [];
  const doc = perStudent ? null : await newDoc("portrait");
  const draw = (d: JsPDF, s: CScript) => {
    const start = d.getNumberOfPages();
    const summary = studentSummary(s, ctx.questions, scripts);
    const carried = studentSheet(d, ctx, summary, opt);
    const blocks = opt.extension ? extensionPlan(s, ctx.questions, scripts, summary.fixes, opt.extensionCount) : [];
    if (carried.length || blocks.length) backPage(d, ctx, s.name, carried, blocks);
    if (blocks.length) slips.push({ name: s.name, blocks });
    if (!perStudent && (d.getNumberOfPages() - start + 1) % 2) d.addPage("a4", "portrait");
  };
  for (const [i, s] of scripts.entries()) {
    if (perStudent) {
      const one = await newDoc("portrait");
      draw(one, s);
      files.push({ name: `${s.name.replace(/[^\w\- ]+/g, "")}.pdf`, bytes: finish(one, [s.name, paper].filter(Boolean).join(", "), ctx.author) });
    } else {
      if (i > 0) doc!.addPage("a4", "portrait");
      draw(doc!, s);
    }
    onProgress?.(i + 1);
  }
  const slipFile = slips.length ? finish(await answerSlips(ctx, slips), `${paper} answer slips`.trim(), ctx.author) : null;
  return { combined: doc ? finish(doc, `${paper} student sheets`.trim(), ctx.author) : null, perStudent: files, slips: slipFile };
}

/** A mark as a score out of the maximum: "1/3". */
const score = (mark: number, max: number) => `${mark}/${max}`;

/** "1(b)(iii)" on three short lines, to head a narrow column. */
const stacked = (n: string) => n.replace(/\)\(/g, ")\n(").replace(/^([^(]+)\(/, "$1\n(");

/** A landscape page holds this many students with the two summary rows beneath them, and this many questions across. */
const GRID_ROWS = 32, GRID_COLS = 40, LM = 12, LW = 297 - 2 * LM;

function gridPage(doc: JsPDF, ctx: Ctx, c: ClassSummary, from: number, to: number, rowsFrom: number, rowsTo: number, first: boolean) {
  const t = pen(doc);
  measure = (x, pt) => { t.size(pt); return t.width(x); };
  let y = heading(doc, LM, LM, LW, [ctx.className, ctx.title].filter(Boolean).join(", "), "", "Class report", "");
  // The headline figures sit beside the title, so a class of 32 still fits on the page beneath them.
  if (first) {
    table(doc, LM + LW - 6 * 22, LM, Array.from({ length: 6 }, () => ({ w: 22, align: "right" as const })),
      [["Scripts", "Mean", "Mean %", "Median", "Highest", "Lowest"].map((x) => H(x, { align: "right" })), [c.scripts, oneDp(c.mean), `${c.meanPct}%`, c.median, c.highest, c.lowest]], { pt: 10, rowH: 5.4 });
  }
  const figs = c.figures.slice(from, to);
  // A grade column after the percentage when the paper has grade boundaries; a long grade name is cut to fit.
  const graded = !!ctx.grades;
  const nameW = 34, endW = 11, gradeW = graded ? 14 : 0, qW = Math.min(6.3, (LW - nameW - 2 * endW - gradeW) / figs.length);
  const cols: Col[] = [{ w: nameW }, ...figs.map(() => ({ w: qW, align: "center" as const })), { w: endW, align: "right" }, { w: endW, align: "right" }, ...(graded ? [{ w: gradeW, align: "center" as const }] : [])];
  const gradeCell = (total: number): Cell[] => (graded ? [{ t: clip(gradeFor(ctx.grades!, total, c.max) ?? "", gradeW - 1.2, 7.5), bold: true }] : []);
  const end = (cell: Cell): Cell[] => (graded ? [cell] : []);
  // One merged cell over each run of questions on the same topic; a name too long for its cell is cut to its first word.
  t.size(7.5);
  const topics: Cell[] = [];
  for (const f of figs) { const last = topics[topics.length - 1]; if (last && last.t === f.topic) last.span = (last.span ?? 1) + 1; else topics.push({ t: f.topic, span: 1, bold: true, fill: HEAD, align: "center" }); }
  const topicCells = topics.map((cell) => {
    const room = (cell.span ?? 1) * qW - 1.2, full = String(cell.t);
    const firstWord = full.split(" ").find((w) => !/^(the|a|an)$/i.test(w)) ?? "";
    return { ...cell, t: t.width(full, "bold") <= room ? full : t.width(firstWord, "bold") <= room ? firstWord : "" };
  });
  const last = to >= c.figures.length;
  // A student's mark shows as a score ("1/3") where the column is wide enough for it, else as the mark alone.
  t.size(7.5);
  const cellScore = (m: number, max: number) => (t.width(score(m, max)) <= qW - 1.2 ? score(m, max) : m);
  const rows: CellIn[][] = [
    [H("Topic"), ...topicCells, H("", { span: graded ? 3 : 2 })],
    [H("Question"), ...figs.map((f) => H(stacked(f.question.number), { align: "center", wrap: true })), H(last ? "Total" : "", { align: "right" }), H(last ? "%" : "", { align: "right" }), ...end(H(last ? "Grade" : "", { align: "center" }))],
    [H("Marks"), ...figs.map((f) => H(f.question.max_marks, { align: "center" })), H(last ? c.max : "", { align: "right" }), H(""), ...end(H(""))],
    ...c.grid.slice(rowsFrom, rowsTo).map((g): CellIn[] => [g.name, ...g.marks.slice(from, to).map((m, i): Cell => (m == null ? { t: "" } : { t: cellScore(m, figs[i]!.question.max_marks), ...(m >= figs[i]!.question.max_marks ? {} : RAG[m === 0 ? "red" : "amber"]) })), { t: last ? score(g.total, c.max) : "", bold: true }, last ? `${g.pct}%` : "", ...(last ? gradeCell(g.total) : end({ t: "" }))]),
    ...(rowsTo >= c.grid.length ? [
      [{ t: "Class average", bold: true }, ...figs.map((f) => oneDp(f.avg)), { t: last ? oneDp(c.mean) : "", bold: true }, last ? `${c.meanPct}%` : "", ...end({ t: "" })],
      [{ t: "Scored full marks", bold: true }, ...figs.map((f) => ragCell(f.full, pct(f.full, f.answered))), { t: last ? `of ${c.scripts}` : "", span: graded ? 3 : 2 }],
    ] as CellIn[][] : []),
  ];
  y = table(doc, LM, y, cols, rows, { pt: 7.5, rowH: 4.2, pad: 0.6 }) + 4;
  t.size(9); t.text("Red: no marks. Amber: some marks. Blank: full marks. Students are in order of total.", LM, y + 2);
}

/** The class report: the grid on landscape pages, then one portrait page on what to teach next. */
export async function conciseReport(ctx: Ctx, scripts: CScript[], words: Map<string, QuestionWords>, nextSteps: string[]): Promise<Uint8Array> {
  const c = classSummary(ctx.questions, scripts, words);
  const doc = await newDoc("landscape");
  let first = true;
  for (let r = 0; r < Math.max(1, c.grid.length); r += GRID_ROWS) for (let q = 0; q < c.figures.length; q += GRID_COLS) {
    if (!first) doc.addPage("a4", "landscape");
    gridPage(doc, ctx, c, q, Math.min(c.figures.length, q + GRID_COLS), r, Math.min(c.grid.length, r + GRID_ROWS), first);
    first = false;
  }

  doc.addPage("a4", "portrait");
  const t = pen(doc);
  let y = heading(doc, M, M, W, [ctx.className, ctx.title].filter(Boolean).join(", "), "", "What to teach next", "");
  const groupCols: Col[] = [{ w: 44 }, { w: 14, align: "right" }, { w: 16, align: "right" }, { w: 106 }];
  const group = (title: string, rows: ClassSummary["topics"]) => table(doc, M, y, groupCols,
    [[H(title), H("Marks", { align: "right" }), H("Class %", { align: "right" }), H("Students below half marks")],
      ...rows.map((r) => [{ t: r.name, wrap: true }, r.max, ragCell(`${pct(r.classAvg, r.max)}%`, pct(r.classAvg, r.max)), { t: r.below.join(", ") || "None", wrap: true }])], { pt: 9.5, rowH: 5 });
  // How many earned each grade and who, so a head of department can see the spread and plan intervention.
  if (ctx.grades) {
    const counts = gradeCounts(ctx.grades, c.grid.map((g) => ({ name: g.name, got: g.total })), c.max);
    y = table(doc, M, y, [{ w: 30 }, { w: 18, align: "right" }, { w: 132 }],
      [[H("Grade"), H("Students", { align: "right" }), H("Who")], ...counts.map((g) => [{ t: g.label, bold: true }, g.count, { t: g.names.join(", "), wrap: true }])], { pt: 9.5, rowH: 5 }) + 5;
  }
  y = group("Topic", c.topics) + 5;
  y = group("Skill", c.skills) + 7;

  const section = (title: string, cols: Col[], rows: CellIn[][], style: TableStyle) => {
    if (table(doc, M, y + 2, cols, rows, style, false) > PAGE_BOTTOM) { doc.addPage("a4", "portrait"); y = M + 4; }
    t.size(11); doc.setTextColor(...INK); t.text(title, M, y, "bold");
    y = table(doc, M, y + 2, cols, rows, style);
  };
  if (c.goOver.length) {
    const worded = c.goOver.some((g) => g.errors || g.teaching);
    const who = (g: ClassSummary["goOver"][number]) => ({ t: g.everyone ? "Everyone" : g.lost.join(", "), wrap: true });
    const fullCell = (g: ClassSummary["goOver"][number]) => ragCell(share(g.full, g.answered), pct(g.full, g.answered), { align: "right" });
    section("Questions to go over", worded ? [{ w: 13 }, { w: 24 }, { w: 17 }, { w: 52 }, { w: 46 }, { w: 28 }] : [{ w: 16 }, { w: 44 }, { w: 22 }, { w: 98 }],
      worded
        ? [[H("Q"), H("Topic"), H("Full marks", { align: "right" }), H("What went wrong"), H("Teach"), H("Lost marks")], ...c.goOver.map((g) => [{ t: g.number, bold: true }, { t: g.topic, wrap: true }, fullCell(g), { t: g.errors, wrap: true }, { t: g.teaching, wrap: true }, who(g)])]
        : [[H("Q"), H("Topic"), H("Full marks", { align: "right" }), H("Lost marks")], ...c.goOver.map((g) => [{ t: g.number, bold: true }, { t: g.topic, wrap: true }, fullCell(g), who(g)])],
      { pt: 8.5, rowH: 4.6 });
    y += 4;
  }
  if (c.secure.length) {
    t.size(10); const label = "Secure (everyone scored full marks): ";
    const lines = t.wrap(c.secure.join(", "), W - t.width(label, "bold"));
    if (y + 3 + lines.length * 4.4 > PAGE_BOTTOM) { doc.addPage("a4", "portrait"); y = M; }
    t.text(label, M, y + 3, "bold");
    lines.forEach((l, i) => t.text(l, M + t.width(label, "bold"), y + 3 + i * 4.4));
    y += 5 + lines.length * 4.4 + 4;
  }
  if (nextSteps.length) section("Next steps", [{ w: 8, align: "right" }, { w: 172 }], nextSteps.slice(0, 3).map((s, i) => [i + 1, { t: s, wrap: true }]), { pt: 9.5, rowH: 5 });
  return finish(doc, `${[ctx.className, ctx.title].filter(Boolean).join(" ")} class report`.trim(), ctx.author);
}
