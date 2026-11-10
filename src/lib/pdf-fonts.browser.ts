/** Browser-only: registers the embedded PDF font (regular and bold) on a jsPDF document. */
import type { jsPDF as JsPDF } from "jspdf";
import regularUrl from "@/assets/DejaVuSans.ttf?url";
import boldUrl from "@/assets/DejaVuSans-Bold.ttf?url";
import { PDF_FONT, PDF_FONT_FILES } from "./pdf-fonts";

const loaded: { normal?: string; bold?: string } = {};
async function b64(url: string) {
  const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
  let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function addPdfFonts(doc: JsPDF) {
  loaded.normal ??= await b64(regularUrl); loaded.bold ??= await b64(boldUrl);
  for (const style of ["normal", "bold"] as const) {
    doc.addFileToVFS(PDF_FONT_FILES[style], loaded[style]!); doc.addFont(PDF_FONT_FILES[style], PDF_FONT, style);
  }
  doc.setFont(PDF_FONT, "normal");
}
