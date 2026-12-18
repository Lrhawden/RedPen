/**
 * Browser-only: the class cover sheet as a PDF (cover-sheet.ts). Import dynamically.
 * One side for the class: each key takeaway as a card, what the students do not know in a red box beside
 * what to do about it in a green one (as the class report shows them on screen), and the teacher's
 * decision beneath, with a place to tick it off and date it once it has been done.
 */
import type { jsPDF as JsPDF } from "jspdf";
import { finish, pen } from "./marked-papers.browser";
import { INK, M, PAGE_BOTTOM, W, newDoc, HAIR, MUTED, TEAL, TEAL_SOFT, lead, studentHeading } from "./concise.browser";
import type { CoverTakeaway } from "./cover-sheet";

type RGB = [number, number, number];
const RED_SOFT: RGB = [253, 231, 231], RED: RGB = [150, 30, 30], GREEN_SOFT: RGB = [224, 243, 228], GREEN: RGB = [0, 90, 30];

export interface CoverCtx { title: string; className: string; author?: string; scripts: number; meanPct: number; date: string }

function takeawayCard(doc: JsPDF, k: CoverTakeaway, n: number, top: number, pt: number, draw: boolean): number {
  const t = pen(doc);
  const pad = 3.5, gap = 4, boxW = (W - 2 * pad - gap) / 2, lh = lead(pt);
  t.size(pt);
  const left = t.wrap(k.dontKnow, boxW - 5), right = t.wrap(k.todo, boxW - 5);
  const boxH = Math.max(left.length, right.length) * lh + lh + 4;
  t.size(pt + 0.5);
  const decision = t.wrap(k.decision || "No decision recorded", W - 2 * pad - 58, "bold");
  const bandH = decision.length * lead(pt + 0.5) + 3.4;
  t.size(12);
  const title = t.wrap(k.title, W - 2 * pad - 11, "bold");
  const headH = title.length * 5.2 + 8;
  const h = headH + boxH + 2.5 + bandH + pad;
  if (!draw) return top + h;

  doc.setLineWidth(0.3); doc.setDrawColor(...HAIR); doc.roundedRect(M, top, W, h, 2, 2, "S");
  doc.setFillColor(...TEAL); doc.circle(M + pad + 3, top + 5.6, 3, "F");
  doc.setTextColor(255, 255, 255); t.size(10.5); t.text(String(n), M + pad + 3 - t.width(String(n), "bold") / 2, top + 6.9, "bold");
  doc.setTextColor(...TEAL); t.size(12); title.forEach((l, i) => t.text(l, M + pad + 9, top + 7 + i * 5.2, "bold"));
  doc.setTextColor(...MUTED); t.size(9);
  const facts = [`Q${k.questions.join(", ")}`, `${k.students} student${k.students === 1 ? "" : "s"} lost marks`, `${k.marksLost} mark${k.marksLost === 1 ? "" : "s"} lost`, ...(k.minutes ? [`about ${k.minutes} minutes`] : [])].join("   ·   ");
  t.text(facts, M + pad + 9, top + 7 + title.length * 5.2 - 0.6);
  let y = top + headH;
  const box = (x: number, fill: RGB, color: RGB, label: string, lines: string[]) => {
    doc.setFillColor(...fill); doc.roundedRect(x, y, boxW, boxH, 1.5, 1.5, "F");
    doc.setTextColor(...color); t.size(pt - 0.5); t.text(label, x + 2.5, y + 1.6 + lh * 0.78, "bold");
    doc.setTextColor(...INK); t.size(pt); lines.forEach((l, i) => t.text(l, x + 2.5, y + 1.6 + lh * 0.78 + (i + 1) * lh));
  };
  box(M + pad, RED_SOFT, RED, "What students don't know", left);
  box(M + pad + boxW + gap, GREEN_SOFT, GREEN, "What to do about it", right);
  y += boxH + 2.5;
  doc.setFillColor(...TEAL_SOFT); doc.roundedRect(M + pad, y, W - 2 * pad, bandH, 1.5, 1.5, "F");
  const base = y + 1.7 + lead(pt + 0.5) * 0.78;
  doc.setTextColor(...TEAL); t.size(pt - 0.5); t.text("My decision", M + pad + 2.5, base, "bold");
  doc.setTextColor(...(k.decision ? INK : MUTED)); t.size(pt + 0.5);
  decision.forEach((l, i) => t.text(l, M + pad + 24, base + i * lead(pt + 0.5), k.decision ? "bold" : "normal"));
  // Ticked and dated by hand once it has been done: the sheet is the record a head of department sees.
  doc.setTextColor(...MUTED); t.size(9); t.text("Done", M + W - pad - 31, base);
  doc.setLineWidth(0.3); doc.setDrawColor(...MUTED); doc.roundedRect(M + W - pad - 23, base - 3.1, 3.6, 3.6, 0.6, 0.6, "S");
  t.text("Date", M + W - pad - 17, base); doc.setLineWidth(0.2); doc.line(M + W - pad - 10, base + 0.4, M + W - pad - 1.5, base + 0.4);
  doc.setTextColor(...INK);
  return top + h;
}

/** The cover sheet for one class: who and what, then a card for each takeaway with the teacher's decision. */
export async function coverSheet(ctx: CoverCtx, takeaways: CoverTakeaway[]): Promise<Uint8Array> {
  const doc = await newDoc("portrait");
  const t = pen(doc);
  let y = studentHeading(doc, [ctx.className, ctx.title].filter(Boolean).join(", "), "Cover sheet", [ctx.author, ctx.date].filter(Boolean).join(" · "));
  t.size(10.5);
  const intro = `${ctx.scripts} script${ctx.scripts === 1 ? "" : "s"} marked, class mean ${ctx.meanPct}%. These are the key takeaways from this test and what I will do about each with this class.`;
  for (const l of t.wrap(intro, W)) { t.text(l, M, y + 3); y += 4.8; }
  y += 3;
  const pt = [10, 9.5, 9, 8.5].find((p) => takeaways.reduce((at, k, i) => takeawayCard(doc, k, i + 1, at, p, false) + 4, y) - 4 <= PAGE_BOTTOM) ?? 8.5;
  takeaways.forEach((k, i) => {
    if (takeawayCard(doc, k, i + 1, y, pt, false) > PAGE_BOTTOM) { doc.addPage("a4", "portrait"); y = M + 4; }
    y = takeawayCard(doc, k, i + 1, y, pt, true) + 4;
  });
  return finish(doc, `${[ctx.className, ctx.title].filter(Boolean).join(" ")} cover sheet`.trim(), ctx.author);
}
