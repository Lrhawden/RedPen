/**
 * Fillable PDFs for typed answers (typed-answers.ts). Browser only, loaded on demand.
 *
 * makeTypedPdf puts a typing box (an AcroForm text field) over every answer box of the question paper,
 * behind a front page of instructions, and adds answer pages at the end for questions with no box on a
 * page. A hidden field carries the student's link token, so the returned file finds its student without
 * a name. readTypedPdf takes a returned file apart again: the token and each question's typed text.
 */
import { PDFDocument, PDFTextField, StandardFonts, rgb, type PDFFont, type PDFPage } from "@cantoo/pdf-lib";
import { mergeQuestionRegions } from "./regions";
import { TOKEN_FIELD, answersFromFields, fieldName } from "./typed-answers";

export interface PdfQuestion { id: string; number: string; max_marks: number; question_text: string; type: string | null }
export interface PdfRegion { question_id: string; page_number: number; x: number; y: number; w: number; h: number }

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 56;
const FIELD_BG = rgb(0.9, 0.95, 1);
const FIELD_BORDER = rgb(0.35, 0.6, 0.85);
const KEYWORD = "redpen-typed:";

/** Text the standard font can draw: anything else becomes "?" so drawing never throws. */
function drawable(font: PDFFont, text: string) {
  const ok = new Set(font.getCharacterSet());
  return [...text].map((c) => (c === "\n" || ok.has(c.codePointAt(0)!) ? c : c === "’" || c === "‘" ? "'" : c === "“" || c === "”" ? '"' : c === "–" || c === "—" ? "-" : "?")).join("");
}

function wrap(font: PDFFont, size: number, text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of drawable(font, text).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

function frontPage(doc: PDFDocument, font: PDFFont, bold: PDFFont, title: string, studentName: string, token: string) {
  const page = doc.addPage(A4);
  let y = A4[1] - MARGIN;
  const line = (text: string, size = 12, f = font, gap = 6) => {
    for (const l of wrap(f, size, text, A4[0] - 2 * MARGIN)) { page.drawText(l, { x: MARGIN, y: y - size, size, font: f, color: rgb(0.1, 0.1, 0.1) }); y -= size + gap; }
  };
  line(title, 22, bold, 8);
  y -= 6;
  line(`For ${studentName}`, 14, font, 18);
  line("How to answer", 14, bold, 8);
  for (const step of [
    "1. Open this file in Adobe Acrobat Reader, Microsoft Edge or Chrome. Some phone and Mac viewers do not keep typing.",
    "2. Click in a blue box on the test and type your answer. A box scrolls if you write a lot.",
    "3. For tick-box questions, type the letter or the words of the option you choose.",
    "4. Questions without a blue box are on the answer pages at the end.",
    "5. For a graph or drawing question, draw on the graph with your PDF app's pen or Draw tool (Edge: Draw, Acrobat: Comment then the pencil). Keep your drawing inside the graph or diagram. Type any working for it on the answer pages.",
    "6. When you have finished, save the file. Do not print it to PDF, because that throws your typing away.",
    "7. Email the saved file back to your teacher.",
  ]) line(step, 12, font, 8);
  // The token the returned file is matched by: a hidden, read-only field (fields survive Save in every viewer that keeps typing).
  const form = doc.getForm();
  const f = form.createTextField(TOKEN_FIELD);
  f.setText(token);
  f.enableReadOnly();
  f.addToPage(page, { x: MARGIN, y: 20, width: 120, height: 12, hidden: true, borderWidth: 0 });
}

function addBox(doc: PDFDocument, page: PDFPage, name: string, rect: { x: number; y: number; width: number; height: number }) {
  const field = doc.getForm().createTextField(name);
  field.enableMultiline();
  field.enableScrolling();
  field.addToPage(page, { ...rect, backgroundColor: FIELD_BG, borderColor: FIELD_BORDER, borderWidth: 1 });
  field.setFontSize(rect.height < 28 ? 9 : 11);
}

/** Where a box drawn as page fractions sits on a PDF page, or null for a turned page (handled on the answer pages instead). */
function pdfRect(page: PDFPage, r: { x: number; y: number; w: number; h: number }) {
  if ((page.getRotation().angle % 360 + 360) % 360 !== 0) return null;
  const box = page.getCropBox();
  return { x: box.x + r.x * box.width, y: box.y + box.height - (r.y + r.h) * box.height, width: Math.max(12, r.w * box.width), height: Math.max(12, r.h * box.height) };
}

function answerPages(doc: PDFDocument, font: PDFFont, bold: PDFFont, questions: PdfQuestion[], printed: (text: string) => string, drawnOn: Map<string, number>) {
  if (!questions.length) return;
  const width = A4[0] - 2 * MARGIN;
  let page = doc.addPage(A4);
  let y = A4[1] - MARGIN;
  page.drawText("Answer pages", { x: MARGIN, y: y - 18, size: 18, font: bold });
  y -= 36;
  for (const q of questions) {
    const head = `${/^\d/.test(q.number) ? `Question ${q.number}` : q.number} (${q.max_marks} mark${q.max_marks === 1 ? "" : "s"})`;
    const at = drawnOn.get(q.id);
    const lead = at ? `Draw your answer on the graph or diagram on page ${at} of this file with your PDF app's pen. Type any working here.\n` : "";
    const text = wrap(font, 11, lead + printed(q.question_text), width).slice(0, 14);
    const boxH = q.max_marks >= 4 ? 220 : q.max_marks >= 2 ? 110 : 50;
    const need = 18 + text.length * 14 + boxH + 20;
    if (y - need < MARGIN) { page = doc.addPage(A4); y = A4[1] - MARGIN; }
    page.drawText(drawable(bold, head), { x: MARGIN, y: y - 12, size: 12, font: bold });
    y -= 18;
    for (const l of text) { page.drawText(l, { x: MARGIN, y: y - 11, size: 11, font }); y -= 14; }
    y -= 4;
    addBox(doc, page, fieldName(q.id, 900), { x: MARGIN, y: y - boxH, width, height: boxH });
    y -= boxH + 20;
  }
}

/**
 * One student's fillable PDF. `questionPdf` is the question paper as uploaded, or null for a paper set
 * up without one (every question then goes on the answer pages). `printed` turns stored question text
 * into what a student should see (the Options line becomes the printed options).
 */
export async function makeTypedPdf(o: {
  questionPdf: ArrayBuffer | null; questions: PdfQuestion[]; regions: PdfRegion[]; title: string; studentName: string; token: string; printed: (text: string) => string;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle(o.title);
  doc.setSubject("Type your answers in the blue boxes, save, and email this file back.");
  doc.setKeywords([`${KEYWORD}${o.token}`]);
  doc.setProducer("RedPen");
  doc.setCreator("RedPen");
  frontPage(doc, font, bold, o.title, o.studentName, o.token);

  const boxed = new Set<string>();
  // Graph and diagram questions get no box over their area: an opaque box would hide the grid the student draws on.
  const drawnOn = new Map<string, number>();
  if (o.questionPdf) {
    // Exam-board PDFs are usually encrypted with an empty user password; copying the pages leaves their own forms behind.
    const src = await PDFDocument.load(o.questionPdf, { ignoreEncryption: true, password: "" });
    const pages = await doc.copyPages(src, src.getPageIndices());
    pages.forEach((p) => doc.addPage(p));
    const ids = new Set(o.questions.map((q) => q.id));
    const merged = mergeQuestionRegions(o.regions.filter((r) => ids.has(r.question_id)));
    const count = new Map<string, number>();
    for (const r of [...merged].sort((a, b) => a.page_number - b.page_number || a.y - b.y)) {
      const page = pages[r.page_number - 1];
      const rect = page && pdfRect(page, r);
      if (!page || !rect) continue;
      if (o.questions.find((q) => q.id === r.question_id)?.type === "graph_diagram") {
        if (!drawnOn.has(r.question_id)) drawnOn.set(r.question_id, r.page_number + 1);
        continue;
      }
      const i = count.get(r.question_id) ?? 0;
      count.set(r.question_id, i + 1);
      addBox(doc, page, fieldName(r.question_id, i), rect);
      boxed.add(r.question_id);
    }
  }
  answerPages(doc, font, bold, o.questions.filter((q) => !boxed.has(q.id)), o.printed, drawnOn);
  doc.getForm().updateFieldAppearances(font);
  return doc.save();
}

export const NO_FIELDS = "This PDF has no typing boxes left. It was probably printed to PDF instead of saved. Ask the student to open the file you sent, type again and save it.";
export const NO_TOKEN = "This PDF wasn't made by RedPen for this test. Upload the file the student sent back.";

/** The token and typed answers in a returned fillable PDF. */
export async function readTypedPdf(bytes: ArrayBuffer): Promise<{ token: string; answers: Record<string, string>; boxes: number }> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, password: "", updateMetadata: false });
  const fields = doc.getForm().getFields();
  const text = fields.filter((f): f is PDFTextField => f instanceof PDFTextField);
  const boxes = text.filter((f) => f.getName().startsWith("rp_"));
  const tokenField = text.find((f) => f.getName() === TOKEN_FIELD)?.getText()?.trim();
  const fromKeywords = (doc.getKeywords() ?? "").split(/[\s,;]+/).find((k) => k.startsWith(KEYWORD))?.slice(KEYWORD.length);
  const token = tokenField || fromKeywords || "";
  if (!boxes.length) throw new Error(token ? NO_FIELDS : NO_TOKEN);
  if (!token) throw new Error(NO_TOKEN);
  return { token, answers: answersFromFields(boxes.map((f) => ({ name: f.getName(), value: f.getText() ?? "" }))), boxes: boxes.length };
}

/** Annotations a PDF viewer's pen, shape and text-box tools make. */
const DRAWN_SUBTYPES = new Set(["Ink", "Line", "Square", "Circle", "Polygon", "PolyLine", "FreeText", "Stamp"]);

/**
 * Drawings a student made with their PDF viewer's own pen (Edge's Draw, Acrobat's pencil, Preview's
 * markup) on a graph or diagram question's area. Such marks are annotations, not form fields, so
 * readTypedPdf never sees them: here each area with a drawing on it is rendered, annotations and all,
 * as the answer's picture for the markers. The fillable PDF puts the question paper behind a front
 * page, so paper page n is PDF page n + 1.
 */
export async function readPdfDrawings(bytes: ArrayBuffer, graphRegions: PdfRegion[]): Promise<Record<string, { page: number; data: string }[]>> {
  if (!graphRegions.length) return {};
  const { openPdfBytes } = await import("./pdf.browser");
  const { drawingArea } = await import("./typed-drawing");
  const doc = await openPdfBytes(bytes);
  const out: Record<string, { page: number; data: string }[]> = {};
  try {
    const byPage = new Map<number, PdfRegion[]>();
    for (const r of graphRegions) byPage.set(r.page_number, [...(byPage.get(r.page_number) ?? []), r]);
    for (const [paperPage, regions] of byPage) {
      const n = paperPage + 1;
      if (n > doc.numPages) continue;
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const marks = (await page.getAnnotations()).filter((a) => DRAWN_SUBTYPES.has(a.subtype as string) && Array.isArray(a.rect));
      if (!marks.length) continue;
      // Each mark's box as fractions of the page as shown.
      const boxes = marks.map((a) => {
        const r = a.rect as number[];
        const [x1, y1] = base.convertToViewportPoint(r[0]!, r[1]!) as [number, number];
        const [x2, y2] = base.convertToViewportPoint(r[2]!, r[3]!) as [number, number];
        return { x0: Math.min(x1!, x2!) / base.width, x1: Math.max(x1!, x2!) / base.width, y0: Math.min(y1!, y2!) / base.height, y1: Math.max(y1!, y2!) / base.height };
      });
      let canvas: HTMLCanvasElement | null = null;
      for (const r of regions) {
        const area = drawingArea(r);
        const touches = boxes.some((b) => b.x1 > area.x && b.x0 < area.x + area.w && b.y1 > area.y && b.y0 < area.y + area.h);
        if (!touches) continue;
        if (!canvas) {
          const viewport = page.getViewport({ scale: 1800 / base.width });
          canvas = document.createElement("canvas");
          canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
          const g = canvas.getContext("2d")!;
          g.fillStyle = "#fff"; g.fillRect(0, 0, canvas.width, canvas.height);
          // ENABLE_FORMS (2) leaves typing boxes off the canvas, so a box from an older PDF never hides the drawing.
          await page.render({ canvas, canvasContext: g, viewport, annotationMode: 2 }).promise;
        }
        const crop = document.createElement("canvas");
        crop.width = Math.round(area.w * canvas.width); crop.height = Math.round(area.h * canvas.height);
        crop.getContext("2d")!.drawImage(canvas, area.x * canvas.width, area.y * canvas.height, crop.width, crop.height, 0, 0, crop.width, crop.height);
        (out[r.question_id] ??= []).push({ page: paperPage, data: crop.toDataURL("image/jpeg", 0.85).replace(/^data:image\/jpeg;base64,/, "") });
      }
    }
  } finally {
    await doc.cleanup();
    await doc.loadingTask.destroy();
  }
  return out;
}
