import { PDFDocument } from "@cantoo/pdf-lib";
import { PART_LIMIT_BYTES, partName, planParts } from "./pdf-parts";

/**
 * A PDF too big to upload in one go comes back as several smaller PDFs, pages in the same order (pdf-parts.ts).
 * Anything else, or a PDF that cannot be opened here, comes back as it was, so the upload behaves as before.
 */
export async function splitBigPdf(file: File, onPart?: (done: number, total: number) => void): Promise<File[]> {
  if (file.size <= PART_LIMIT_BYTES || !/\.pdf$/i.test(file.name)) return [file];
  let src: PDFDocument;
  try { src = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true }); } catch { return [file]; }
  const plan = planParts(file.size, src.getPageCount());
  if (plan.length <= 1) return [file];
  const out: File[] = [];
  for (let i = 0; i < plan.length; i++) {
    const [from, to] = plan[i]!;
    const part = await PDFDocument.create();
    const pages = await part.copyPages(src, Array.from({ length: to - from }, (_, k) => from + k));
    for (const p of pages) part.addPage(p);
    out.push(new File([await part.save()], partName(file.name, i, plan.length), { type: "application/pdf" }));
    onPart?.(i + 1, plan.length);
  }
  return out;
}
