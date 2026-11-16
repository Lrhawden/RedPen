/**
 * Browser-only: the class examiner report as a PDF for the teacher. Import dynamically.
 *
 * Laid out like the concise student sheets (concise.browser.ts), as tables cut from a spreadsheet:
 * the headline figures and two sentences, then the three priorities that would gain most marks, each
 * with what students think, a short lesson action and a check question; then the misconceptions,
 * exam technique and secure questions; then every question on one table. A report written before
 * priorities existed is printed in its original typed form.
 */
import type { jsPDF as JsPDF } from "jspdf";
import { beliefText, statsLine, type ExaminerReport, type Priority } from "./examiner-report";
import { H, INK, M, PAGE_BOTTOM, R, W, heading, newDoc, ragCell, table, type CellIn, type Col, type TableStyle } from "./concise.browser";
import { finish, pen } from "./marked-papers.browser";
import { pct, share } from "./concise";

interface Heading { title: string; className: string; author?: string }

/** Rows drawn one at a time, onto a new page (with the header again) when the next one will not fit. */
function longTable(doc: JsPDF, y: number, cols: Col[], header: CellIn[], rows: CellIn[][], style: TableStyle): number {
  y = table(doc, M, y, cols, [header], style);
  for (const row of rows) {
    if (table(doc, M, y, cols, [row], style, false) > PAGE_BOTTOM) { doc.addPage("a4", "portrait"); y = table(doc, M, M, cols, [header], style); }
    y = table(doc, M, y, cols, [row], style);
  }
  return y;
}

/** A block that must not be split: on a new page when it will not fit where it is. */
function block(doc: JsPDF, y: number, title: string, cols: Col[], rows: CellIn[][], style: TableStyle): number {
  const t = pen(doc);
  if (table(doc, M, y + 6, cols, rows, style, false) > PAGE_BOTTOM) { doc.addPage("a4", "portrait"); y = M; }
  if (title) { t.size(11); doc.setTextColor(...INK); t.text(title, M, y + 4, "bold"); y += 6; }
  return table(doc, M, y, cols, rows, style);
}

function priorityBlock(doc: JsPDF, y: number, p: Priority, rank: number, scripts: number): number {
  const label = { w: 32 }, body = { w: W - 32 };
  const rows: CellIn[][] = [
    [H(`${rank}. ${p.title}`, { span: 2, wrap: true })],
    [{ t: "Questions", bold: true }, { t: `${p.questions.join(", ")}   ·   ${share(p.students, scripts)} students lost marks   ·   ${p.marks_lost} marks lost`, wrap: true }],
    [{ t: "What they think", bold: true }, { t: p.misconception, wrap: true }],
    [{ t: p.minutes ? `Do this (${p.minutes} min)` : "Do this", bold: true }, { t: p.action, wrap: true }],
    ...(p.check_question ? [[{ t: "Then check", bold: true }, { t: `${p.check_question}${p.check_answer ? `\nAnswer: ${p.check_answer}` : ""}`, wrap: true }] as CellIn[]] : []),
  ];
  return block(doc, y, "", [label, body], rows, { pt: 9.5, rowH: 5 }) + 4;
}

export async function examinerReportPdf(report: ExaminerReport, heading_: Heading): Promise<Uint8Array> {
  if (!report.priorities) return legacyPdf(report, heading_);
  const doc = await newDoc("portrait");
  const t = pen(doc);
  const written = new Date(report.written_at).toLocaleDateString("en-GB", { dateStyle: "long" });
  let y = heading(doc, M, M, W, "Examiner report", "", [heading_.className, heading_.title].filter(Boolean).join(", "), `${report.scripts} script${report.scripts === 1 ? "" : "s"} · ${written}`);

  // Headline figures, worked out from the marks.
  const max = report.questions.reduce((n, q) => n + q.max_marks, 0);
  const meanMarks = report.questions.reduce((n, q) => n + (q.stats.mean_pct / 100) * q.max_marks, 0);
  const lost = report.marks_lost ?? 0, inTop = report.priority_marks_lost ?? 0;
  y = table(doc, M, y, [{ w: 30, align: "right" }, { w: 30, align: "right" }, { w: 40, align: "right" }, { w: 80, align: "right" }], [
    [H("Scripts", { align: "right" }), H("Class mean", { align: "right" }), H("Marks lost in all", { align: "right" }), H(`Lost on the ${report.priorities.length === 1 ? "priority" : `${report.priorities.length} priorities`} below`, { align: "right" })],
    [report.scripts, `${pct(meanMarks, max)}%`, lost, { t: `${inTop} of ${lost} (${pct(inTop, lost)}%)`, bold: true, align: "right" }],
  ], { pt: 10, rowH: 5.4 }) + 4;
  if (report.overview) {
    t.size(11);
    for (const line of t.wrap(report.overview, W)) { t.text(line, M, y + 4); y += 5; }
    y += 3;
  }

  if (report.priorities.length) {
    t.size(12); t.text("Where to start: the biggest gains", M, y + 4, "bold"); y += 8;
    report.priorities.forEach((p, i) => { y = priorityBlock(doc, y, p, i + 1, report.scripts); });
  }

  if (report.misconceptions?.length) {
    y = block(doc, y + 2, "Misconceptions", [{ w: 52 }, { w: 52 }, { w: 22 }, { w: 14, align: "right" }, { w: 40 }], [
      [H("Students think"), H("The right idea"), H("Questions"), H("Students", { align: "right" }), H("Typical answer")],
      ...report.misconceptions.map((m): CellIn[] => [{ t: beliefText(m.belief), wrap: true }, { t: m.correct, wrap: true }, { t: m.questions.join(", "), wrap: true }, R(share(m.students, report.scripts)), { t: m.example ? `“${m.example}”` : "", wrap: true }]),
    ], { pt: 9, rowH: 4.8 }) + 6;
  }

  const notes: CellIn[][] = [
    ...(report.exam_technique?.length ? [[{ t: "Exam technique", bold: true }, { t: report.exam_technique.join("\n"), wrap: true }] as CellIn[]] : []),
    ...(report.secure?.length ? [[{ t: "Secure: no need to reteach", bold: true }, { t: report.secure.join(", "), wrap: true }] as CellIn[]] : []),
  ];
  if (notes.length) y = block(doc, y, "", [{ w: 46 }, { w: W - 46 }], notes, { pt: 9.5, rowH: 5 }) + 6;

  // Every question, on its own page or pages.
  doc.addPage("a4", "portrait");
  y = heading(doc, M, M, W, "Question by question", "", [heading_.className, heading_.title].filter(Boolean).join(", "), "");
  longTable(doc, y, [{ w: 15 }, { w: 30 }, { w: 11, align: "right" }, { w: 14, align: "right" }, { w: 16, align: "right" }, { w: 47 }, { w: 47 }],
    [H("Q"), H("Topic"), H("Marks", { align: "right" }), H("Mean", { align: "right" }), H("Full marks", { align: "right" }), H("Main reason marks were lost"), H("What to do")],
    report.questions.map((q): CellIn[] => {
      const full = Math.round((q.stats.full_pct / 100) * q.stats.answered);
      return [{ t: q.number, bold: true }, { t: q.topic ?? "", wrap: true }, q.max_marks, ragCell(`${q.stats.mean_pct}%`, q.stats.mean_pct, { align: "right" }), R(share(full, q.stats.answered)), { t: q.errors, wrap: true }, { t: q.teaching, wrap: true }];
    }), { pt: 8.5, rowH: 4.6 });

  return finish(doc, `${[heading_.className, heading_.title].filter(Boolean).join(" ")} examiner report`.trim(), heading_.author);
}

/** The original typed layout, for a report written before priorities existed. */
async function legacyPdf(report: ExaminerReport, heading_: Heading): Promise<Uint8Array> {
  const { jsPDF } = await import("jspdf");
  const [{ PDF_FONT }, { addPdfFonts }] = await Promise.all([import("./pdf-fonts"), import("./pdf-fonts.browser")]);
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  await addPdfFonts(doc);
  doc.setTextColor(26, 26, 26);
  const LM = 25, LW = 160, BOTTOM = 272;
  let y = 25;
  const para = (text: string, size = 11, style: "normal" | "bold" = "normal", gap = 2) => {
    if (!text.trim()) return;
    doc.setFont(PDF_FONT, style); doc.setFontSize(size);
    const lines = doc.splitTextToSize(text, LW) as string[];
    const lineH = size * 0.42;
    for (const l of lines) {
      if (y + lineH > BOTTOM) { doc.addPage(); y = 25; }
      doc.text(l, LM, y); y += lineH;
    }
    y += gap;
  };
  para("Examiner report", 16, "bold", 1);
  para([heading_.className, heading_.title].filter(Boolean).join(", "), 11, "normal", 1);
  para(`${report.scripts} marked script${report.scripts === 1 ? "" : "s"} · written ${new Date(report.written_at).toLocaleDateString("en-GB", { dateStyle: "long" })}`, 9, "normal", 6);
  para("Overview", 12, "bold");
  para(report.overview, 11, "normal", 6);
  for (const q of report.questions) {
    if (y + 20 > BOTTOM) { doc.addPage(); y = 25; }
    para(`${/^\d/.test(q.number) ? `Question ${q.number}` : q.number} (${q.max_marks} mark${q.max_marks === 1 ? "" : "s"})`, 12, "bold", 1);
    para(statsLine(q.stats), 9, "normal", 2);
    para(q.summary);
    if (q.did_well) para(`Done well: ${q.did_well}`);
    if (q.errors) para(`Common errors: ${q.errors}`);
    if (q.teaching) para(`Teaching point: ${q.teaching}`);
    y += 4;
  }
  if (report.next_steps.length) {
    para("Next steps for this class", 12, "bold");
    report.next_steps.forEach((s, i) => para(`${i + 1}. ${s}`));
  }
  doc.setProperties({ title: `${heading_.className} ${heading_.title} examiner report`.trim(), creator: "Test-Marking", ...(heading_.author ? { author: heading_.author } : {}) });
  return new Uint8Array(doc.output("arraybuffer"));
}
