/**
 * Browser-only: marked papers PDF with a Unicode font. One block per question, never split, except an
 * extended answer, which is shown at full width and may continue on the next page (marked-papers-layout.ts).
 */
import type { jsPDF as JsPDF } from "jspdf";
import { supabase } from "@/integrations/supabase/client";
import { effectiveMark, examMark } from "./analysis";
import { BOTTOM, CONTENT_W as W, CROP_MAX_H, CROP_W, EXTENDED_MAX_H, MARGIN as M, MARK_W, PAGE_H, fitImage, flowPieces, isExtendedAnswer, needsNewPage } from "./marked-papers-layout";
import { PDF_FONT } from "./pdf-fonts";
import { addPdfFonts } from "./pdf-fonts.browser";

export interface PaperOptions { feedbackOnly: boolean; attachOriginals: boolean }
interface Q { id: string; number: string; max_marks: number; question_text: string; type?: string | null }
interface Ctx { title: string; className: string; rigour: string; questions: Q[]; maxMarks: number }
interface StudentScript {
  name: string;
  answers: { question_id: string; transcription: string; reading_status: string; marks: number | null; exam_marks: number | null; teacher_marks: number | null; feedback: string; keyword: string }[];
  crops: { question_id: string; region_index: number | null; path: string }[];
  pages: string[];
  www: string; ebi: string;
}

const LINE_H = 4.6;
async function newDoc(): Promise<JsPDF> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  await addPdfFonts(doc);
  return doc;
}

interface Img { data: Uint8Array; w: number; h: number; fmt: "JPEG" | "PNG" }
async function loadImg(bucket: string, path: string): Promise<Img | null> {
  const { data } = await supabase.storage.from(bucket).download(path);
  if (!data) return null;
  const bmp = await createImageBitmap(data);
  const img = { data: new Uint8Array(await data.arrayBuffer()), w: bmp.width, h: bmp.height, fmt: (data.type.includes("png") ? "PNG" : "JPEG") as "PNG" | "JPEG" };
  bmp.close();
  return img;
}

const GREEN: [number, number, number] = [225, 241, 228], AMBER: [number, number, number] = [252, 239, 214], RED: [number, number, number] = [250, 224, 222], GREY: [number, number, number] = [110, 110, 110], INK: [number, number, number] = [30, 34, 40];

function box(doc: JsPDF, x: number, y: number, w: number, title: string, body: string, fill: [number, number, number]) {
  doc.setFontSize(9); const lines = doc.splitTextToSize(body || "—", w - 6) as string[];
  const h = 10 + lines.length * 4.2;
  doc.setFillColor(...fill); doc.roundedRect(x, y, w, h, 2, 2, "F");
  doc.setTextColor(...INK); doc.setFont(PDF_FONT, "bold"); doc.setFontSize(10); doc.text(title, x + 3, y + 6);
  doc.setFont(PDF_FONT, "normal"); doc.setFontSize(9); doc.text(lines, x + 3, y + 11);
  return h;
}

async function renderStudent(doc: JsPDF, ctx: Ctx, s: StudentScript, opt: PaperOptions, first: boolean) {
  if (!first) doc.addPage();
  let y = M;
  doc.setTextColor(...INK); doc.setFont(PDF_FONT, "bold"); doc.setFontSize(18); doc.text(s.name, M, y + 6);
  doc.setFont(PDF_FONT, "normal"); doc.setFontSize(10); doc.setTextColor(...GREY); doc.text(`${ctx.className} · ${ctx.title}`, M, y + 12);
  if (!opt.feedbackOnly) {
    const unresolved = s.answers.some((a) => a.reading_status === "not_found" && a.teacher_marks == null);
    if (unresolved) {
      doc.setTextColor(...GREY); doc.setFont(PDF_FONT, "bold"); doc.setFontSize(11); doc.text("Teacher review needed", M + W, y + 7, { align: "right" });
    } else {
      const total = s.answers.reduce((n, a) => n + effectiveMark(a), 0);
      const exam = s.answers.reduce((n, a) => n + examMark(a, ctx.rigour), 0);
      doc.setTextColor(...INK); doc.setFont(PDF_FONT, "bold"); doc.setFontSize(22);
      doc.text(`${total} / ${ctx.maxMarks}`, M + W, y + 7, { align: "right" });
      doc.setFont(PDF_FONT, "normal"); doc.setFontSize(10);
      doc.text(`${ctx.maxMarks ? Math.round((total / ctx.maxMarks) * 100) : 0}%`, M + W, y + 12, { align: "right" });
      if (ctx.rigour !== "exam") { doc.setTextColor(...GREY); doc.text(`Exam standard: ${exam} / ${ctx.maxMarks}`, M + W, y + 17, { align: "right" }); }
    }
  }
  y += 22;
  const half = (W - 4) / 2;
  const h = Math.max(box(doc, M, y, half, "What went well", s.www, GREEN), box(doc, M + half + 4, y, half, "Even better if", s.ebi, AMBER));
  y += h + 8;

  for (const q of ctx.questions) {
    const a = s.answers.find((x) => x.question_id === q.id);
    if (!a) continue;
    const imgs = (await Promise.all(s.crops.filter((c) => c.question_id === q.id).sort((x, z) => (x.region_index ?? 0) - (z.region_index ?? 0)).map((c) => loadImg("crops", c.path)))).filter((i): i is Img => !!i);
    doc.setFontSize(8); const qLines = (doc.splitTextToSize(`${q.number}  ${q.question_text}`.trim(), CROP_W) as string[]).slice(0, 3);
    const notFound = a.reading_status === "not_found" && a.teacher_marks == null;
    const extended = isExtendedAnswer(q);
    // An extended answer has the whole width; a short one leaves room for the mark box beside it.
    const answerW = extended ? W : CROP_W;
    doc.setFontSize(10); const tLines = notFound ? (doc.splitTextToSize("Answer not found — teacher check required", answerW) as string[]) : imgs.length ? [] : (doc.splitTextToSize(a.transcription || "(no answer)", answerW) as string[]);
    const fbText = a.feedback.trim(); const kw = a.keyword.trim();
    doc.setFontSize(9); const fbLines = fbText ? (doc.splitTextToSize(fbText, W - 6) as string[]) : [];
    const kwLines = kw ? (doc.splitTextToSize(kw, W - 6) as string[]) : [];
    const sizes = imgs.map((i) => fitImage(i.w, i.h, answerW, extended ? EXTENDED_MAX_H : CROP_MAX_H));
    const fbH = fbLines.length || kwLines.length ? 6 + (fbLines.length + kwLines.length) * 4.2 : 0;
    const showMark = !opt.feedbackOnly && !notFound;
    const markBox = (top: number) => {
      const m = effectiveMark(a);
      doc.setFillColor(...(m >= q.max_marks ? GREEN : m === 0 ? RED : AMBER)); doc.roundedRect(M + W - MARK_W, top, MARK_W, 14, 2, 2, "F");
      doc.setTextColor(...INK); doc.setFont(PDF_FONT, "bold"); doc.setFontSize(13); doc.text(`${m} / ${q.max_marks}`, M + W - MARK_W / 2, top + 9, { align: "center" });
    };
    const questionText = () => { doc.setFont(PDF_FONT, "normal"); doc.setFontSize(8); doc.setTextColor(...GREY); doc.text(qLines, M, y + 3); };

    if (extended) {
      // The mark box sits beside the question text, so the answer below can use the full width.
      const headH = Math.max(qLines.length * 3.6 + 2, showMark ? 16 : 0);
      const pieces = [...sizes.map((z) => z.h + 2), ...tLines.map(() => LINE_H)];
      // The heading stays with the first piece of the answer; the rest continues onto the next page as needed.
      if (needsNewPage(y, headH + (pieces[0] ?? 0))) { doc.addPage(); y = M; }
      questionText();
      if (showMark) markBox(y);
      y += headH;
      const { placed, end } = flowPieces(pieces, y);
      doc.setFont(PDF_FONT, "normal"); doc.setFontSize(10); doc.setTextColor(...INK);
      for (const [i, p] of placed.entries()) {
        if (p.newPage) doc.addPage();
        const im = imgs[i];
        if (im) { const z = sizes[i]!; doc.addImage(im.data, im.fmt, M, p.y, z.w, z.h, undefined, "NONE"); }
        else doc.text(tLines[i - imgs.length]!, M, p.y + 4);
      }
      y = end + (tLines.length ? 2 : 0);
      if (fbH && needsNewPage(y, fbH + 2)) { doc.addPage(); y = M; }
    } else {
      const answerH = (imgs.length ? sizes.reduce((n, z) => n + z.h + 2, 0) : 0) + (imgs.length && !tLines.length ? 0 : tLines.length * LINE_H + 2);
      const blockH = qLines.length * 3.6 + 2 + Math.max(answerH, opt.feedbackOnly ? 0 : 14) + (fbH ? fbH + 2 : 0) + 6;
      if (needsNewPage(y, blockH)) { doc.addPage(); y = M; }

      questionText(); y += qLines.length * 3.6 + 2;
      const top = y;
      if (imgs.length) for (const [i, im] of imgs.entries()) { const z = sizes[i]!; doc.addImage(im.data, im.fmt, M, y, z.w, z.h, undefined, "NONE"); y += z.h + 2; }
      if (tLines.length) { doc.setFontSize(10); doc.setTextColor(...INK); doc.text(tLines, M, y + 4); y += tLines.length * LINE_H + 2; }
      if (showMark) { markBox(top); y = Math.max(y, top + 14); }
    }
    if (fbH) {
      y += 1;
      doc.setFillColor(...AMBER); doc.roundedRect(M, y, W, fbH, 2, 2, "F");
      doc.setTextColor(...INK); doc.setFont(PDF_FONT, "normal"); doc.setFontSize(9); doc.text(fbLines, M + 3, y + 5);
      if (kwLines.length) { doc.setFont(PDF_FONT, "bold"); doc.text(kwLines, M + 3, y + 5 + fbLines.length * 4.2); }
      y += fbH + 1;
    }
    doc.setDrawColor(220, 220, 220); doc.line(M, y + 2, M + W, y + 2); y += 5;
  }

  if (opt.attachOriginals) for (const p of s.pages) {
    const im = await loadImg("scans", p); if (!im) continue;
    doc.addPage();
    let w = W, h = (im.h / im.w) * w; if (h > PAGE_H - 2 * M) { h = PAGE_H - 2 * M; w = (im.w / im.h) * h; }
    doc.addImage(im.data, im.fmt, M + (W - w) / 2, M, w, h, undefined, "NONE");
  }
}

/** Loads everything needed for the marked papers. */
export async function loadScripts(assessmentId: string, students: { id: string; first_name: string; last_name: string }[]) {
  const { data: scripts } = await supabase.from("scripts").select("id, student_id, status, answers(question_id, transcription, reading_status, marks, exam_marks, teacher_marks, feedback, keyword), answer_crops(question_id, region_index, image_path), script_pages(image_path, template_page_number, created_at), script_feedback(www, ebi)").eq("assessment_id", assessmentId).in("status", ["marked", "reviewed"]);
  return (scripts ?? []).map((s) => {
    const st = students.find((x) => x.id === s.student_id);
    const fb = (Array.isArray(s.script_feedback) ? s.script_feedback[0] : s.script_feedback) as { www: string; ebi: string } | null;
    return {
      name: st ? `${st.first_name} ${st.last_name}` : "Unknown student",
      answers: s.answers,
      crops: s.answer_crops.filter((c) => c.image_path).map((c) => ({ question_id: c.question_id, region_index: c.region_index, path: c.image_path! })),
      pages: [...s.script_pages].sort((x, z) => (x.template_page_number ?? 0) - (z.template_page_number ?? 0) || x.created_at.localeCompare(z.created_at)).map((p) => p.image_path).filter((p): p is string => !!p),
      www: fb?.www ?? "", ebi: fb?.ebi ?? "",
    } satisfies StudentScript;
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export async function markedPapers(ctx: Ctx, scripts: StudentScript[], opt: PaperOptions, perStudent: boolean, onProgress?: (n: number) => void) {
  if (!perStudent) {
    const doc = await newDoc();
    for (const [i, s] of scripts.entries()) { await renderStudent(doc, ctx, s, opt, i === 0); onProgress?.(i + 1); }
    return { combined: new Uint8Array(doc.output("arraybuffer")), perStudent: [] };
  }
  const files: { name: string; bytes: Uint8Array }[] = [];
  for (const [i, s] of scripts.entries()) {
    const doc = await newDoc(); await renderStudent(doc, ctx, s, opt, true);
    files.push({ name: `${s.name.replace(/[^\w\- ]+/g, "")}.pdf`, bytes: new Uint8Array(doc.output("arraybuffer")) });
    onProgress?.(i + 1);
  }
  return { combined: null, perStudent: files };
}
