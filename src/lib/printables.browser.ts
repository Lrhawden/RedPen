/** Browser-only printable generation. Import dynamically from event handlers. */
import QRCode from "qrcode";
import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from "@cantoo/pdf-lib";
import { coverPayload, pagePayload } from "./qr-payload";
import { STAMP, stampRect, bookletLines, type StampCorner } from "./stamp";
import { BOOKLET_ANSWER_START_MM } from "./answer-images";
import { bookletSides, paddedPages, type PrintRoomOptions } from "./print-room";

const MM = 72 / 25.4;
export interface PrintStudent { id: string; first_name: string; last_name: string }
/** `codes`: each student's short code (anonymity.ts), worked out over the whole class so it matches the class list. */
export interface PrintCtx { assessmentId: string; title: string; className: string; students: PrintStudent[]; codes: Map<string, string> }

const fullName = (s: PrintStudent) => `${s.first_name} ${s.last_name}`.trim();
/** The student's code, printed on every page of their paper in place of their name: only the cover sheet carries the name. */
const codeOf = (ctx: PrintCtx, s: PrintStudent) => ctx.codes.get(s.id) ?? "";
/** Standard PDF fonts only cover Latin-1; replace anything else so generation never fails. */
const safe = (t: string) => t.normalize("NFC").replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
const fileSafe = (t: string) => t.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_") || "student";

/** Draw a QR as vector squares, with a white quiet zone of 4 modules. (x, y) is the bottom-left of the module area. */
function drawQr(page: PDFPage, text: string, x: number, y: number, size: number) {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const n = qr.modules.size, m = size / n, quiet = 4 * m;
  page.drawRectangle({ x: x - quiet, y: y - quiet, width: size + 2 * quiet, height: size + 2 * quiet, color: rgb(1, 1, 1) });
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!qr.modules.get(r, c)) { c++; continue; }
      let e = c;
      while (e < n && qr.modules.get(r, e)) e++;
      page.drawRectangle({ x: x + c * m, y: y + size - (r + 1) * m, width: (e - c) * m + 0.01, height: m + 0.01, color: rgb(0, 0, 0) });
      c = e;
    }
  }
}

/** Stamp one page with the 18 mm QR and the student's code (never their name), in the chosen corner. */
function stampPage(page: PDFPage, font: PDFFont, corner: StampCorner, text: string, code: string) {
  const { width: W, height: H } = page.getSize();
  // Use the A4 physical size rule: stamp size is a fraction of page width so it maps to 18 mm on A4.
  const r = stampRect(corner, H / W);
  const size = r.w * W;
  const x = r.x * W, yTop = r.y * H;
  const y = H - yTop - size;
  drawQr(page, text, x, y, size);
  const label = safe(code);
  const tw = font.widthOfTextAtSize(label, STAMP.nameFontPt);
  const gap = (STAMP.nameGapMm + 2.5) * MM; // clear of the quiet zone
  const tx = corner === "top_left" ? x + size + gap : x - gap - tw;
  page.drawRectangle({ x: tx - 1, y: y + size / 2 - 3, width: tw + 2, height: STAMP.nameFontPt + 2, color: rgb(1, 1, 1) });
  page.drawText(label, { x: tx, y: y + size / 2 - 1.5, size: STAMP.nameFontPt, font, color: rgb(0, 0, 0) });
}

/**
 * `combinedFile` false skips the all-students file, for when the print-room file is built from the per-student ones.
 * `attached`: the sheet is printed as the front of the student's own set (withCovers), so it says to hand it in
 * as it is rather than to staple it on.
 */
export async function coverSheets(ctx: PrintCtx, combinedFile = true, attached = false): Promise<{ combined: Uint8Array; perStudent: { name: string; bytes: Uint8Array }[] }> {
  const { jsPDF } = await import("jspdf");
  const make = async (list: PrintStudent[]) => {
    const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      if (i) doc.addPage();
      doc.setFont("helvetica", "bold"); doc.setFontSize(28);
      doc.text(safe(fullName(s)), 105, 40, { align: "center" });
      doc.setFont("helvetica", "normal"); doc.setFontSize(14);
      doc.text(safe(ctx.className), 105, 52, { align: "center" });
      doc.text(safe(ctx.title), 105, 61, { align: "center" });
      doc.setFont("helvetica", "bold"); doc.setFontSize(16);
      doc.text(safe(`Your code: ${codeOf(ctx, s)}`), 105, 73, { align: "center" });
      doc.setFont("helvetica", "normal");
      const url = await QRCode.toDataURL(coverPayload(ctx.assessmentId, s.id), { errorCorrectionLevel: "M", margin: 4, width: 600 });
      doc.addImage(url, "PNG", 65, 85, 80, 80); // 80 mm incl. quiet zone ≈ 72 mm of modules
      doc.setFontSize(13);
      const keep = attached
        ? "Keep this sheet on the front of your paper and hand them in together. Don't write on the QR code."
        : "Put this sheet on top of your paper and staple them together. Don't write on the QR code.";
      doc.text(doc.splitTextToSize(keep, 150), 105, 190, { align: "center" });
      doc.setFont("helvetica", "bold");
      doc.text(doc.splitTextToSize("Do not write your name anywhere on your paper. Your code is printed on every page.", 150), 105, 205, { align: "center" });
      doc.setFont("helvetica", "normal");
    }
    return new Uint8Array(doc.output("arraybuffer"));
  };
  const combined = combinedFile ? await make(ctx.students) : new Uint8Array();
  const perStudent = await Promise.all(ctx.students.map(async (s) => ({ name: `${fileSafe(fullName(s))}-cover.pdf`, bytes: await make([s]) })));
  return { combined, perStudent };
}

export async function personalisedPapers(ctx: PrintCtx, questionPdf: ArrayBuffer, corner: StampCorner, perStudentFiles = true, combinedFile = true) {
  // Exam-board PDFs are usually encrypted with an empty user password; decrypt so pages copy as vectors.
  const src = await PDFDocument.load(questionPdf, { ignoreEncryption: true, password: "" });
  const indices = src.getPageIndices();
  const build = async (list: PrintStudent[]) => {
    const out = await PDFDocument.create();
    const font = await out.embedFont(StandardFonts.Helvetica);
    for (const s of list) {
      const pages = await out.copyPages(src, indices);
      pages.forEach((p, i) => { out.addPage(p); stampPage(p, font, corner, pagePayload(ctx.assessmentId, s.id, i + 1), codeOf(ctx, s)); });
    }
    return out.save();
  };
  const combined = combinedFile ? await build(ctx.students) : new Uint8Array();
  const perStudent = perStudentFiles ? await Promise.all(ctx.students.map(async (s) => ({ name: `${fileSafe(fullName(s))}.pdf`, bytes: await build([s]) }))) : [];
  return { combined, perStudent };
}

/**
 * Each student's set with their named cover sheet in front, so a set can be handed out by name and nothing has to be
 * matched up. The cover is filed as a cover when scanned and never read, so the name never reaches the AI; the
 * pages behind it carry only the code. `blankBack` leaves the back of the cover empty when printing double-sided,
 * so page 1 starts on its own sheet. `covers` and `papers` are in the same student order.
 */
export async function withCovers(covers: Uint8Array[], papers: Uint8Array[], blankBack: boolean): Promise<Uint8Array[]> {
  return Promise.all(papers.map(async (paper, i) => {
    const out = await PDFDocument.create();
    const cover = await PDFDocument.load(covers[i]!), body = await PDFDocument.load(paper);
    const [front] = await out.copyPages(cover, [0]);
    out.addPage(front!);
    if (blankBack) out.addPage([front!.getWidth(), front!.getHeight()]);
    (await out.copyPages(body, body.getPageIndices())).forEach((p) => out.addPage(p));
    return out.save();
  }));
}

export interface BookletQuestion { number: string; max_marks: number }
export async function answerBooklets(ctx: PrintCtx, questions: BookletQuestion[], corner: StampCorner, combinedFile = true) {
  const W = 210 * MM, H = 297 * MM, margin = 18 * MM, lineGap = 9 * MM;
  const build = async (list: PrintStudent[]) => {
    const out = await PDFDocument.create();
    const font = await out.embedFont(StandardFonts.Helvetica), bold = await out.embedFont(StandardFonts.HelveticaBold);
    for (const s of list) {
      let pageNo = 0, page!: PDFPage, y = 0;
      const newPage = () => {
        page = out.addPage([W, H]); pageNo++;
        stampPage(page, font, corner, pagePayload(ctx.assessmentId, s.id, pageNo), codeOf(ctx, s));
        y = H - BOOKLET_ANSWER_START_MM * MM;
        if (pageNo === 1) page.drawText(safe(ctx.title), { x: margin, y: H - 22 * MM, size: 14, font: bold });
      };
      newPage();
      for (const q of questions) {
        const lines = bookletLines(q.max_marks);
        if (y - 10 * MM - lines * lineGap < margin) newPage();
        page.drawText(safe(`Question ${q.number}`), { x: margin, y, size: 12, font: bold });
        const mk = `[${q.max_marks} mark${q.max_marks === 1 ? "" : "s"}]`;
        page.drawText(mk, { x: W - margin - font.widthOfTextAtSize(mk, 10), y, size: 10, font });
        y -= 4 * MM;
        for (let l = 0; l < lines; l++) {
          y -= lineGap;
          page.drawLine({ start: { x: margin, y }, end: { x: W - margin, y }, thickness: 0.5, color: rgb(0.6, 0.6, 0.6) });
        }
        y -= 8 * MM;
      }
    }
    return out.save();
  };
  const combined = combinedFile ? await build(ctx.students) : new Uint8Array();
  const perStudent = await Promise.all(ctx.students.map(async (s) => ({ name: `${fileSafe(fullName(s))}-booklet.pdf`, bytes: await build([s]) })));
  return { combined, perStudent };
}

/**
 * One PDF for the print room, built from each student's own file (print-room.ts has the rules).
 * Stapled or unstapled sets are padded with blank pages; booklets are laid out two A4 pages to an
 * A3 landscape side in saddle-stitch order. Returns the file and the page count per set before padding.
 */
export async function printRoomFile(sets: Uint8Array[], opt: PrintRoomOptions): Promise<{ bytes: Uint8Array; pages: number }> {
  const out = await PDFDocument.create();
  const docs = await Promise.all(sets.map((set) => PDFDocument.load(set)));
  // Every set is padded to the longest one, so one "staple every N sheets" setting fits them all.
  const pages = Math.max(0, ...docs.map((d) => d.getPageCount()));
  const padded = paddedPages(pages, opt);
  for (const src of docs) {
    const count = src.getPageCount();
    const first = src.getPage(0).getSize();
    if (opt.finish === "booklet") {
      const embedded = await out.embedPdf(src, src.getPageIndices());
      const half = { w: 210 * MM, h: 297 * MM };
      for (const [left, right] of bookletSides(padded)) {
        const side = out.addPage([2 * half.w, half.h]);
        for (const [slot, n] of [[0, left], [1, right]] as const) {
          const page = n <= count ? embedded[n - 1] : undefined;
          if (!page) continue;
          // Scale each page to fit its half of the A3 side, centred, keeping its proportions.
          const k = Math.min(half.w / page.width, half.h / page.height);
          side.drawPage(page, { x: slot * half.w + (half.w - page.width * k) / 2, y: (half.h - page.height * k) / 2, xScale: k, yScale: k });
        }
      }
    } else {
      const copied = await out.copyPages(src, src.getPageIndices());
      copied.forEach((p) => out.addPage(p));
      for (let i = count; i < padded; i++) out.addPage([first.width, first.height]);
    }
  }
  return { bytes: await out.save(), pages };
}

export { download } from "./download";
import { download } from "./download";

export async function downloadZip(name: string, files: { name: string; bytes: Uint8Array }[]) {
  const { zipSync } = await import("fflate");
  download(name, zipSync(Object.fromEntries(files.map((f) => [f.name, f.bytes])), { level: 0 }), "application/zip");
}

/** Render page 1 of a PDF to a data URL for previewing. */
export async function previewFirstPage(bytes: Uint8Array, width = 700) {
  const pdfjs = await import("pdfjs-dist");
  await import("./pdf.browser"); // sets the worker
  const { PDF_DOCUMENT_OPTIONS } = await import("./pdf-options");
  const doc = await pdfjs.getDocument({ ...PDF_DOCUMENT_OPTIONS, data: bytes.slice() }).promise;
  const page = await doc.getPage(1);
  const vp0 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: width / vp0.width });
  const c = document.createElement("canvas");
  c.width = vp.width; c.height = vp.height;
  const ctx = c.getContext("2d")!;
  await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
  return c.toDataURL("image/jpeg", 0.85);
}
