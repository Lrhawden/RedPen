/**
 * Browser-only: the "concise" downloads as PDFs. Import dynamically.
 *
 * Each student's sheet is one side of A4 (the questions to fix go overleaf only on a very long paper),
 * with, when asked for, a "Try it again" side behind it: the questions to fix cut from the blank question
 * paper, to answer again. The answers to the "Now try" questions and the mark scheme for those questions
 * go on slips, one per student, in a file of their own for marking in class. The class report is a landscape grid followed by one page on what to teach next. Both are laid
 * out as tables cut from a spreadsheet, at the owner's request: the Calibri-like paper font, thin grey
 * gridlines, a grey bold header row, numbers to the right, and the pale red, amber and green fills of
 * conditional formatting. The figures come from concise.ts.
 */
import type { jsPDF as JsPDF } from "jspdf";
import { supabase } from "@/integrations/supabase/client";
import { addPaperFonts } from "./pdf-fonts.browser";
import { questionSnips, slipScheme, type SnipRegion } from "./retry-snip";
import { finish, pen } from "./marked-papers.browser";
import { clipped, classSummary, oneDp, pct, rag, share, shortQuestion, studentSummary, type CQuestion, type Fix, type CScript, type ClassSummary, type GroupRow, type QuestionWords, type Rag, type StudentSummary } from "./concise";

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
  /** A "Try it again" side behind each sheet, and a file of answer slips for marking it in class. */
  tryAgain?: boolean;
}
interface Ctx { title: string; className: string; questions: CQuestion[]; author?: string }

/** Draws one student's sheet and returns the questions to fix it shows (fewer than chosen when they would not fit). */
function studentSheet(doc: JsPDF, ctx: Ctx, s: StudentSummary, opt: ConciseOptions): Fix[] {
  const t = pen(doc);
  measure = (x, pt) => { t.size(pt); return t.width(x); };
  const cls = opt.showClassAverage;
  let y = heading(doc, M, M, W, s.name, `${s.total} / ${s.max}`, [ctx.className, ctx.title].filter(Boolean).join(", "), `${s.pct}%${cls ? `   Class average ${s.classPct}%` : ""}`);

  // Marks by topic and by skill, side by side. A paper set up with many small topics (one Year 8 paper had
  // 21) gets its topics in two columns across the page and the skills beneath, so the sheet still fits one side.
  const summary = (title: string, rows: GroupRow[], x: number, nameW: number, top = y) => table(doc, x, top,
    [{ w: nameW + 10 }, { w: 12, align: "right" }, { w: 13, align: "right" }, ...(cls ? [{ w: 14, align: "right" as const }] : [])],
    [[H(title), H("Score", { align: "right" }), H("You %", { align: "right" }), ...(cls ? [H("Class %", { align: "right" })] : [])],
      ...rows.map((r) => [{ t: r.name, wrap: true }, score(r.you, r.max), ragCell(`${pct(r.you, r.max)}%`, pct(r.you, r.max)), ...(cls ? [`${pct(r.classAvg, r.max)}%`] : [])])]);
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

  // Every question, in two blocks side by side (three, without the topic, on a long paper).
  const blocks = s.questions.length > 46 ? 3 : 2;
  const per = Math.ceil(s.questions.length / blocks);
  const gap = 4, blockW = (W - gap * (blocks - 1)) / blocks;
  // Each question's mark as a score ("1/3"), coloured by how much of it was gained.
  const fixed = 14 + 13 + 9 + (cls ? 12 : 0);
  const cols: Col[] = [{ w: 14 }, ...(blocks === 2 ? [{ w: blockW - fixed }] : []), { w: blocks === 2 ? 13 : blockW - 14 - 9 - (cls ? 12 : 0), align: "right" }, { w: 9, align: "right" }, ...(cls ? [{ w: 12, align: "right" as const }] : [])];
  let end = y;
  for (let b = 0; b < blocks; b++) {
    const rows: CellIn[][] = [[H("Q"), ...(blocks === 2 ? [H("Topic")] : []), H("Score", { align: "right" }), H("Lost", { align: "right" }), ...(cls ? [H("Class", { align: "right" })] : [])],
      ...s.questions.slice(b * per, (b + 1) * per).map((q) => {
        const mark = q.mark;
        const you: Cell = mark == null ? { t: `–/${q.max}` } : { t: score(mark, q.max), ...RAG[mark >= q.max ? "green" : mark === 0 ? "red" : "amber"] };
        return [q.number, ...(blocks === 2 ? [clip(q.topic, blockW - fixed - 2.4)] : []), you, mark == null || mark >= q.max ? "" : q.max - mark, ...(cls ? [`${oneDp(q.classAvg)}/${q.max}`] : [])];
      })];
    end = Math.max(end, table(doc, M + b * (blockW + gap), y, cols, rows, { pt: 8.5, rowH: 4.5 }));
  }
  y = end + 6;

  if (!s.fixes.length) return [];
  const fixCols: Col[] = [{ w: 14 }, { w: 16 }, { w: 118 }, { w: 32 }];
  const rowsFor = (fixes: StudentSummary["fixes"], box: number): CellIn[][] => [[H("Q"), H("Your mark", { align: "right" }), H("What to do"), H("Key words")],
    ...fixes.flatMap((f): CellIn[][] => [
      [{ t: f.number, bold: true }, R(`${f.mark} / ${f.max}`), { t: f.todo, wrap: true }, { t: f.keywords, wrap: true }],
      ...(f.practice ? [[{ t: "Now try", span: 2, bold: true }, { t: f.practice, wrap: true, span: 2 }], [{ t: "Your answer", span: 2 }, { t: "", span: 2, minH: box }]] : [[{ t: "Write it again", span: 2, bold: true }, { t: "", span: 2, minH: box }]]),
    ])];
  const style = { pt: 9.5, rowH: 5 };
  // The sheet is meant to be one side: smaller answer boxes first, then fewer questions to fix (the
  // first ones are the most important), and a second page only if even one will not fit.
  const fits = (rows: CellIn[][]) => table(doc, M, y + 2, fixCols, rows, style, false) <= PAGE_BOTTOM;
  let fixes = s.fixes, fixRows = rowsFor(fixes, 15);
  if (!fits(fixRows)) fixRows = rowsFor(fixes, 9);
  while (!fits(fixRows) && fixes.length > 1) { fixes = fixes.slice(0, -1); fixRows = rowsFor(fixes, 9); }
  if (!fits(fixRows)) { doc.addPage("a4", "portrait"); y = M + 4; fixRows = rowsFor(fixes, 15); }
  const title = fixes.length === 1 ? "One to fix" : fixes.length === 2 ? "Two to fix" : "Three to fix";
  t.size(11); t.text(title, M, y, "bold");
  table(doc, M, y + 2, fixCols, fixRows, style);
  return fixes;
}

export async function newDoc(orientation: "portrait" | "landscape"): Promise<JsPDF> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation, compress: true });
  await addPaperFonts(doc);
  doc.setTextColor(...INK);
  return doc;
}

/** A piece of the blank question paper, cut and ready to place. */
interface SnipImg { data: Uint8Array; w: number; h: number }
/** What the "Try it again" side and the answer slips need from the paper: its blank pages, answer boxes and mark scheme. */
export interface RetrySource { snips: (questionId: string) => Promise<SnipImg[]>; scheme: Map<string, string> }

/** Cut pieces are at most this many pixels wide: sharp enough to print, small enough for a class in one file. */
const SNIP_PX = 1400;

/**
 * Loads the paper behind these questions, read through the teacher's own session. Each question's pieces are
 * cut once and shared by every student. Nothing here comes from a student's script, so no name or writing
 * can appear on the "Try it again" side.
 */
export async function loadRetry(questions: CQuestion[]): Promise<RetrySource> {
  const ids = questions.map((q) => q.id);
  const { data: rows } = await supabase.from("questions").select("id, paper_id, mark_scheme").in("id", ids);
  const scheme = new Map((rows ?? []).map((r) => [r.id, slipScheme(r.mark_scheme ?? "")]));
  const paperId = rows?.[0]?.paper_id;
  const [{ data: regions }, { data: pages }] = paperId ? await Promise.all([
    supabase.from("question_regions").select("question_id, page_number, x, y, w, h").in("question_id", ids),
    supabase.from("paper_pages").select("page_number, image_path").eq("paper_id", paperId),
  ]) : [{ data: [] }, { data: [] }];
  const pagePath = new Map((pages ?? []).filter((p) => p.image_path).map((p) => [p.page_number, p.image_path!]));
  const bitmaps = new Map<number, Promise<ImageBitmap | null>>();
  const page = (n: number) => {
    if (!bitmaps.has(n)) bitmaps.set(n, (async () => {
      const path = pagePath.get(n);
      if (!path) return null;
      const { data } = await supabase.storage.from("papers").download(path);
      return data ? createImageBitmap(data) : null;
    })().catch(() => null));
    return bitmaps.get(n)!;
  };
  const cut = new Map<string, Promise<SnipImg[]>>();
  const snips = (questionId: string) => {
    if (!cut.has(questionId)) cut.set(questionId, (async () => {
      const out: SnipImg[] = [];
      for (const s of questionSnips(questionId, ids, (regions ?? []) as SnipRegion[])) {
        const bmp = await page(s.page_number);
        if (!bmp) return [];
        const sx = s.rect.x * bmp.width, sy = s.rect.y * bmp.height, sw = s.rect.w * bmp.width, sh = s.rect.h * bmp.height;
        const k = Math.min(1, SNIP_PX / sw);
        const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
        const c = new OffscreenCanvas(w, h);
        const g = c.getContext("2d");
        if (!g) return [];
        g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
        g.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
        const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.85 });
        // The piece's size in millimetres on the page it was cut from, so it can be printed at the paper's own size.
        out.push({ data: new Uint8Array(await blob.arrayBuffer()), w: s.rect.w * 210, h: s.rect.w * 210 * (sh / sw) });
      }
      return out;
    })().catch(() => []));
    return cut.get(questionId)!;
  };
  return { snips, scheme };
}

/** Pieces are printed at the paper's own size where they fit, and no smaller than this share of it. */
const MIN_SNIP_SCALE = 0.7;

/**
 * The "Try it again" side: each question the student is to fix, as printed on the paper with its empty answer
 * space, under a line with last time's mark and a space for this time's. Without the question paper the
 * question's words are printed with a box to answer in.
 */
async function tryAgainPage(doc: JsPDF, ctx: Ctx, name: string, fixes: Fix[], retry: RetrySource) {
  const t = pen(doc);
  doc.addPage("a4", "portrait");
  let y = heading(doc, M, M, W, name, "Try it again", [ctx.className, ctx.title].filter(Boolean).join(", "), "");
  t.size(10);
  for (const l of t.wrap("Answer these questions again, using what to do on the other side. Then swap with a partner and mark each other's with the answer slip.", W)) { t.text(l, M, y); y += 4.4; }
  y += 2;
  const headCols: Col[] = [{ w: 110 }, { w: 35, align: "right" }, { w: 35, align: "right" }];
  const head = (f: Fix): CellIn[][] => [[H(`Question ${f.number}`), H(`Last time ${f.mark}/${f.max}`, { align: "right" }), H(`This time ____/${f.max}`, { align: "right" })]];
  const headH = table(doc, M, 0, headCols, head(fixes[0]!), { pt: 9.5, rowH: 5 }, false);
  const blocks = await Promise.all(fixes.map(async (f) => {
    const q = ctx.questions.find((x) => x.id === f.id);
    return { f, imgs: await retry.snips(f.id), text: q ? shortQuestion(q) : "" };
  }));
  // Without the question paper: the question's words, and room to answer that grows with its marks.
  const boxH = (f: Fix) => Math.min(70, 14 + 7 * f.max);
  const textRows = (b: (typeof blocks)[number]): CellIn[][] => [[{ t: b.text || `Question ${b.f.number}`, wrap: true, span: 3 }], [{ t: "", span: 3, minH: boxH(b.f) }]];
  const fixedH = (b: (typeof blocks)[number]) => headH + 5 + (b.imgs.length ? 0 : table(doc, M, 0, headCols, textRows(b), { pt: 9.5, rowH: 5 }, false));
  // One scale for every piece on the side: the paper's own size if the side holds them, else smaller, to a limit.
  const natural = blocks.reduce((n, b) => n + b.imgs.reduce((m, i) => m + i.h * Math.min(1, W / i.w), 0), 0);
  const fixed = blocks.reduce((n, b) => n + fixedH(b), 0);
  const scale = natural > 0 ? Math.max(MIN_SNIP_SCALE, Math.min(1, (PAGE_BOTTOM - y - fixed) / natural)) : 1;
  for (const b of blocks) {
    const sizes = b.imgs.map((i) => {
      const k = Math.min(1, W / i.w) * scale;
      // A piece taller than a whole side is fitted to one.
      const fit = Math.min(1, (PAGE_BOTTOM - M - 4 - headH - 2) / (i.h * k));
      return { w: i.w * k * fit, h: i.h * k * fit };
    });
    const first = sizes[0]?.h ?? table(doc, M, 0, headCols, textRows(b), { pt: 9.5, rowH: 5 }, false);
    if (y + headH + 1 + first > PAGE_BOTTOM) { doc.addPage("a4", "portrait"); y = M + 4; }
    y = table(doc, M, y, headCols, head(b.f), { pt: 9.5, rowH: 5 }) + 1;
    if (!b.imgs.length) { y = table(doc, M, y, headCols, textRows(b), { pt: 9.5, rowH: 5 }) + 5; continue; }
    for (const [i, img] of b.imgs.entries()) {
      const z = sizes[i]!;
      if (y + z.h > PAGE_BOTTOM) { doc.addPage("a4", "portrait"); y = M + 4; }
      doc.addImage(img.data, "JPEG", M, y, z.w, z.h, undefined, "NONE");
      doc.setLineWidth(0.12); doc.setDrawColor(...GRID); doc.rect(M, y, z.w, z.h, "S");
      y += z.h + 1;
    }
    y += 4;
  }
}

/** One answer slip: the student's name, then for each question to fix the "Now try" answer and the mark scheme. */
function slipRows(ctx: Ctx, name: string, fixes: Fix[], scheme: Map<string, string>): CellIn[][] {
  const paper = [ctx.className, ctx.title].filter(Boolean).join(", ");
  return [
    [H(name, { span: 2 }), H(paper, { align: "right" })],
    ...fixes.flatMap((f): CellIn[][] => [
      ...(f.practice ? [[{ t: f.number, bold: true }, { t: "Now try", bold: true }, { t: f.practiceAnswer || "No answer was written for this one: ask your teacher.", wrap: true }]] : []),
      [{ t: f.practice ? "" : f.number, bold: true }, { t: `Question again (${f.max} mark${f.max === 1 ? "" : "s"})`, bold: true, wrap: true }, { t: scheme.get(f.id) || f.modelAnswer || "Ask your teacher.", wrap: true }],
    ]),
  ];
}

/** Answer slips for the class, stacked down A4 with a dashed line to cut along between them. A slip is never split. */
async function answerSlips(ctx: Ctx, slips: { name: string; fixes: Fix[] }[], scheme: Map<string, string>): Promise<JsPDF> {
  const doc = await newDoc("portrait");
  const t = pen(doc);
  const cols: Col[] = [{ w: 14 }, { w: 40 }, { w: 126 }];
  const style = { pt: 9, rowH: 4.8 };
  let y = heading(doc, M, M, W, "Answer slips", "", [ctx.className, ctx.title].filter(Boolean).join(", "), "Cut along the dashed lines");
  t.size(9.5); t.text("Give each slip to the partner marking that student's \"Try it again\" side.", M, y); y += 5;
  for (const s of slips) {
    const rows = slipRows(ctx, s.name, s.fixes, scheme);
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
 * One sheet per student, in one file or one file each, with the "Try it again" side and the answer slips when
 * asked for. In the one file each student's pages are made even, so printed double-sided no student starts on
 * the back of another's sheet.
 */
export async function conciseSheets(ctx: Ctx, scripts: CScript[], opt: ConciseOptions, perStudent: boolean, onProgress?: (n: number) => void, retry?: RetrySource) {
  const paper = [ctx.className, ctx.title].filter(Boolean).join(" ");
  const files: { name: string; bytes: Uint8Array }[] = [];
  const slips: { name: string; fixes: Fix[] }[] = [];
  const doc = perStudent ? null : await newDoc("portrait");
  const draw = async (d: JsPDF, s: CScript) => {
    const start = d.getNumberOfPages();
    const fixes = studentSheet(d, ctx, studentSummary(s, ctx.questions, scripts), opt);
    if (!opt.tryAgain || !retry) return;
    if (fixes.length) {
      await tryAgainPage(d, ctx, s.name, fixes, retry);
      slips.push({ name: s.name, fixes });
    }
    if (!perStudent && (d.getNumberOfPages() - start + 1) % 2) d.addPage("a4", "portrait");
  };
  for (const [i, s] of scripts.entries()) {
    if (perStudent) {
      const one = await newDoc("portrait");
      await draw(one, s);
      files.push({ name: `${s.name.replace(/[^\w\- ]+/g, "")}.pdf`, bytes: finish(one, [s.name, paper].filter(Boolean).join(", "), ctx.author) });
    } else {
      if (i > 0) doc!.addPage("a4", "portrait");
      await draw(doc!, s);
    }
    onProgress?.(i + 1);
  }
  const slipFile = slips.length && retry ? finish(await answerSlips(ctx, slips, retry.scheme), `${paper} answer slips`.trim(), ctx.author) : null;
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
  let y = heading(doc, LM, LM, LW, [ctx.className, ctx.title].filter(Boolean).join(", "), "", "Class report", "");
  // The headline figures sit beside the title, so a class of 32 still fits on the page beneath them.
  if (first) {
    table(doc, LM + LW - 6 * 22, LM, Array.from({ length: 6 }, () => ({ w: 22, align: "right" as const })),
      [["Scripts", "Mean", "Mean %", "Median", "Highest", "Lowest"].map((x) => H(x, { align: "right" })), [c.scripts, oneDp(c.mean), `${c.meanPct}%`, c.median, c.highest, c.lowest]], { pt: 10, rowH: 5.4 });
  }
  const figs = c.figures.slice(from, to);
  const nameW = 34, endW = 11, qW = Math.min(6.3, (LW - nameW - 2 * endW) / figs.length);
  const cols: Col[] = [{ w: nameW }, ...figs.map(() => ({ w: qW, align: "center" as const })), { w: endW, align: "right" }, { w: endW, align: "right" }];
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
    [H("Topic"), ...topicCells, H("", { span: 2 })],
    [H("Question"), ...figs.map((f) => H(stacked(f.question.number), { align: "center", wrap: true })), H(last ? "Total" : "", { align: "right" }), H(last ? "%" : "", { align: "right" })],
    [H("Marks"), ...figs.map((f) => H(f.question.max_marks, { align: "center" })), H(last ? c.max : "", { align: "right" }), H("")],
    ...c.grid.slice(rowsFrom, rowsTo).map((g): CellIn[] => [g.name, ...g.marks.slice(from, to).map((m, i): Cell => (m == null ? { t: "" } : { t: cellScore(m, figs[i]!.question.max_marks), ...(m >= figs[i]!.question.max_marks ? {} : RAG[m === 0 ? "red" : "amber"]) })), { t: last ? score(g.total, c.max) : "", bold: true }, last ? `${g.pct}%` : ""]),
    ...(rowsTo >= c.grid.length ? [
      [{ t: "Class average", bold: true }, ...figs.map((f) => oneDp(f.avg)), { t: last ? oneDp(c.mean) : "", bold: true }, last ? `${c.meanPct}%` : ""],
      [{ t: "Scored full marks", bold: true }, ...figs.map((f) => ragCell(f.full, pct(f.full, f.answered))), { t: last ? `of ${c.scripts}` : "", span: 2 }],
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
