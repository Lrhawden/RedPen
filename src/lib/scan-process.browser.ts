/** Browser-only scan processing: split spreads, clean phone photos, detect QR and store pages. */
import { REPROCESS_IN_USE_MESSAGE, stalePagePaths } from "./batch-reprocess";
import { supabase } from "@/integrations/supabase/client";
import type { Batch, BatchPage } from "./data";
import { parseQr } from "./qr-payload";
import { ASSIGNMENT_FLAGS, LANDSCAPE_ASPECT, assignPages, boxOf, centredPageLeft, isDoubleSheet, pageQualityIssues, rotatePoint, rotationFromCorners, sheetLayout, spreadDetection, type GapHints, type Pt } from "./scan-analysis";
import type { ScanResult } from "./scan.worker";
import { canvasBlob, cleanUpPage, cropCanvas, splitPageCanvases, turnBatchPage } from "./page-cleanup.browser";
import { qrSkew, skewAngle, straightenBy, straightenPoint } from "./deskew";
import type { StampCorner } from "./stamp";
import { UNREADABLE_SCAN_MESSAGE, everyPageBlank } from "./pdf-options";
import { textTurn } from "./text-orientation";
import { ignoresQr } from "./upload-group";
import { MATCH_IMAGE_WIDTH, matchPrint, pageOfPrint, printSignature, sideTurned, turnedSignature, upsideDownAgainst, type PaperPageSignature, type Signature } from "./page-match";

/** Pixels across one page. A landscape source may hold two pages, so it is drawn twice as wide. */
export const SCAN_WIDTH = 2000;
/** A page no QR code, print match or letters could say the way up of: the teacher is asked to look. */
export const ORIENTATION_UNSURE = "orientation_unsure";

let worker: Worker | null = null;
let seq = 0;
function analyse(data: Uint8ClampedArray, w: number, h: number): Promise<ScanResult> {
  worker ??= new Worker(new URL("./scan.worker.ts", import.meta.url), { type: "module" });
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const w0 = worker!;
    const onMsg = (e: MessageEvent<ScanResult>) => { if (e.data.id === id) { w0.removeEventListener("message", onMsg); resolve(e.data); } };
    w0.addEventListener("message", onMsg);
    w0.addEventListener("error", reject, { once: true });
    w0.postMessage({ id, data, w, h }, [data.buffer]);
  });
}

/** 400 px wide copy for lists; full pages load only on zoom. */
function thumbnail(src: HTMLCanvasElement, width: number) {
  const c = document.createElement("canvas");
  c.width = Math.min(width, src.width); c.height = Math.round((src.height / src.width) * c.width);
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** The page turned back by a few degrees about its centre, on white, at the same size. */
function straightenCanvas(src: HTMLCanvasElement, deg: number) {
  const c = document.createElement("canvas");
  c.width = src.width; c.height = src.height;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = "high";
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((-deg * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

function rotateCanvas(src: HTMLCanvasElement, deg: 0 | 90 | 180 | 270) {
  if (!deg) return src;
  const c = document.createElement("canvas");
  c.width = deg === 180 ? src.width : src.height;
  c.height = deg === 180 ? src.height : src.width;
  const ctx = c.getContext("2d")!;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

/**
 * Every page source in the batch, in order, as lazily rendered canvases.
 * doubleSheet: a PDF page the size of two pages side by side (A3), which only a PDF can tell us.
 */
async function* pageSources(paths: string[]): AsyncGenerator<{ doubleSheet: boolean; render: () => Promise<HTMLCanvasElement> }> {
  const { openPdf, pageSize, renderToCanvas } = await import("./pdf.browser");
  for (const path of paths) {
    const { data: blob, error } = await supabase.storage.from("scans").download(path);
    if (error || !blob) throw new Error("Couldn't read an uploaded file.");
    if (/\.pdf$/i.test(path) || blob.type === "application/pdf") {
      const doc = await openPdf(new File([blob], "scan.pdf"));
      for (let i = 1; i <= doc.numPages; i++) {
        const size = await pageSize(doc, i);
        const width = size.width / size.height >= LANDSCAPE_ASPECT ? 2 * SCAN_WIDTH : SCAN_WIDTH;
        yield { doubleSheet: isDoubleSheet(size.width, size.height), render: () => renderToCanvas(doc, i, width) };
      }
    } else {
      yield { doubleSheet: false, render: async () => {
        const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
        const c = document.createElement("canvas");
        // A landscape photo keeps its own detail up to two pages' worth, so each half of a spread is a full page.
        c.width = bmp.width / bmp.height >= LANDSCAPE_ASPECT ? Math.min(2 * SCAN_WIDTH, Math.max(SCAN_WIDTH, bmp.width)) : SCAN_WIDTH;
        c.height = Math.round((bmp.height / bmp.width) * c.width);
        const ctx = c.getContext("2d")!;
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(bmp, 0, 0, c.width, c.height);
        bmp.close();
        return c;
      } };
    }
  }
}

export interface QrInfo {
  payload: ReturnType<typeof parseQr>;
  box: { x: number; y: number; w: number; h: number } | null;
  corners: { tl: Pt; tr: Pt; br: Pt; bl: Pt } | null;
  blank: boolean;
  /** Set on a page cut from a two-page side: the side's place in the upload, which half this is, and whether the side came through upside down. */
  spread?: { source: number; side: 0 | 1; turned?: boolean } | null;
  /** The question paper page this page's print matches, for a page with no QR code (page-match.ts). */
  match?: number | null;
  /** Degrees the page was turned back by because it was scanned crooked (deskew.ts); absent when it was straight. */
  straightened?: number;
  /** The clockwise turn its letters called for, when neither a QR code nor its print said which way up it was. */
  letters?: number;
}

/** A page reduced to the grid its print is matched on. */
function signatureOf(src: CanvasImageSource & { width: number; height: number }): Signature {
  const c = document.createElement("canvas");
  c.width = Math.min(MATCH_IMAGE_WIDTH, src.width); c.height = Math.max(1, Math.round((src.height / src.width) * c.width));
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return printSignature(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
}

/**
 * The paper's stamp corner, and each page of the blank question paper as a signature, so a scanned
 * page with no QR code can be turned the right way up and numbered from its print. Matching is a help,
 * not a requirement: if the paper's pages cannot be read, pages are numbered as before.
 */
async function paperFor(batch: Batch): Promise<{ stampCorner: StampCorner; pages: PaperPageSignature[] }> {
  const { data: assessment } = await supabase.from("assessments").select("paper_id").eq("id", batch.assessment_id).single();
  if (!assessment) return { stampCorner: "top_right", pages: [] };
  const { data: paper } = await supabase.from("papers").select("stamp_corner").eq("id", assessment.paper_id).single();
  const stampCorner = (paper?.stamp_corner ?? "top_right") as StampCorner;
  try {
    const { data: rows } = await supabase.from("paper_pages").select("page_number, image_path").eq("paper_id", assessment.paper_id).order("page_number");
    const pages: PaperPageSignature[] = [];
    for (const row of rows ?? []) {
      if (!row.image_path) continue;
      const { data: blob } = await supabase.storage.from("papers").download(row.image_path);
      if (!blob) continue;
      const bmp = await createImageBitmap(blob);
      pages.push({ page: row.page_number, sig: signatureOf(bmp) });
      bmp.close();
    }
    return { stampCorner, pages };
  } catch {
    return { stampCorner, pages: [] };
  }
}

/**
 * Resumable: pages that already have batch_pages rows are skipped. With `reprocess`, every page is
 * done again in place instead (see batch-reprocess.ts for why rows are overwritten, not deleted).
 * With `append`, only those files (already added to the upload's file_paths) are read, their pages
 * numbered on after the upload's last page, and then every page of the upload is sorted again together,
 * so a student whose paper runs across two files is put back together (upload-group.ts).
 */
export async function processBatch(batch: Batch, studentIds: Set<string>, onProgress: (done: number, total: number | null) => void, opts: { reprocess?: boolean; append?: string[] } = {}) {
  if (opts.reprocess || opts.append) {
    // A confirmation that stopped part-way leaves the upload unconfirmed with scripts already using its page images.
    const { data: used, error } = await supabase.from("script_pages").select("id, batch_pages!inner(batch_id)").eq("batch_pages.batch_id", batch.id).limit(1);
    if (error || used.length) throw new Error(REPROCESS_IN_USE_MESSAGE);
  }
  await supabase.from("batches").update({ status: "processing", error: null }).eq("id", batch.id);
  try {
    const { stampCorner, pages: paperPages } = await paperFor(batch);
    const noQr = ignoresQr(batch);
    const { data: existing } = await supabase.from("batch_pages").select("page_index, image_path, thumb_path").eq("batch_id", batch.id);
    const written: string[] = [];
    const have = new Set(opts.reprocess ? [] : (existing ?? []).map((r) => r.page_index));
    // Appended files carry on from the upload's last page; their sides get source numbers of their own too.
    const start = opts.append ? Math.max(-1, ...(existing ?? []).map((r) => r.page_index)) + 1 : 0;
    let sourceIndex = start, pageIndex = start;
    for await (const { render, doubleSheet } of pageSources(opts.append ?? batch.file_paths)) {
      const source = sourceIndex++;
      onProgress(source - start, null);
      let original = await render();
      // A single page lying on its side comes through as a landscape image. Its letters say so (text-orientation.ts),
      // and it is stood up before anything takes it for two pages side by side. A sheet that holds two pages
      // has its lines running across, and is left alone.
      if (!doubleSheet && original.width > original.height) {
        const d = original.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, original.width, original.height);
        const t = textTurn(d.data, original.width, original.height);
        if (t === 90 || t === 270) original = rotateCanvas(original, t);
      }
      const originalCtx = original.getContext("2d", { willReadFrequently: true })!;
      const originalData = originalCtx.getImageData(0, 0, original.width, original.height);
      const spread = spreadDetection(originalData.data, original.width, original.height);
      let layout = sheetLayout(originalData.data, original.width, original.height, doubleSheet);
      const half = Math.round(original.width / 2);
      let centredLeft = layout === "centred" ? centredPageLeft(originalData.data, original.width, original.height) : 0;
      if (layout === "spread" && doubleSheet && !spread.clearGutter) {
        // Something is printed across the middle. If it is a QR code this is one page, not two: never cut a code in half.
        const whole = await analyse(new Uint8ClampedArray(originalData.data), original.width, original.height);
        const xs = whole.corners ? Object.values(whole.corners).map((p) => p.x) : [];
        if (xs.length && Math.min(...xs) < half && Math.max(...xs) > half) {
          layout = "centred";
          // A cover sheet's code is in the middle of its page, so the page is the half-width window around it.
          centredLeft = Math.max(0, Math.min(original.width - half, Math.round((Math.min(...xs) + Math.max(...xs)) / 2 - half / 2)));
        }
      }
      const parts = layout === "spread" ? splitPageCanvases(original) : layout === "centred" ? [cropCanvas(original, centredLeft, half)] : [original];
      // Pages with no QR code are matched to the question paper by their print. The halves of a side are on
      // one sheet, so they are the same way up: a booklet fed upside down is turned upright here.
      const prints = paperPages.length ? parts.map((part) => { const sig = signatureOf(part); return { sig, match: matchPrint(sig, paperPages) }; }) : [];
      const turnSide = sideTurned(prints.map((x) => x.match));
      for (const [side, part] of parts.entries()) {
        const i = pageIndex++;
        if (have.has(i)) continue;
        const ctx = part.getContext("2d", { willReadFrequently: true })!;
        const img = ctx.getImageData(0, 0, part.width, part.height);
        // An upload set to ignore QR codes reads them as if they were not there.
        const read = async (d: Uint8ClampedArray, w: number, h: number) => { const r = await analyse(d, w, h); return noQr ? { ...r, text: null, corners: null } : r; };
        let res = await read(img.data, part.width, part.height);
        let rotation: 0 | 90 | 180 | 270 = 0;
        let upright = part;
        let corners = res.corners;
        if (corners) {
          rotation = rotationFromCorners(corners.tl, corners.tr);
          upright = rotateCanvas(part, rotation);
          corners = {
            tl: rotatePoint(corners.tl, part.width, part.height, rotation), tr: rotatePoint(corners.tr, part.width, part.height, rotation),
            br: rotatePoint(corners.br, part.width, part.height, rotation), bl: rotatePoint(corners.bl, part.width, part.height, rotation),
          };
        }
        const print = prints[side];
        // A QR code says which way up its page is. Without one, the print does, matched to the question paper.
        const turned = !corners && !!print && turnSide;
        if (turned) { rotation = 180; upright = rotateCanvas(part, 180); }
        let printPage = !corners && print && !res.blank && (print.match.turned == null || print.match.turned === turnSide)
          ? pageOfPrint(turnSide ? turnedSignature(print.sig) : print.sig, paperPages) : null;
        const flags: string[] = [];
        // With neither, the letters do (text-orientation.ts). A half of a two-page side can only be upside down.
        let letters: number | null = null;
        if (!corners && !res.blank && !prints.some((x) => x.match.turned != null)) {
          const t = textTurn(ctx.getImageData(0, 0, part.width, part.height).data, part.width, part.height);
          if (t != null && !(layout === "spread" && (t === 90 || t === 270))) {
            letters = t;
            if (t) {
              rotation = t; upright = rotateCanvas(part, t);
              if (paperPages.length) printPage = pageOfPrint(signatureOf(upright), paperPages);
            }
          } else flags.push(ORIENTATION_UNSURE);
        }
        if (layout === "unsure" && !res.blank) flags.push("possible_spread");
        const quality = pageQualityIssues(upright.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, upright.width, upright.height).data, upright.width, upright.height);
        let cleaned = false;
        if (quality.needsCleanup && !flags.includes("possible_spread")) {
          try {
            upright = await cleanUpPage(upright, corners, stampCorner);
            cleaned = true;
            const cleanedCtx = upright.getContext("2d", { willReadFrequently: true })!;
            res = await read(cleanedCtx.getImageData(0, 0, upright.width, upright.height).data, upright.width, upright.height);
            corners = res.corners;
            rotation = turned ? 180 : (letters ?? 0) as 0 | 90 | 180 | 270;
            if (corners) {
              rotation = rotationFromCorners(corners.tl, corners.tr);
              const cleanedW = upright.width, cleanedH = upright.height;
              upright = rotateCanvas(upright, rotation);
              corners = {
                tl: rotatePoint(corners.tl, cleanedW, cleanedH, rotation), tr: rotatePoint(corners.tr, cleanedW, cleanedH, rotation),
                br: rotatePoint(corners.br, cleanedW, cleanedH, rotation), bl: rotatePoint(corners.bl, cleanedW, cleanedH, rotation),
              };
            }
          } catch {
            flags.push("cleanup_failed");
          }
        }
        // A page fed in a few degrees crooked is straightened (deskew.ts): by its QR code's top edge where it has
        // one, else by the flatness of its printed lines and writing. A page cleaned up above is straight already.
        let straightened = 0;
        if (!cleaned && !res.blank && !flags.includes("possible_spread")) {
          const by = corners
            ? straightenBy(qrSkew(corners.tl, corners.tr), true)
            : straightenBy(skewAngle(upright.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, upright.width, upright.height).data, upright.width, upright.height), false);
          if (by) {
            const w = upright.width, h = upright.height, at = (pt: Pt) => straightenPoint(pt, w, h, by);
            upright = straightenCanvas(upright, by);
            if (corners) corners = { tl: at(corners.tl), tr: at(corners.tr), br: at(corners.br), bl: at(corners.bl) };
            straightened = Math.round(by * 100) / 100;
          }
        }
        const qr = parseQr(res.text);
        const box = corners ? boxOf([corners.tl, corners.tr, corners.br, corners.bl], upright.width, upright.height) : null;
        const path = `${batch.teacher_id}/${batch.assessment_id}/${batch.id}/pages/${i}.jpg`;
        const { error: upErr } = await supabase.storage.from("scans").upload(path, await canvasBlob(upright), { upsert: true, contentType: "image/jpeg" });
        if (upErr) throw new Error("Couldn't save a page.");
        const thumbPath = `${batch.teacher_id}/${batch.assessment_id}/${batch.id}/thumbs/${i}.jpg`;
        const thumbOk = !(await supabase.storage.from("scans").upload(thumbPath, await canvasBlob(thumbnail(upright, 400), 0.8), { upsert: true, contentType: "image/jpeg" })).error;
        written.push(path, ...(thumbOk ? [thumbPath] : []));
        const info: QrInfo = { payload: qr, box: qr?.t === "p" ? box : null, corners, blank: res.blank, spread: layout === "spread" ? { source, side: side as 0 | 1, ...(turned ? { turned: true } : {}) } : null, match: qr ? null : printPage, ...(straightened ? { straightened } : {}), ...(letters != null ? { letters } : {}) };
        const row = {
          teacher_id: batch.teacher_id, batch_id: batch.id, page_index: i, image_path: path, thumb_path: thumbOk ? thumbPath : null,
          kind: res.blank ? "blank" : "unassigned", rotation, qr_payload: info as never, flags,
        };
        // Re-processing overwrites the page's row and clears what the teacher had assigned on it.
        const { error } = opts.reprocess
          ? await supabase.from("batch_pages").upsert({ ...row, student_id: null, template_page_number: null }, { onConflict: "batch_id,page_index" })
          : await supabase.from("batch_pages").insert(row);
        if (error && error.code !== "23505") throw new Error("Couldn't save a page.");
      }
    }
    onProgress(sourceIndex - start, sourceIndex - start);
    if (opts.reprocess) {
      // The files may now yield fewer pages than last time: drop the rows past the end. Their image paths are
      // cleared first, so deleting them queues nothing for removal (a page split by hand sits at a later
      // page number than its image name, and that image has just been written afresh).
      const surplus = () => supabase.from("batch_pages");
      const { error: clearError } = await surplus().update({ image_path: null, thumb_path: null }).eq("batch_id", batch.id).gte("page_index", pageIndex);
      if (clearError) throw new Error("Couldn't save a page.");
      await surplus().delete().eq("batch_id", batch.id).gte("page_index", pageIndex);
      // Images the old pages used that this run did not write again would otherwise be left behind for good.
      const stale = stalePagePaths(existing ?? [], written);
      for (let s = 0; s < stale.length; s += 100) await supabase.storage.from("scans").remove(stale.slice(s, s + 100));
    }
    // Every page blank almost always means the browser could not decode the scan's images, not blank paper.
    // Say so instead of filing them all as blank. The pages stay; trying again does them all afresh.
    const { data: kinds } = await supabase.from("batch_pages").select("kind").eq("batch_id", batch.id);
    if (everyPageBlank((kinds ?? []).map((p) => p.kind === "blank"))) throw new Error(UNREADABLE_SCAN_MESSAGE);
    await assignBatch(batch, studentIds);
    await supabase.from("batches").update({ status: "awaiting_confirmation", page_count: pageIndex }).eq("id", batch.id);
  } catch (e) {
    await supabase.from("batches").update({ status: "error", error: e instanceof Error ? e.message : "Processing failed" }).eq("id", batch.id);
    throw e;
  }
}

/**
 * How many pages the assessment's question paper has, or null with no question paper (as the split check
 * counts them), and which of its pages hold an answer box (for numbering a copy with pages left out).
 */
async function paperPageCount(assessmentId: string): Promise<{ count: number | null; gap?: GapHints | undefined }> {
  const { data: assessment } = await supabase.from("assessments").select("paper_id").eq("id", assessmentId).single();
  if (!assessment) return { count: null };
  const { data: paper } = await supabase.from("papers").select("layout_mode").eq("id", assessment.paper_id).single();
  if (paper?.layout_mode !== "template") return { count: null };
  const { count } = await supabase.from("paper_pages").select("id", { count: "exact", head: true }).eq("paper_id", assessment.paper_id);
  const { data: regions } = await supabase.from("question_regions").select("page_number, questions!inner(paper_id)").eq("questions.paper_id", assessment.paper_id);
  return { count: count || null, gap: regions?.length ? { answerPages: new Set(regions.map((r) => r.page_number)) } : undefined };
}

async function assignBatch(batch: Batch, studentIds: Set<string>) {
  const { data: rows } = await supabase.from("batch_pages").select("*").eq("batch_id", batch.id).order("page_index");
  if (!rows) return;
  const paperInfo = await paperPageCount(batch.assessment_id).catch(() => ({ count: null, gap: undefined }));
  const out = assignPages(rows.map((r) => { const q = r.qr_payload as unknown as QrInfo | null; return { qr: q?.payload ?? null, blank: !!q?.blank, spread: q?.spread ?? null, match: q?.match ?? null }; }), batch.assessment_id, studentIds, paperInfo.count, paperInfo.gap);
  await Promise.all(rows.map((r, i) => supabase.from("batch_pages").update({
    // Flags from an earlier assignment are dropped, so re-processing can clear them.
    ...out[i]!, flags: [...new Set([...r.flags.filter((f) => !ASSIGNMENT_FLAGS.includes(f)), ...out[i]!.flags])], template_page_number: out[i]!.template_page_number,
  }).eq("id", r.id)));
}

/**
 * The clockwise turn a stored page needs, from what can be seen on it now (owner's request: a "re-orientate"
 * button once papers are scanned). Its own page of the question paper decides up from down when the page has
 * a number; otherwise the paper's pages, both ways up; and the letters (text-orientation.ts) decide when it
 * lies on its side or nothing else can tell. Null when nothing says.
 */
function neededTurn(page: Pick<BatchPage, "template_page_number">, img: HTMLCanvasElement, paperPages: PaperPageSignature[]): 0 | 90 | 180 | 270 | null {
  const data = img.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, img.width, img.height).data;
  const letters = textTurn(data, img.width, img.height);
  if (letters === 90 || letters === 270) return letters;
  const sig = signatureOf(img);
  const own = paperPages.find((p) => p.page === page.template_page_number);
  if (own) {
    if (upsideDownAgainst(sig, own.sig)) return 180;
    if (upsideDownAgainst(turnedSignature(sig), own.sig)) return 0;
  } else {
    const match = paperPages.length ? matchPrint(sig, paperPages) : null;
    if (match?.turned != null) return match.turned ? 180 : 0;
  }
  return letters;
}

/**
 * Checks which way up every page of an unconfirmed upload is, and turns the ones that are not upright.
 * A page with a QR code read (its code says which way up it is) and a page the teacher turned by hand are
 * left alone. A page that nothing could decide keeps, or gets, the "Check which way up" flag.
 * Returns how many pages were turned and how many are still unsure.
 */
export async function reorientBatch(batch: Batch, onProgress: (done: number, total: number) => void): Promise<{ turned: number; unsure: number }> {
  const { pages: paperPages } = await paperFor(batch);
  const { data: rows, error } = await supabase.from("batch_pages").select("*").eq("batch_id", batch.id).order("page_index");
  if (error) throw new Error("Couldn't load the pages.");
  const pages = (rows ?? []).filter((p) => p.image_path && p.kind !== "blank");
  let turned = 0, unsure = 0;
  for (const [i, page] of pages.entries()) {
    onProgress(i, pages.length);
    const info = page.qr_payload as { corners?: unknown; hand_turned?: boolean } | null;
    if (info?.corners || info?.hand_turned) continue;
    const { data: blob } = await supabase.storage.from("scans").download(page.image_path!);
    if (!blob) continue;
    const bmp = await createImageBitmap(blob);
    const img = document.createElement("canvas");
    img.width = bmp.width; img.height = bmp.height;
    const ctx = img.getContext("2d")!;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, img.width, img.height); ctx.drawImage(bmp, 0, 0); bmp.close();
    const t = neededTurn(page, img, paperPages);
    const flags = page.flags.filter((f) => f !== ORIENTATION_UNSURE);
    if (t == null) {
      unsure++;
      if (!page.flags.includes(ORIENTATION_UNSURE)) await supabase.from("batch_pages").update({ flags: [...flags, ORIENTATION_UNSURE] }).eq("id", page.id);
      continue;
    }
    if (t) { await turnBatchPage({ ...page, flags }, img, { deg: t }); turned++; }
    if (flags.length !== page.flags.length) await supabase.from("batch_pages").update({ flags }).eq("id", page.id);
  }
  onProgress(pages.length, pages.length);
  return { turned, unsure };
}
