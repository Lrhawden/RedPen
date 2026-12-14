/** Browser-only PDF helpers (pdfjs-dist). Import dynamically from event handlers. */
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PDF_DOCUMENT_OPTIONS } from "./pdf-options";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type PdfDoc = Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]>;

/** Opens PDF bytes; a copy is handed to pdf.js, which may take the buffer it is given. */
export async function openPdfBytes(bytes: ArrayBuffer): Promise<PdfDoc> {
  return pdfjs.getDocument({ ...PDF_DOCUMENT_OPTIONS, data: new Uint8Array(bytes.slice(0)) }).promise;
}

export async function openPdf(file: File): Promise<PdfDoc> {
  return pdfjs.getDocument({ ...PDF_DOCUMENT_OPTIONS, data: new Uint8Array(await file.arrayBuffer()) }).promise;
}

/** Text of every page, joined with "--- Page n ---" markers. */
export async function extractText(doc: PdfDoc): Promise<{ text: string; avgCharsPerPage: number }> {
  const pages: string[] = [];
  let chars = 0;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    const t = tc.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : "")).join("").trim();
    chars += t.length;
    pages.push(`--- Page ${i} ---\n${t}`);
  }
  return { text: pages.join("\n\n"), avgCharsPerPage: doc.numPages ? chars / doc.numPages : 0 };
}

export async function renderPage(doc: PdfDoc, pageNumber: number, width: number, quality = 0.9) {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Render failed"))), "image/jpeg", quality));
  return { blob, width: canvas.width, height: canvas.height };
}

/** A page's size in points (1/72 inch), as it is shown: rotation applied. */
export async function pageSize(doc: PdfDoc, pageNumber: number) {
  const { width, height } = (await doc.getPage(pageNumber)).getViewport({ scale: 1 });
  return { width, height };
}

export async function renderToCanvas(doc: PdfDoc, pageNumber: number, width: number) {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  return canvas;
}
