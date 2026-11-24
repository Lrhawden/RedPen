/**
 * Browser-only: marked papers PDF. Each student's sheet is laid out like a typed document: black
 * text in one font, 25 mm margins, no coloured panels or rules. One block per question, never
 * split, except an extended answer, which may continue on the next page (marked-papers-layout.ts).
 */
import type { jsPDF as JsPDF } from "jspdf";
import { supabase } from "@/integrations/supabase/client";
import { effectiveMark } from "./analysis";
import { ANSWER_INDENT, BASELINE, BODY_PT, CONTENT_W as W, CROP_MAX_H, EXTENDED_MAX_H, FOOTER_PT, FOOTER_Y, IMAGE_GAP, LINE_H, MARGIN as M, NAME_PT, ORIGINAL_MARGIN, PAGE_H, PARA_GAP, QUESTION_GAP, TOP, EBI_TARGET, WRITING_LINE_H, actOnFeedbackRows, dottedLine, fitHandwriting, fitImage, flowGroups, handwritingLineHeight, isExtendedAnswer, keywordLine, printedQuestionText, questionGroups, rowInk } from "./marked-papers-layout";
import { PAPER_FONT, PDF_FONT } from "./pdf-fonts";
import { addPaperFonts } from "./pdf-fonts.browser";
import { fontRuns, setPdfProducer, wrapText } from "./pdf-text";
import { breakdownLines, feedbackParts } from "./feedback-tailoring";
import { gradeFor, gradeText, type GradeScale } from "./grades";

export interface PaperOptions { feedbackOnly: boolean; attachOriginals: boolean }
interface Q { id: string; number: string; max_marks: number; question_text: string; type?: string | null; breakdown?: unknown }
/** feedbackParts: the parts the teacher ticked for this assessment (feedback-tailoring.ts); grades: the paper's grade boundaries (grades.ts). */
interface Ctx { title: string; className: string; questions: Q[]; maxMarks: number; author?: string; feedbackParts?: string[]; grades?: GradeScale | null }
interface StudentScript {
  name: string;
  answers: { question_id: string; transcription: string; reading_status: string; marks: number | null; exam_marks: number | null; teacher_marks: number | null; feedback: string; keyword: string; feedback_selected?: boolean; retry?: string; retry_answer?: string }[];
  crops: { question_id: string; region_index: number | null; path: string }[];
  pages: string[];
  www: string; ebi: string;
}

const PAGE_W = 210;
const INK: [number, number, number] = [26, 26, 26];
const APP_NAME = "Test-Marking";
// The PDF producer field only has room for the 11 characters of "jsPDF x.y.z", so it gets the name without the hyphen.
const PRODUCER_NAME = "TestMarking";

async function newDoc(): Promise<JsPDF> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  await addPaperFonts(doc);
  doc.setTextColor(...INK);
  return doc;
}

/** linePx: the height of a typical line of handwriting in the image, in its own pixels (null if none found). */
interface Img { data: Uint8Array; w: number; h: number; fmt: "JPEG" | "PNG"; linePx: number | null }
async function loadImg(bucket: string, path: string, measure = false): Promise<Img | null> {
  const { data } = await supabase.storage.from(bucket).download(path);
  if (!data) return null;
  const bmp = await createImageBitmap(data);
  const img = { data: new Uint8Array(await data.arrayBuffer()), w: bmp.width, h: bmp.height, fmt: (data.type.includes("png") ? "PNG" : "JPEG") as "PNG" | "JPEG", linePx: measure ? measureLines(bmp) : null };
  bmp.close();
  return img;
}

/** Measures handwriting on a copy at most 600 pixels wide, then scales the answer back to the image's own pixels. */
function measureLines(bmp: ImageBitmap): number | null {
  try {
    const k = Math.min(1, 600 / bmp.width);
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    const c = new OffscreenCanvas(w, h);
    const g = c.getContext("2d", { willReadFrequently: true });
    if (!g) return null;
    g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
    g.drawImage(bmp, 0, 0, w, h);
    const line = handwritingLineHeight(rowInk(g.getImageData(0, 0, w, h).data, w, h));
    return line == null ? null : line / k;
  } catch { return null; }
}

type Style = "normal" | "bold";
type CodeMap = Record<number, number>;
/** Measures, wraps and draws text in the paper font, with the fallback font for symbols it lacks (pdf-text.ts). */
export function pen(doc: JsPDF) {
  const maps: Partial<Record<Style, CodeMap>> = {};
  const runs = (text: string, style: Style) => {
    const map = (maps[style] ??= (doc.setFont(PAPER_FONT, style).getFont() as unknown as { metadata?: { cmap?: { unicode?: { codeMap?: CodeMap } } } }).metadata?.cmap?.unicode?.codeMap ?? {});
    return fontRuns(text, (ch) => !!map[ch.codePointAt(0)!]);
  };
  const width = (text: string, style: Style = "normal") => runs(text, style).reduce((n, r) => { doc.setFont(r.main ? PAPER_FONT : PDF_FONT, style); return n + doc.getTextWidth(r.text); }, 0);
  return {
    width,
    size: (pt: number) => { doc.setFontSize(pt); },
    wrap: (text: string, maxW: number, style: Style = "normal") => wrapText(text, maxW, (x) => width(x, style)),
    text: (text: string, x: number, y: number, style: Style = "normal", align: "left" | "right" = "left") => {
      let at = align === "right" ? x - width(text, style) : x;
      for (const r of runs(text, style)) { doc.setFont(r.main ? PAPER_FONT : PDF_FONT, style); doc.text(r.text, at, y); at += doc.getTextWidth(r.text); }
    },
  };
}

interface Piece { h: number; draw: (top: number) => void }

async function renderStudent(doc: JsPDF, ctx: Ctx, s: StudentScript, opt: PaperOptions, first: boolean) {
  if (!first) doc.addPage();
  const firstPage = doc.getNumberOfPages();
  const t = pen(doc);
  let y = TOP;

  // The name, with the mark opposite it as on the front of a marked test.
  const unresolved = s.answers.some((a) => a.reading_status === "not_found" && a.teacher_marks == null);
  const notes: string[] = [];
  t.size(NAME_PT);
  t.text(s.name, M, y + 6, "bold");
  if (!opt.feedbackOnly && unresolved) notes.push("Teacher review needed");
  if (!opt.feedbackOnly && !unresolved) {
    const total = s.answers.reduce((n, a) => n + effectiveMark(a), 0);
    t.text(`${total} / ${ctx.maxMarks}`, M + W, y + 6, "bold", "right");
    notes.push(`${ctx.maxMarks ? Math.round((total / ctx.maxMarks) * 100) : 0}%`);
    const grade = gradeFor(ctx.grades ?? null, total, ctx.maxMarks);
    if (grade != null) notes.push(gradeText(grade));
  }
  y += 9;
  t.size(BODY_PT);
  const sub = t.wrap([ctx.className, ctx.title].filter(Boolean).join(", "), W - 60);
  for (const [i, l] of sub.entries()) t.text(l, M, y + i * LINE_H + BASELINE);
  for (const [i, l] of notes.entries()) t.text(l, M + W, y + i * LINE_H + BASELINE, unresolved ? "bold" : "normal", "right");
  y += Math.max(sub.length, notes.length) * LINE_H + QUESTION_GAP;

  for (const [title, body] of [["What went well", s.www], ["Even better if", s.ebi]] as const) {
    const lines = body.split("\n").flatMap((point) => t.wrap(point, W));
    if (!lines.length) continue;
    t.text(title, M, y + BASELINE, "bold"); y += LINE_H;
    for (const l of lines) { t.text(l, M, y + BASELINE); y += LINE_H; }
    y += QUESTION_GAP / 2;
  }
  y = actOnFeedback(doc, t, ctx, s, y);
  y += QUESTION_GAP / 2;

  for (const q of ctx.questions) {
    const a = s.answers.find((x) => x.question_id === q.id);
    if (!a) continue;
    const imgs = (await Promise.all(s.crops.filter((c) => c.question_id === q.id).sort((x, z) => (x.region_index ?? 0) - (z.region_index ?? 0)).map((c) => loadImg("crops", c.path, true)))).filter((i): i is Img => !!i);
    const notFound = a.reading_status === "not_found" && a.teacher_marks == null;
    const extended = isExtendedAnswer(q);
    const showMark = !opt.feedbackOnly && !notFound;
    const qLines = t.wrap(printedQuestionText(q.question_text), W).slice(0, 3);
    // Each answer is scaled so its handwriting is about the size of the typed feedback beneath it.
    const sizes = imgs.map((i) => fitHandwriting(i.w, i.h, i.linePx, W, extended ? EXTENDED_MAX_H : CROP_MAX_H));
    // With no image of the answer, the reading of it is printed, indented to set it apart from the feedback.
    const typed = a.transcription.trim();
    const answerText = notFound ? "Answer not found. Your teacher needs to check this question." : imgs.length ? "" : typed || "No answer written.";
    const indent = !notFound && !imgs.length && typed ? ANSWER_INDENT : 0;
    const answerLines = t.wrap(answerText, W - indent);
    // The paper's breakdown is printed only under the questions chosen for this student's feedback.
    // A retry written for this student is printed in "Act on your feedback", so the paper's practice question is not printed as well.
    const parts = feedbackParts(ctx.feedbackParts).filter((p) => p !== "practice" || !a.retry?.trim());
    const extra = a.feedback_selected ? breakdownLines(q.breakdown, parts) : [];
    const fbLines = [a.feedback.trim(), keywordLine(a.keyword), ...extra].flatMap((p) => t.wrap(p, W));
    const fbGap = answerLines.length ? PARA_GAP : 0;

    const head: Piece = { h: (1 + qLines.length) * LINE_H + PARA_GAP, draw: (top) => {
      t.text(/^\d/.test(q.number) ? `Question ${q.number}` : q.number, M, top + BASELINE, "bold");
      if (showMark) t.text(`${effectiveMark(a)} / ${q.max_marks}`, M + W, top + BASELINE, "bold", "right");
      for (const [i, l] of qLines.entries()) t.text(l, M, top + (i + 1) * LINE_H + BASELINE);
    } };
    const answer: Piece[] = [
      ...imgs.map((im, i) => ({ h: sizes[i]!.h + IMAGE_GAP, draw: (top: number) => { doc.addImage(im.data, im.fmt, M, top, sizes[i]!.w, sizes[i]!.h, undefined, "NONE"); } })),
      ...answerLines.map((l) => ({ h: LINE_H, draw: (top: number) => t.text(l, M + indent, top + BASELINE) })),
    ];
    const feedback: Piece = { h: fbLines.length ? fbLines.length * LINE_H + fbGap : 0, draw: (top) => {
      for (const [i, l] of fbLines.entries()) t.text(l, M, top + fbGap + i * LINE_H + BASELINE);
    } };

    const pieces = [head, ...answer, ...(feedback.h ? [feedback] : [])];
    const { placed, end } = flowGroups(questionGroups(head.h, answer.map((p) => p.h), feedback.h, extended), y);
    for (const [i, p] of placed.entries()) { if (p.newPage) doc.addPage(); pieces[i]!.draw(p.y); }
    y = end + QUESTION_GAP;
  }

  if (opt.attachOriginals) for (const p of s.pages) {
    const im = await loadImg("scans", p); if (!im) continue;
    doc.addPage();
    const z = fitImage(im.w, im.h, PAGE_W - 2 * ORIGINAL_MARGIN, PAGE_H - 2 * ORIGINAL_MARGIN);
    doc.addImage(im.data, im.fmt, (PAGE_W - z.w) / 2, ORIGINAL_MARGIN, z.w, z.h, undefined, "NONE");
  }

  // Sheets get separated once they are handed out, so each page of a longer one says whose it is.
  const lastPage = doc.getNumberOfPages(), count = lastPage - firstPage + 1;
  if (count > 1) {
    t.size(FOOTER_PT);
    const who = t.wrap([s.name, ctx.className, ctx.title].filter(Boolean).join(", "), W - 30)[0] ?? "";
    for (let p = firstPage; p <= lastPage; p++) {
      doc.setPage(p);
      t.text(who, M, FOOTER_Y);
      t.text(`Page ${p - firstPage + 1} of ${count}`, M + W, FOOTER_Y, "normal", "right");
    }
    doc.setPage(lastPage);
  }
}

/**
 * The "Act on your feedback" block (marked-papers-layout.ts): the student's retry questions with dotted
 * lines to answer on, then a line for their own target. Kept whole on one page. Returns the new y.
 */
function actOnFeedback(doc: JsPDF, t: ReturnType<typeof pen>, ctx: Ctx, s: StudentScript, y: number): number {
  const retries = ctx.questions.flatMap((q) => {
    const a = s.answers.find((x) => x.question_id === q.id);
    return a?.retry?.trim() ? [{ number: q.number, text: a.retry, type: q.type }] : [];
  });
  const rows = actOnFeedbackRows(retries, !!s.ebi.trim());
  if (!rows.length) return y;
  const dots = dottedLine(W, t.width(". "));
  const pieces = rows.map((r) => {
    if (r.kind === "line") return { h: WRITING_LINE_H, draw: (top: number) => t.text(dots, M, top + WRITING_LINE_H - 1.5) };
    const lines = t.wrap(r.text, W);
    const style = r.kind === "heading" || r.text === EBI_TARGET ? "bold" as const : "normal" as const;
    return { h: lines.length * LINE_H, draw: (top: number) => { for (const [i, l] of lines.entries()) t.text(l, M, top + i * LINE_H + BASELINE, style); } };
  });
  const { placed, end } = flowGroups([pieces.map((p) => p.h)], y);
  for (const [i, p] of placed.entries()) { if (p.newPage) doc.addPage(); pieces[i]!.draw(p.y); }
  return end + QUESTION_GAP / 2;
}

/**
 * For the teacher: each student's retry questions with their answers, by name, for quick checking
 * once students have tried them. Laid out like the marked papers. Null when no student has a retry.
 */
export async function retryAnswers(ctx: Ctx, scripts: StudentScript[]): Promise<Uint8Array | null> {
  const withRetries = scripts.map((s) => ({ s, rows: ctx.questions.flatMap((q) => {
    const a = s.answers.find((x) => x.question_id === q.id);
    return a?.retry?.trim() ? [{ q, retry: a.retry.trim(), answer: a.retry_answer?.trim() || "No answer was written." }] : [];
  }) })).filter((x) => x.rows.length);
  if (!withRetries.length) return null;
  const doc = await newDoc();
  const t = pen(doc);
  const paper = [ctx.className, ctx.title].filter(Boolean).join(", ");
  t.size(NAME_PT);
  t.text("Retry answers", M, TOP + 6, "bold");
  t.size(BODY_PT);
  const sub = t.wrap(paper, W);
  for (const [i, l] of sub.entries()) t.text(l, M, TOP + 9 + i * LINE_H + BASELINE);
  let y = TOP + 9 + sub.length * LINE_H + QUESTION_GAP;
  for (const { s, rows } of withRetries) {
    const lines: { text: string; bold: boolean; indent: number }[] = [{ text: s.name, bold: true, indent: 0 }];
    for (const r of rows) {
      lines.push(...t.wrap(`${/^\d/.test(r.q.number) ? `Question ${r.q.number}` : r.q.number}: ${r.retry}`, W).map((text) => ({ text, bold: false, indent: 0 })));
      // The answer is indented under its question, as a typed-up answer is on the marked papers.
      lines.push(...t.wrap(`Answer: ${r.answer}`, W - ANSWER_INDENT).map((text) => ({ text, bold: false, indent: ANSWER_INDENT })));
    }
    const { placed, end } = flowGroups([[lines.length * LINE_H]], y);
    if (placed[0]!.newPage) doc.addPage();
    for (const [i, l] of lines.entries()) t.text(l.text, M + l.indent, placed[0]!.y + i * LINE_H + BASELINE, l.bold ? "bold" : "normal");
    y = end + QUESTION_GAP;
  }
  return finish(doc, `${paper} retry answers`.trim(), ctx.author);
}

/** The teacher's name, for the file's author field. Empty if it cannot be read. */
export async function loadAuthor(): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return "";
  const { data } = await supabase.from("profiles").select("full_name").eq("id", session.user.id).maybeSingle();
  return data?.full_name?.trim() ?? "";
}

/** Sets the details shown under File, Info and returns the finished file. */
export function finish(doc: JsPDF, title: string, author: string | undefined): Uint8Array {
  doc.setProperties({ title, creator: APP_NAME, ...(author ? { author } : {}) });
  return setPdfProducer(new Uint8Array(doc.output("arraybuffer")), PRODUCER_NAME);
}

/** Loads everything needed for the marked papers. */
export async function loadScripts(assessmentId: string, students: { id: string; first_name: string; last_name: string }[]) {
  const { data: scripts } = await supabase.from("scripts").select("id, student_id, status, answers(question_id, transcription, reading_status, marks, exam_marks, teacher_marks, feedback, keyword, feedback_selected, retry, retry_answer), answer_crops(question_id, region_index, image_path), script_pages(image_path, template_page_number, created_at), script_feedback(www, ebi)").eq("assessment_id", assessmentId).in("status", ["marked", "reviewed"]);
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
  const paper = [ctx.className, ctx.title].filter(Boolean).join(" ");
  if (!perStudent) {
    const doc = await newDoc();
    for (const [i, s] of scripts.entries()) { await renderStudent(doc, ctx, s, opt, i === 0); onProgress?.(i + 1); }
    return { combined: finish(doc, `${paper} marked papers`.trim(), ctx.author), perStudent: [] };
  }
  const files: { name: string; bytes: Uint8Array }[] = [];
  for (const [i, s] of scripts.entries()) {
    const doc = await newDoc(); await renderStudent(doc, ctx, s, opt, true);
    files.push({ name: `${s.name.replace(/[^\w\- ]+/g, "")}.pdf`, bytes: finish(doc, [s.name, paper].filter(Boolean).join(", "), ctx.author) });
    onProgress?.(i + 1);
  }
  return { combined: null, perStudent: files };
}
