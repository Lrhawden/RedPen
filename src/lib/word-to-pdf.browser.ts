import { PDFDocument } from "@cantoo/pdf-lib";
import { a4Height, pageCuts } from "./word-pages";

/** A4 at 96 dots an inch, the width Word documents are laid out at. */
const PAGE_WIDTH_PX = 794;
/** Rendered at twice size: about 190 dots an inch on paper, sharp enough to print and to read. */
const SCALE = 2;

/**
 * Turns a .docx into a PDF of A4 pages, with the document's text, so a teacher can upload a Word mark scheme
 * or question paper (owner's request, December 2026). docx-preview lays the document out in the page, html2canvas-pro
 * captures it (plain html2canvas cannot read the app's oklch colours), and each A4 page is added to the PDF as an image. The layout can differ a little from Word's.
 */
export async function wordToPdf(file: File, onProgress?: (msg: string) => void): Promise<{ pdf: File; text: string }> {
  const [{ renderAsync }, { default: html2canvas }] = await Promise.all([import("docx-preview"), import("html2canvas-pro")]);
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${PAGE_WIDTH_PX}px;background:#fff`;
  document.body.appendChild(host);
  try {
    onProgress?.(`Opening ${file.name}…`);
    try {
      await renderAsync(await file.arrayBuffer(), host, undefined, { inWrapper: false, breakPages: true, ignoreLastRenderedPageBreak: false, renderHeaders: true, renderFooters: true, useBase64URL: true });
    } catch {
      throw new Error(`Couldn't open ${file.name}. Save it as a PDF in Word and upload that instead.`);
    }
    await document.fonts?.ready;
    const sections = [...host.querySelectorAll<HTMLElement>("section.docx")];
    const parts = sections.length ? sections : [host];
    const out = await PDFDocument.create();
    let n = 0;
    for (const part of parts) {
      const canvas = await html2canvas(part, { scale: SCALE, backgroundColor: "#ffffff", logging: false, useCORS: true });
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      const pageH = a4Height(canvas.width);
      // Word's page margins, kept on every page: the strip is cut between the margins and each piece is drawn inside them.
      const style = getComputedStyle(part);
      const mTop = Math.round((parseFloat(style.paddingTop) || 0) * SCALE), mBottom = Math.round((parseFloat(style.paddingBottom) || 0) * SCALE);
      const contentH = Math.max(pageH - mTop - mBottom, pageH / 2);
      const strip = canvas.height - mTop - mBottom;
      // A blank Word page ("This page is intentionally left blank", or an empty page between breaks) is kept as a
      // blank PDF page: dropping it would move every later page up one, and answers would be matched to the wrong page.
      const blank = (y: number) => {
        if (y <= 0 || y >= strip) return true;
        const row = ctx.getImageData(0, mTop + y, canvas.width, 1).data;
        for (let i = 0; i < row.length; i += 16) if (row[i]! < 235 || row[i + 1]! < 235 || row[i + 2]! < 235) return false;
        return true;
      };
      const cuts = strip > 0 ? [0, ...pageCuts(strip, contentH, blank), strip] : [0, 0];
      for (let i = 0; i < cuts.length - 1; i++) {
        n++;
        onProgress?.(`Turning ${file.name} into pages: page ${n}…`);
        const top = cuts[i]!, h = Math.min(cuts[i + 1]! - top, contentH);
        const page = document.createElement("canvas");
        page.width = canvas.width; page.height = pageH;
        const p = page.getContext("2d")!;
        p.fillStyle = "#fff"; p.fillRect(0, 0, page.width, page.height);
        if (h > 0) p.drawImage(canvas, 0, mTop + top, canvas.width, h, 0, mTop, canvas.width, h);
        const jpg = await new Promise<Blob>((res, rej) => page.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't make a page image."))), "image/jpeg", 0.9));
        const img = await out.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
        const pdfPage = out.addPage([595.28, 841.89]);
        pdfPage.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
      }
    }
    if (!n) throw new Error(`${file.name} looks empty.`);
    const bytes = await out.save();
    return { pdf: new File([bytes], file.name.replace(/\.docx$/i, ".pdf"), { type: "application/pdf" }), text: host.innerText.trim() };
  } finally {
    host.remove();
  }
}
