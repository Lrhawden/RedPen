/**
 * Browser-only: the "concise" downloads as PDFs. Import dynamically.
 *
 * Each student's sheet is one side of A4 (the questions to fix go overleaf only on a very long paper),
 * with, when asked for, a "Try it again" side behind it: three short questions with explainers, the last
 * leading into one question from the test, cut word for word from the blank question paper (tryAgainPlan,
 * concise.ts). Their answers and what full marks looks like on that question (slipMarking) go on slips, one per student, in a file of
 * their own for marking in class. The class report is a landscape grid followed by one page on what to teach next. Both are laid
 * out as tables cut from a spreadsheet, at the owner's request: the Calibri-like paper font, thin grey
 * gridlines, a grey bold header row, numbers to the right, and the pale red, amber and green fills of
 * conditional formatting. The figures come from concise.ts.
 */
import type { jsPDF as JsPDF } from "jspdf";
import { supabase } from "@/integrations/supabase/client";
import { addPaperFonts } from "./pdf-fonts.browser";
import { questionSnips, slipMarking, type SnipRegion } from "./retry-snip";
import { finish, pen } from "./marked-papers.browser";
import { readBreakdown } from "./feedback-tailoring";
import { gradeCounts, gradeFor, gradeText, type GradeScale } from "./grades";
import { clipped, classSummary, oneDp, pct, rag, share, shortQuestion, studentSummary, tryAgainPlan, type CQuestion, type Fix, type Support, type TryPlan, type CScript, type ClassSummary, type GroupRow, type QuestionWords, type Rag, type StudentSummary } from "./concise";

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
  /** Key words and sentence starters on the "Try it again" side, for lower sets. */
  support?: Support;
}
/** grades: the paper's grade boundaries (grades.ts), when it has any; every total is then shown with its grade. */
interface Ctx { title: string; className: string; questions: CQuestion[]; author?: string; grades?: GradeScale | null }

/** Draws one student's sheet and returns the questions to fix it shows (fewer than chosen when they would not fit). */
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
  // With a "Try it again" side, the practice questions are there, so the front keeps only the feedback.
  const rowsFor = (fixes: StudentSummary["fixes"], box: number): CellIn[][] => [[H("Q"), H("Your mark", { align: "right" }), H("What to do"), H("Key words")],
    ...fixes.flatMap((f): CellIn[][] => [
      [{ t: f.number, bold: true }, R(`${f.mark} / ${f.max}`), { t: f.todo, wrap: true }, { t: f.keywords, wrap: true }],
      ...(opt.tryAgain ? [] : f.practice ? [[{ t: "Now try", span: 2, bold: true }, { t: f.practice, wrap: true, span: 2 }], [{ t: "Your answer", span: 2 }, { t: "", span: 2, minH: box }]] : [[{ t: "Write it again", span: 2, bold: true }, { t: "", span: 2, minH: box }]]),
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
export interface RetrySource {
  snips: (questionId: string) => Promise<SnipImg[]>;
  scheme: Map<string, string>;
  /** The paper, and each question's breakdown as stored now (the page's copy may predate the explainers). */
  paperId: string | null;
  breakdown: Map<string, unknown>;
}

/** Cut pieces are at most this many pixels wide: sharp enough to print, small enough for a class in one file. */
const SNIP_PX = 1400;

/**
 * Loads the paper behind these questions, read through the teacher's own session. Each question's pieces are
 * cut once and shared by every student. Nothing here comes from a student's script, so no name or writing
 * can appear on the "Try it again" side.
 */
export async function loadRetry(questions: CQuestion[]): Promise<RetrySource> {
  const ids = questions.map((q) => q.id);
  const { data: rows } = await supabase.from("questions").select("id, paper_id, mark_scheme, breakdown").in("id", ids);
  const scheme = new Map((rows ?? []).map((r) => { const b = readBreakdown(r.breakdown); return [r.id, slipMarking(b?.mark_points ?? [], b?.model_answer ?? "", r.mark_scheme ?? "")] as const; }));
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
  return { snips, scheme, paperId: paperId ?? null, breakdown: new Map((rows ?? []).map((r) => [r.id, r.breakdown])) };
}

/** Pieces are printed at the paper's own size where they fit, and no smaller than this share of it. */
const MIN_SNIP_SCALE = 0.7, LAST_SNIP_SCALE = 0.6;
/** Space inside the question's frame, above and below the piece of paper. */
const SNIP_FRAME_PAD = 1.5;
const TRY_STYLE = { pt: 9.5, rowH: 5 };
const TRY_COLS: Col[] = [{ w: 24 }, { w: 156 }];

/**
 * The "Try it again" side: three short questions, each under its explainer (the last, in more depth, leads
 * into the test question), then that question as printed on the paper with its empty answer space, under
 * last time's mark and a space for this time's. Support adds key words and sentence starters, and at the
 * fullest a bank of key words to tick off. Without the question paper the question's words are printed over a box.
 */
async function tryAgainPage(doc: JsPDF, ctx: Ctx, name: string, plan: TryPlan, support: Support, retry: RetrySource) {
  const t = pen(doc);
  doc.addPage("a4", "portrait");
  let y = heading(doc, M, M, W, name, "Try it again", [ctx.className, ctx.title].filter(Boolean).join(", "), "");
  t.size(10);
  for (const l of t.wrap("Read each explainer, then answer the question under it. The last one leads into a question from your test: answer it again. Then swap with a partner and mark each other's with the answer slip.", W)) { t.text(l, M, y); y += 4.4; }
  y += 2;

  if (support === "full" && plan.keyWords.length) {
    // Key words to tick off as they are used: four to a row, each with an empty box beside it.
    const per = 4, rows: CellIn[][] = [[H("Key words to use: tick each one off when you have used it", { span: per * 2 })]];
    for (let i = 0; i < plan.keyWords.length; i += per) rows.push(Array.from({ length: per }, (_, k) => plan.keyWords[i + k]).flatMap((w): CellIn[] => [{ t: w ?? "", wrap: true }, ""]));
    y = table(doc, M, y, Array.from({ length: per }, () => [{ w: 39 }, { w: 6 }]).flat(), rows, { pt: 9, rowH: 5 }) + 4;
  }

  const itemRows = (it: TryPlan["items"][number], i: number, box: number): CellIn[][] => [
    [H(`${i + 1}`), H(`Linked to question ${it.number}${it.stretch ? " (stretch)" : ""}`)],
    ...(it.explainer ? [[{ t: it.deep ? "In more depth" : "Remember", bold: true }, { t: it.explainer, wrap: true }]] : []) as CellIn[][],
    [{ t: "Now try", bold: true }, { t: it.practice, wrap: true }],
    ...(support === "full" && it.starter ? [[{ t: "Start with" }, { t: it.starter, wrap: true }]] : []) as CellIn[][],
    [{ t: "Your answer" }, { t: "", minH: it.deep ? box + 6 : box }],
  ];
  const test = plan.test;
  const q = test ? ctx.questions.find((x) => x.id === test.id) : undefined;
  const imgs = test ? await retry.snips(test.id) : [];
  const testHead: CellIn[][] = test ? [[H(`Question ${test.number}`), H(test.mark == null ? "Last time –" : `Last time ${test.mark}/${test.max}`, { align: "right" }), H(`This time ____/${test.max}`, { align: "right" })]] : [];
  const supportRows: CellIn[][] = test && support !== "none" ? [
    ...(test.keyWords.length ? [[{ t: "Key words", bold: true }, { t: test.keyWords.join(", "), wrap: true, span: 2 }]] : []),
    ...((support === "starters" || support === "full") && test.starter ? [[{ t: "Start with", bold: true }, { t: test.starter, wrap: true, span: 2 }]] : []),
  ] as CellIn[][] : [];
  const testCols: Col[] = [{ w: 110 }, { w: 35, align: "right" }, { w: 35, align: "right" }];
  const supportCols: Col[] = [{ w: 24 }, { w: 121 }, { w: 35 }];
  const textRows: CellIn[][] = [[{ t: (q ? shortQuestion(q) : "") || `Question ${test?.number ?? ""}`, wrap: true, span: 3 }], [{ t: "", span: 3, minH: Math.min(70, 14 + 7 * (test?.max ?? 1)) }]];

  // Room the test question needs besides its picture, and the picture at the paper's own size.
  const measure = (rows: CellIn[][], cols: Col[]) => (rows.length ? table(doc, M, 0, cols, rows, TRY_STYLE, false) : 0);
  const titleH = test ? 9 : 0;
  // Each piece sits in a frame as wide as the tables, SNIP_FRAME_PAD above and below it.
  const testFixed = titleH + measure(testHead, testCols) + measure(supportRows, supportCols) + (imgs.length ? imgs.length * 2 * SNIP_FRAME_PAD : measure(textRows, testCols));
  const natural = imgs.reduce((n, i) => n + i.h * Math.min(1, W / i.w), 0);

  // Answer boxes shrink before the test question does; the question is then shrunk, to a limit.
  const itemsH = (box: number) => plan.items.reduce((n, it, i) => n + measure(itemRows(it, i, box), TRY_COLS) + 3, 0);
  const room = PAGE_BOTTOM - y;
  const fits = (box: number, k: number) => itemsH(box) + testFixed + natural * k <= room;
  const box = [16, 12].find((b) => fits(b, 1)) ?? [12, 9].find((b) => fits(b, MIN_SNIP_SCALE)) ?? 9;
  // Below MIN_SNIP_SCALE only as far as LAST_SNIP_SCALE, to keep the side to one page; past that it goes overleaf.
  const scale = natural > 0 ? Math.max(LAST_SNIP_SCALE, Math.min(1, (room - itemsH(box) - testFixed) / natural)) : 1;

  for (const [i, it] of plan.items.entries()) {
    const rows = itemRows(it, i, box);
    if (y + measure(rows, TRY_COLS) > PAGE_BOTTOM) { doc.addPage("a4", "portrait"); y = M + 4; }
    y = table(doc, M, y, TRY_COLS, rows, TRY_STYLE) + 3;
  }
  if (!test) return;

  const sizes = imgs.map((i) => {
    const k = Math.min(1, W / i.w) * scale;
    const fit = Math.min(1, (PAGE_BOTTOM - M - 4 - testFixed) / (i.h * k));
    return { w: i.w * k * fit, h: i.h * k * fit };
  });
  const firstH = sizes[0]?.h ?? measure(textRows, testCols);
  if (y + testFixed + firstH - (imgs.length ? (imgs.length - 1) * 2 * SNIP_FRAME_PAD : measure(textRows, testCols)) > PAGE_BOTTOM + 0.5) { doc.addPage("a4", "portrait"); y = M + 4; }
  t.size(11); doc.setTextColor(...INK); t.text("Now the real one", M, y + 5, "bold");
  y += titleH - 2;
  y = table(doc, M, y, testCols, testHead, TRY_STYLE);
  if (supportRows.length) y = table(doc, M, y, supportCols, supportRows, TRY_STYLE);
  if (!imgs.length) { table(doc, M, y, testCols, textRows, TRY_STYLE); return; }
  // The question hangs from the rows above in a frame the width of the tables, centred in it when it is shrunk.
  for (const [i, img] of imgs.entries()) {
    const z = sizes[i]!, h = z.h + 2 * SNIP_FRAME_PAD;
    if (y + h > PAGE_BOTTOM) { doc.addPage("a4", "portrait"); y = M + 4; }
    doc.addImage(img.data, "JPEG", M + (W - z.w) / 2, y + SNIP_FRAME_PAD, z.w, z.h, undefined, "NONE");
    doc.setLineWidth(0.12); doc.setDrawColor(...GRID); doc.rect(M, y, W, h, "S");
    y += h;
  }
}

/** One answer slip: the student's name, the answers to the three short questions, and what full marks looks like on the test question. */
function slipRows(ctx: Ctx, name: string, plan: TryPlan, scheme: Map<string, string>): CellIn[][] {
  const paper = [ctx.className, ctx.title].filter(Boolean).join(", ");
  const test = plan.test;
  return [
    [H(name, { span: 2 }), H(paper, { align: "right" })],
    ...plan.items.map((it, i): CellIn[] => [{ t: `${i + 1}`, bold: true }, { t: "Now try", bold: true }, { t: it.practiceAnswer || "No answer was written for this one: ask your teacher.", wrap: true }]),
    ...(test ? [[{ t: "Test", bold: true }, { t: `Question ${test.number} (${test.max} mark${test.max === 1 ? "" : "s"})`, bold: true, wrap: true }, { t: scheme.get(test.id) ? `What full marks looks like:\n${scheme.get(test.id)}` : "Ask your teacher.", wrap: true }]] : []) as CellIn[][],
  ];
}

/** Answer slips for the class, stacked down A4 with a dashed line to cut along between them. A slip is never split. */
async function answerSlips(ctx: Ctx, slips: { name: string; plan: TryPlan }[], scheme: Map<string, string>): Promise<JsPDF> {
  const doc = await newDoc("portrait");
  const t = pen(doc);
  const cols: Col[] = [{ w: 14 }, { w: 40 }, { w: 126 }];
  const style = { pt: 9, rowH: 4.8 };
  let y = heading(doc, M, M, W, "Answer slips", "", [ctx.className, ctx.title].filter(Boolean).join(", "), "Cut along the dashed lines");
  t.size(9.5); t.text("Give each slip to the partner marking that student's \"Try it again\" side.", M, y); y += 5;
  for (const s of slips) {
    const rows = slipRows(ctx, s.name, s.plan, scheme);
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

/** Each student's "Try it again" plan, from the fixes their front shows. Drawing the front only measures here. */
export async function tryAgainPlans(ctx: Ctx, scripts: CScript[], opt: ConciseOptions): Promise<Map<CScript, TryPlan>> {
  const doc = await newDoc("portrait");
  return new Map(scripts.map((s) => [s, tryAgainPlan(s, ctx.questions, scripts, studentSheet(doc, ctx, studentSummary(s, ctx.questions, scripts), opt))]));
}

/**
 * One sheet per student, in one file or one file each, with the "Try it again" side and the answer slips when
 * asked for. In the one file each student's pages are made even, so printed double-sided no student starts on
 * the back of another's sheet.
 */
export async function conciseSheets(ctx: Ctx, scripts: CScript[], opt: ConciseOptions, perStudent: boolean, onProgress?: (n: number) => void, retry?: RetrySource) {
  const paper = [ctx.className, ctx.title].filter(Boolean).join(" ");
  const files: { name: string; bytes: Uint8Array }[] = [];
  const slips: { name: string; plan: TryPlan }[] = [];
  const doc = perStudent ? null : await newDoc("portrait");
  const draw = async (d: JsPDF, s: CScript) => {
    const start = d.getNumberOfPages();
    const fixes = studentSheet(d, ctx, studentSummary(s, ctx.questions, scripts), opt);
    if (!opt.tryAgain || !retry) return;
    const plan = tryAgainPlan(s, ctx.questions, scripts, fixes);
    if (plan.items.length || plan.test) {
      await tryAgainPage(d, ctx, s.name, plan, opt.support ?? "none", retry);
      slips.push({ name: s.name, plan });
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
