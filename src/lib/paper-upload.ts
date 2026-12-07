import { supabase } from "@/integrations/supabase/client";
import type { Paper } from "@/lib/data";

/** Text-based mark schemes average well over this; below it we treat the PDF as scanned. */
export const SCANNED_CHARS_PER_PAGE = 200;

/**
 * Mark scheme pages are always sent as images too, up to this many, even when the PDF has text:
 * a school mark scheme is often the question paper with the answers typed in red, ticked boxes
 * coloured in or a ray drawn on a diagram, and copied text keeps none of that.
 */
export const MAX_MARK_SCHEME_IMAGES = 30;

async function put(path: string, body: Blob | string, contentType: string) {
  const { error } = await supabase.storage.from("papers").upload(path, body, { upsert: true, contentType });
  if (error) throw new Error("Upload failed. Please try again.");
}

/**
 * Browser-side processing: store originals, render pages, extract text. Returns the extract job
 * payload, or null when only the question paper was replaced (the questions are kept). Either file
 * may be left out when replacing the other: a new mark scheme is read with the question paper
 * already stored. A file that was a Word document arrives here as a PDF of page images (word-to-pdf.browser.ts),
 * with the document's own text in `wordText`, which is used in place of the PDF's (it has none).
 */
export async function processPaperUpload(paper: Paper, qp: File | null, ms: File | null, onProgress: (msg: string) => void, wordText: { ms?: string; qp?: string } = {}) {
  const { openPdf, extractText, renderPage } = await import("./pdf.browser");
  const base = `${paper.teacher_id}/${paper.id}`;
  const payload = { ms_text_path: null as string | null, ms_image_paths: [] as string[], qp_text_path: null as string | null, qp_image_paths: [] as string[] };
  const updates: Partial<Paper> = {};

  if (ms) {
  onProgress("Uploading mark scheme…");
  await put(`${base}/mark-scheme.pdf`, ms, "application/pdf");
  const msDoc = await openPdf(ms);
  const msText = wordText.ms ? { text: wordText.ms, avgCharsPerPage: SCANNED_CHARS_PER_PAGE } : await extractText(msDoc);
  const scanned = msText.avgCharsPerPage < SCANNED_CHARS_PER_PAGE;
  const n = Math.min(msDoc.numPages, scanned ? 40 : MAX_MARK_SCHEME_IMAGES);
  for (let i = 1; i <= n; i++) {
    onProgress(`Reading mark scheme page ${i} of ${n}…`);
    const { blob } = await renderPage(msDoc, i, 1400);
    const path = `${base}/ms-pages/${i}.jpg`;
    await put(path, blob, "image/jpeg");
    payload.ms_image_paths.push(path);
  }
  if (!scanned) {
    payload.ms_text_path = `${base}/ms-text.txt`;
    await put(payload.ms_text_path, msText.text, "text/plain");
  }

  updates.mark_scheme_pdf_path = `${base}/mark-scheme.pdf`;
  }
  if (qp) {
    onProgress("Uploading question paper…");
    await put(`${base}/question-paper.pdf`, qp, "application/pdf");
    const qpDoc = await openPdf(qp);
    await supabase.from("paper_pages").delete().eq("paper_id", paper.id);
    const rows = [];
    for (let i = 1; i <= qpDoc.numPages; i++) {
      onProgress(`Preparing question paper page ${i} of ${qpDoc.numPages}…`);
      const { blob, width, height } = await renderPage(qpDoc, i, 1600);
      const path = `${base}/pages/${i}.jpg`;
      await put(path, blob, "image/jpeg");
      rows.push({ teacher_id: paper.teacher_id, paper_id: paper.id, page_number: i, image_path: path, width, height });
    }
    const { error } = await supabase.from("paper_pages").insert(rows);
    if (error) throw new Error("Couldn't save the pages.");
    const qpText = wordText.qp ? { text: wordText.qp, avgCharsPerPage: SCANNED_CHARS_PER_PAGE } : await extractText(qpDoc);
    if (qpText.avgCharsPerPage >= SCANNED_CHARS_PER_PAGE) {
      payload.qp_text_path = `${base}/qp-text.txt`;
      await put(payload.qp_text_path, qpText.text, "text/plain");
    } else {
      payload.qp_image_paths = rows.map((r) => r.image_path);
    }
    updates.question_pdf_path = `${base}/question-paper.pdf`;
    updates.layout_mode = "template";
  } else if (!paper.question_pdf_path) {
    updates.layout_mode = "whole_page";
  } else if (ms) {
    // A new mark scheme for a paper whose question paper is already stored: read it with that paper.
    const { data: text } = await supabase.storage.from("papers").download(`${base}/qp-text.txt`);
    if (text) payload.qp_text_path = `${base}/qp-text.txt`;
    else {
      const { data: pages } = await supabase.from("paper_pages").select("image_path").eq("paper_id", paper.id).order("page_number");
      payload.qp_image_paths = (pages ?? []).map((p) => p.image_path).filter((x): x is string => !!x);
    }
  }
  const { error } = await supabase.from("papers").update(updates).eq("id", paper.id);
  if (error) throw new Error("Couldn't save the paper.");
  return ms ? payload : null;
}
