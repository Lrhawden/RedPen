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
import { clipped, classSummary, extensionPlan, markShade, oneDp, pct, rag, share, statusOf, studentSummary, weakestFirst, type CQuestion, type ExtensionBlock, type Fix, type CScript, type ClassSummary, type GroupRow, type QuestionWords, type Rag, type Shade, type StudentSummary } from "./concise";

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
  /** An "Extension questions" side behind each sheet, and a file of answer slips for marking it in class. */
  extension?: boolean;
  /** How many extension questions each explained question gets (EXTENSION_COUNTS). */
  extensionCount?: number;
}
/** grades: the paper's grade boundaries (grades.ts), when it has any; every total is then shown with its grade. */
interface Ctx { title: string; className: string; questions: CQuestion[]; author?: string; grades?: GradeScale | null }

/*
 * The student's sheet. Unlike the class report it is not laid out as a spreadsheet (owner's decision,
 * December 2026: the grids read as brutal to a student). It leads with three headline cards, gives each
 * topic a word for where the student stands, shows every question as a small tile beside its topic, and
 * sets each explained question in a card with the model answer picked out. The page stays white, with one
 * accent colour, so a class set prints cheaply and still reads in black and white.
 */
export const TEAL: RGB = [28, 88, 88], TEAL_SOFT: RGB = [224, 238, 238], AMBER: RGB = [214, 150, 40], AMBER_SOFT: RGB = [253, 238, 205];
export const MUTED: RGB = [96, 96, 96], HAIR: RGB = [208, 208, 208], NONE_FILL: RGB = [240, 240, 240];
/** Line height for running text set at `pt`. */
export const lead = (pt: number) => pt * 0.3528 * 1.26;

export function studentHeading(doc: JsPDF, name: string, right: string, sub: string): number {
  const t = pen(doc);
  doc.setTextColor(...TEAL); t.size(20); t.text(name, M, M + 6.5, "bold");
  if (right) { t.size(14); t.text(right, M + W, M + 6.5, "bold", "right"); }
  doc.setTextColor(...MUTED); t.size(11); t.text(sub, M, M + 12.5);
  doc.setTextColor(...INK);
  return M + 18;
}

/** A small rounded label: a status word or a mark. */
function pill(doc: JsPDF, text: string, x: number, y: number, pt: number, fill: RGB | null, color: RGB = INK, bold = true): number {
  const t = pen(doc);
  t.size(pt);
  const w = t.width(text, bold ? "bold" : "normal") + 3.2, h = pt * 0.3528 + 2;
  if (fill) { doc.setFillColor(...fill); doc.roundedRect(x, y, w, h, 1, 1, "F"); }
  doc.setTextColor(...color); t.text(text, x + 1.6, y + h - 1.55, bold ? "bold" : "normal"); doc.setTextColor(...INK);
  return w;
}

/** The three headline cards: the total, "Room to improve" (the topic to start with) and "Strengths" (the strongest topic); the owner's wording. */
function headlineCards(doc: JsPDF, s: StudentSummary, grade: string | null, y: number): number {
  const t = pen(doc);
  const gap = 4, w = (W - 2 * gap) / 3, h = 20;
  const card = (i: number, label: string, fill: RGB | null, border: RGB) => {
    const x = M + i * (w + gap);
    doc.setLineWidth(0.35); doc.setDrawColor(...border);
    if (fill) { doc.setFillColor(...fill); doc.roundedRect(x, y, w, h, 2, 2, "FD"); } else doc.roundedRect(x, y, w, h, 2, 2, "S");
    doc.setTextColor(...MUTED); t.size(9); t.text(label, x + 3.5, y + 5.5);
    doc.setTextColor(...INK);
    return x + 3.5;
  };
  const topic = (x: number, row: GroupRow) => {
    t.size(11);
    const lines = t.wrap(`${row.name} (${row.you}/${row.max})`, w - 7, "bold").slice(0, 2);
    lines.forEach((l, i) => t.text(l, x, y + 11 + i * 4.8, "bold"));
  };
  let x = card(0, "Total", TEAL_SOFT, TEAL);
  doc.setTextColor(...TEAL); t.size(20); t.text(`${s.total}/${s.max}`, x, y + 15, "bold");
  if (grade) { t.size(11); t.text(grade, M + w - 3.5, y + 15, "bold", "right"); }
  doc.setTextColor(...INK);
  x = card(1, "Room to improve", AMBER_SOFT, AMBER);
  if (s.reviseFirst) topic(x, s.reviseFirst); else { t.size(11); t.text("Full marks", x, y + 11, "bold"); }
  if (s.strongest) { x = card(2, "Strengths", null, TEAL); topic(x, s.strongest); }
  return y + h;
}

/**
 * "Where your marks came from": one row a topic, the one to start with first, with its score, a word for
 * where the student stands and a tile for each of its questions (green for full marks, light green for
 * some, grey outline for none). It is the topic table and the question list in one.
 */
function marksByTopic(doc: JsPDF, s: StudentSummary, top: number, draw: boolean): number {
  const t = pen(doc);
  const tick = 5.5, nameW = 46, scoreX = M + tick + nameW + 9, statusX = scoreX + 3, tilesX = statusX + 27, tilesW = M + W - tilesX;
  const pt = 9.5, tilePt = 8, tileH = 5, pitch = 6.2;
  const label = (q: StudentSummary["questions"][number]) => ({ n: q.number, m: q.mark == null ? `–/${q.max}` : `${q.mark}/${q.max}` });
  t.size(tilePt);
  const tileW = Math.max(14, ...s.questions.map((q) => { const l = label(q); return t.width(l.n, "bold") + t.width(` ${l.m}`) + 3; }));
  const per = Math.max(1, Math.floor((tilesW + 1.2) / (tileW + 1.2)));
  let y = top;
  if (draw) {
    doc.setTextColor(...TEAL); t.size(11.5); t.text("1  Where your marks came from", M, y + 3.5, "bold");
    doc.setTextColor(...MUTED); t.size(8); t.text("Tick a topic when you have revised it.   Green = full marks,  light green = some marks", M + W, y + 3.5, "normal", "right");
    doc.setTextColor(...INK);
  }
  y += 6;
  for (const row of weakestFirst(s.topics)) {
    const qs = s.questions.filter((q) => q.topic === row.name);
    t.size(pt);
    const name = t.wrap(row.name, nameW - 1, "bold");
    const lines = Math.max(1, Math.ceil(qs.length / per));
    const h = Math.max(name.length * lead(pt), lines * pitch) + 1.6;
    if (draw) {
      doc.setLineWidth(0.15); doc.setDrawColor(...HAIR); doc.line(M, y, M + W, y);
      // A box to tick when the topic has been revised: the sheet is something to work through, not only to read.
      doc.setLineWidth(0.3); doc.setDrawColor(...MUTED); doc.roundedRect(M, y + 1.7, 3.4, 3.4, 0.6, 0.6, "S");
      t.size(pt); name.forEach((l, i) => t.text(l, M + tick, y + 4.6 + i * lead(pt), "bold"));
      t.text(`${row.you}/${row.max}`, scoreX, y + 4.6, "normal", "right");
      const first = row === s.reviseFirst, status = statusOf(pct(row.you, row.max));
      if (first) pill(doc, "Start here", statusX, y + 1.1, 8.5, AMBER_SOFT);
      else if (status === "Secure") pill(doc, status, statusX, y + 1.1, 8.5, TEAL_SOFT, TEAL);
      else pill(doc, status, statusX, y + 1.1, 8.5, null, MUTED, false);
      qs.forEach((q, i) => {
        const x = tilesX + (i % per) * (tileW + 1.2), ty = y + 1.1 + Math.floor(i / per) * pitch;
        const shade = q.mark == null ? "none" : markShade(q.mark, q.max), l = label(q);
        doc.setLineWidth(0.15);
        if (shade === "none") { doc.setDrawColor(...HAIR); doc.roundedRect(x, ty, tileW, tileH, 1, 1, "S"); }
        else { doc.setFillColor(...SHADE[shade].fill!); doc.roundedRect(x, ty, tileW, tileH, 1, 1, "F"); }
        t.size(tilePt); doc.setTextColor(...(SHADE[shade].color ?? INK));
        t.text(l.n, x + 1.5, ty + 3.6, "bold"); t.text(l.m, x + tileW - 1.5, ty + 3.6, "normal", "right");
        doc.setTextColor(...INK);
      });
    }
    y += h;
  }
  if (draw) { doc.setLineWidth(0.15); doc.setDrawColor(...HAIR); doc.line(M, y, M + W, y); }
  return y;
}

/** The type the explained questions are set in, tried in turn until the sheet fits one side; and when one has moved overleaf. */
const FIX_PTS = [10, 9.5, 9, 8.5], CARRY_PT = 9.5, FIX_GAP = 3;
const explainedTitle = (n: number, more = false) => `${n === 1 ? "One" : "Two"} ${more ? "more " : ""}question${n === 1 ? "" : "s"} explained`;

/**
 * One question explained, as a card: the question, its topic and the student's mark across the top, then
 * what this student missed and the paper's breakdown of it, a label beside each part, and the model answer
 * picked out in a tinted box. Returns where the card ends; with `draw` false it only measures.
 */
function explainCard(doc: JsPDF, f: Fix, top: number, pt: number, draw: boolean): number {
  const t = pen(doc);
  const pad = 3.5, labelW = 33, textX = M + pad + labelW, textW = W - 2 * pad - labelW, lh = lead(pt), gap = 1.7;
  t.size(pt);
  const wrapAll = (text: string) => text.split("\n").flatMap((p) => t.wrap(p, textW));
  const missed = f.todo.trim() ? t.wrap(f.todo.trim(), textW) : [];
  const missedH = missed.length ? missed.length * lh + 3 : 0;
  const parts = ([
    ["The idea", f.explainer],
    ["How to answer it", f.steps.map((x, i) => `${i + 1}. ${x}`).join("\n")],
    f.keyFacts.length ? ["Key facts", f.keyFacts.map((k) => `• ${k}`).join("\n")] : ["Key words", f.keywords],
    ["Where marks are lost", f.mistake],
  ] as [string, string][]).filter(([, text]) => text.trim()).map(([label, text]) => ({ label, lines: wrapAll(text) }));
  const model = f.modelAnswer.trim() ? wrapAll(f.modelAnswer) : [];
  const headH = 8.5;
  const bodyH = parts.reduce((n, p) => n + p.lines.length * lh + gap, 0);
  const modelH = model.length ? model.length * lh + 3 : 0;
  const h = headH + (missedH ? missedH + 2.2 : 0) + bodyH + modelH + (model.length ? pad : pad - gap);
  if (!draw) return top + h;

  doc.setLineWidth(0.3); doc.setDrawColor(...HAIR); doc.roundedRect(M, top, W, h, 2, 2, "S");
  doc.setTextColor(...TEAL); t.size(12); t.text(`Question ${f.number}`, M + pad, top + 6, "bold");
  const qW = t.width(`Question ${f.number}`, "bold");
  const shade = markShade(f.mark, f.max);
  t.size(10);
  const markW = t.width(`${f.mark}/${f.max}`, "bold") + 3.2;
  pill(doc, `${f.mark}/${f.max}`, M + W - pad - markW, top + 2.2, 10, shade === "none" ? NONE_FILL : SHADE[shade].fill!, SHADE[shade].color ?? INK);
  doc.setTextColor(...MUTED); t.size(10); t.text(clip(f.topic, W - 2 * pad - qW - markW - 8, 10), M + pad + qW + 3, top + 6);
  doc.setTextColor(...INK);
  let y = top + headH;
  if (missed.length) {
    // What this student missed is the one part written for them, so it is picked out first.
    doc.setFillColor(...AMBER_SOFT); doc.roundedRect(M + pad - 1.5, y, W - 2 * pad + 3, missedH, 1.5, 1.5, "F");
    doc.setFillColor(...AMBER); doc.rect(M + pad - 1.5, y + 1, 1, missedH - 2, "F");
    t.size(pt - 0.5); t.text("What you missed", M + pad + 1.5, y + 1.5 + lh * 0.78, "bold");
    t.size(pt); missed.forEach((l, i) => t.text(l, textX, y + 1.5 + lh * 0.78 + i * lh));
    y += missedH + 2.2;
  }
  for (const p of parts) {
    t.size(pt - 0.5); doc.setTextColor(...TEAL); t.text(p.label, M + pad, y + lh * 0.78, "bold");
    t.size(pt); doc.setTextColor(...INK);
    p.lines.forEach((l, i) => t.text(l, textX, y + lh * 0.78 + i * lh));
    y += p.lines.length * lh + gap;
  }
  if (model.length) {
    doc.setFillColor(...TEAL_SOFT); doc.roundedRect(M + pad - 1.5, y, W - 2 * pad + 3, modelH, 1.5, 1.5, "F");
    t.size(pt - 0.5); doc.setTextColor(...TEAL); t.text("Model answer", M + pad, y + 1.5 + lh * 0.78, "bold");
    t.size(pt); doc.setTextColor(...INK);
    model.forEach((l, i) => t.text(l, textX, y + 1.5 + lh * 0.78 + i * lh));
  }
  return top + h;
}

/** A run of explained questions under their title; returns where they end. */
function explained(doc: JsPDF, list: Fix[], top: number, pt: number, draw: boolean, more = false): number {
  if (!list.length) return top;
  if (draw) { const t = pen(doc); doc.setTextColor(...TEAL); t.size(11.5); t.text(`2  ${explainedTitle(list.length, more)}`, M, top + 3.5, "bold"); doc.setTextColor(...INK); }
  return list.reduce((at, f) => explainCard(doc, f, at, pt, draw) + FIX_GAP, top + 6) - FIX_GAP;
}

/**
 * A student's sheet shows the student's own marks only, never the class average beside them (owner's
 * decision: a comparison to the mean is not feedback, and makes students feel bad). The class report has it.
 *
 * Draws one student's sheet and returns the explained questions that would not fit on it, for the top of
 * the next side (backPage). It is meant to be one side: the explanations are set smaller until they fit.
 * Only a long paper with a long question (a 49-part mock and its six-marker) still does not fit, and then
 * whole explanations move overleaf, in order. No part of an explanation is ever dropped or split to make it fit.
 */
function studentSheet(doc: JsPDF, ctx: Ctx, s: StudentSummary): Fix[] {
  const t = pen(doc);
  measure = (x, pt) => { t.size(pt); return t.width(x); };
  const grade = gradeFor(ctx.grades ?? null, s.total, s.max);
  let y = studentHeading(doc, s.name, "", [ctx.className, ctx.title].filter(Boolean).join(", "));
  y = headlineCards(doc, s, grade != null ? gradeText(grade) : null, y) + 6;
  y = marksByTopic(doc, s, y, true) + 6;

  const pt = FIX_PTS.find((p) => explained(doc, s.fixes, y, p, false) <= PAGE_BOTTOM);
  // Nothing fits them all: as many whole explanations as there is room for stay here, the rest go overleaf.
  let here = s.fixes;
  while (here.length && explained(doc, here, y, pt ?? CARRY_PT, false) > PAGE_BOTTOM) here = here.slice(0, -1);
  explained(doc, here, y, pt ?? CARRY_PT, true);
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

/** Answer boxes on the "Extension questions" side, tallest first: the tallest that keeps the side to one page is used. */
const EXT_BOXES = [24, 20, 17, 14, 12, 10], EXT_PT = 10.5, EXT_COL_GAP = 6;

/** One explained question's extension questions, in a column `w` wide at `x`: a tinted band naming it, then each question over a box to answer in. */
function extensionBlock(doc: JsPDF, b: ExtensionBlock, first: number, x: number, w: number, top: number, box: number, draw: boolean): number {
  const t = pen(doc);
  const lh = lead(EXT_PT), numW = 7;
  let y = top;
  if (draw) {
    const title = `Question ${b.number}${b.stretch ? " (stretch)" : ""}`;
    doc.setFillColor(...TEAL_SOFT); doc.roundedRect(x, y, w, 7, 1.5, 1.5, "F");
    doc.setTextColor(...TEAL); t.size(10.5); t.text(title, x + 3, y + 4.9, "bold");
    const titleW = t.width(title, "bold");
    doc.setTextColor(...MUTED); t.size(9.5); t.text(clip(b.topic, w - titleW - 12, 9.5), x + 3 + titleW + 3, y + 4.9);
    doc.setTextColor(...INK);
  }
  y += 9;
  b.items.forEach((it, i) => {
    t.size(EXT_PT);
    const lines = t.wrap(it.question, w - numW);
    if (draw) {
      doc.setTextColor(...TEAL); t.text(`${first + i}`, x, y + lh * 0.78, "bold"); doc.setTextColor(...INK);
      lines.forEach((l, k) => t.text(l, x + numW, y + lh * 0.78 + k * lh));
      doc.setLineWidth(0.25); doc.setDrawColor(...HAIR); doc.roundedRect(x + numW, y + lines.length * lh + 1, w - numW, box, 1.5, 1.5, "S");
    }
    y += lines.length * lh + 1 + box + 2.5;
  });
  return y - 2.5;
}

/**
 * The second side. First any explained question the front had no room for (studentSheet), then the
 * "Extension questions": under each explained question, new questions on the same idea (extensionPlan),
 * numbered straight through so the answer slip can be matched to them, each with a box to answer in.
 * The blocks run down the page with the tallest answer boxes that fit; where an explanation has taken
 * the top of the side and they would not, the two blocks sit side by side, so the sheet stays one piece
 * of paper. Nothing here is from a student's script.
 */
function backPage(doc: JsPDF, ctx: Ctx, name: string, carried: Fix[], blocks: ExtensionBlock[]) {
  const t = pen(doc);
  doc.addPage("a4", "portrait");
  let y = studentHeading(doc, name, blocks.length && !carried.length ? "3  Extension questions" : "", [ctx.className, ctx.title].filter(Boolean).join(", "));
  if (carried.length) {
    y = explained(doc, carried, y, CARRY_PT, true, true) + 7;
    if (blocks.length) { doc.setTextColor(...TEAL); t.size(11.5); t.text("3  Extension questions", M, y + 3.5, "bold"); doc.setTextColor(...INK); y += 7; }
  }
  if (!blocks.length) return;
  const own = blocks.some((b) => !b.stretch);
  const intro = `${own ? "These questions are explained on this sheet, each with a model answer. Read the explanations again, then answer these new questions on the same ideas." : "These questions stretch the ideas your class found hardest on this paper."} Then swap with a partner and mark each other's with the answer slip.`;
  t.size(10);
  for (const l of t.wrap(intro, W)) { t.text(l, M, y + 3); y += 4.6; }
  y += 3;

  const firsts = blocks.map((_, i) => 1 + blocks.slice(0, i).reduce((n, b) => n + b.items.length, 0));
  const height = (b: ExtensionBlock, w: number, box: number) => extensionBlock(doc, b, 1, M, w, 0, box, false);
  const down = EXT_BOXES.find((x) => y + blocks.reduce((h, b) => h + height(b, W, x) + 5, 0) - 5 <= PAGE_BOTTOM);
  const colW = (W - EXT_COL_GAP) / 2;
  const across = down == null && blocks.length === 2 ? EXT_BOXES.find((x) => y + Math.max(...blocks.map((b) => height(b, colW, x))) <= PAGE_BOTTOM) : undefined;
  if (across != null) { blocks.forEach((b, i) => extensionBlock(doc, b, firsts[i]!, M + i * (colW + EXT_COL_GAP), colW, y, across, true)); return; }
  // Neither way fits: the smallest boxes, and a block that does not fit starts a new page.
  const box = down ?? EXT_BOXES[EXT_BOXES.length - 1]!;
  blocks.forEach((b, i) => {
    if (y + height(b, W, box) > PAGE_BOTTOM) { doc.addPage("a4", "portrait"); y = M + 4; }
    y = extensionBlock(doc, b, firsts[i]!, M, W, y, box, true) + 5;
  });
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
    const carried = studentSheet(d, ctx, summary);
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
