/** Browser-only: the class examiner report as a plain typed PDF for the teacher. Import dynamically. */
import { statsLine, type ExaminerReport } from "./examiner-report";

export async function examinerReportPdf(report: ExaminerReport, heading: { title: string; className: string; author?: string }): Promise<Uint8Array> {
  const { jsPDF } = await import("jspdf");
  const [{ PDF_FONT }, { addPdfFonts }] = await Promise.all([import("./pdf-fonts"), import("./pdf-fonts.browser")]);
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  await addPdfFonts(doc);
  doc.setTextColor(26, 26, 26);
  const M = 25, W = 160, BOTTOM = 272;
  let y = 25;
  const para = (text: string, size = 11, style: "normal" | "bold" = "normal", gap = 2) => {
    if (!text.trim()) return;
    doc.setFont(PDF_FONT, style); doc.setFontSize(size);
    const lines = doc.splitTextToSize(text, W) as string[];
    const lineH = size * 0.42;
    for (const l of lines) {
      if (y + lineH > BOTTOM) { doc.addPage(); y = 25; }
      doc.text(l, M, y); y += lineH;
    }
    y += gap;
  };
  para("Examiner report", 16, "bold", 1);
  para([heading.className, heading.title].filter(Boolean).join(", "), 11, "normal", 1);
  para(`${report.scripts} marked script${report.scripts === 1 ? "" : "s"} · written ${new Date(report.written_at).toLocaleDateString("en-GB", { dateStyle: "long" })}`, 9, "normal", 6);
  para("Overview", 12, "bold");
  para(report.overview, 11, "normal", 6);
  for (const q of report.questions) {
    // Keep a question's heading with the start of its text.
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
  doc.setProperties({ title: `${heading.className} ${heading.title} examiner report`.trim(), creator: "Test-Marking", ...(heading.author ? { author: heading.author } : {}) });
  return new Uint8Array(doc.output("arraybuffer"));
}
