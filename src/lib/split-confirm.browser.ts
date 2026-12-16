/** Browser-only: turn a checked batch into scripts, crops, answers and reading jobs. */
import { supabase } from "@/integrations/supabase/client";
import type { Assessment, Batch, BatchPage, Paper, PaperPage, Question, Region } from "./data";
import { CONTEXT_WIDTH, bandRows, hasIdentityBand, wholePageBands } from "./answer-images";
import { NO_READING_JOBS_MESSAGE, partitionScriptsByReadingJobs } from "./split-status";
import { mergeQuestionRegions, tickBoxRect } from "./regions";
import { orderPages } from "./upload-group";
import { frontPages, strayInk } from "./anonymity";
import { alignedRegion, autoBlankCrop, fittedRegion, pageInk, qualityFlags, renderAnswerCrop, wrongPrintedPage } from "./answer-crops.browser";
import { allCropsBlank, newAnswerRow, noInkPass } from "./answer-rows";
import { oneConfirmAtATime } from "./confirm-lock";
import { grewToInk } from "./ink-fit";
import { MATCH_IMAGE_WIDTH, printSignature, upsideDownAgainst, type Signature } from "./page-match";

export const ANSWER_KINDS = new Set(["personalised", "answer"]);

interface Input {
  assessment: Assessment; paper: Paper; batch: Batch; pages: BatchPage[];
  questions: Question[]; regions: Region[]; paperPages: PaperPage[];
  enqueue: (jobs: { scriptId: string; payload: Record<string, unknown> }[]) => Promise<unknown>;
  onProgress: (msg: string) => void;
  reopenBlankKeys?: Set<string>;
}

const toBlob = (c: HTMLCanvasElement, q: number) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't encode crop"))), "image/jpeg", q));

/**
 * A copy of a front page with every mark the student made outside the answer boxes whited out, so a
 * name written anywhere on it never reaches the AI. Null if nothing could be found to clean against.
 */
export function cleanFrontPage(img: ImageBitmap, page: BatchPage, ink: ReturnType<typeof pageInk>, boxes: Region[], paper: Paper, aspect: number): HTMLCanvasElement | null {
  const c = document.createElement("canvas");
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  ctx.fillStyle = "#fff";
  const pad = 0.006;
  for (const b of strayInk(ink.blobs, boxes)) {
    const r = alignedRegion(page, { ...boxes[0]!, x: b.x0 - pad, y: b.y0 - pad, w: b.x1 - b.x0 + 2 * pad, h: b.y1 - b.y0 + 2 * pad }, paper, aspect, ink.alignment);
    ctx.fillRect(r.x * c.width, r.y * c.height, r.w * c.width, r.h * c.height);
  }
  return c;
}

/** A page image reduced to the grid its print is matched on (page-match.ts). */
function signatureOf(src: ImageBitmap): Signature {
  const c = document.createElement("canvas");
  c.width = Math.min(MATCH_IMAGE_WIDTH, src.width); c.height = Math.max(1, Math.round((src.height / src.width) * c.width));
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return printSignature(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
}

/**
 * A numbered page with no QR code read, checked against its own blank paper page both ways up and turned
 * the right way up (in storage too, so the teacher sees it upright) when it came through upside down.
 * Sorting only turns a page whose print clearly says so against every page of the paper; a page that looked
 * like several pages was left as scanned, and its answer boxes were then cut from the wrong part of the page.
 * Returns the turned image, or null to keep the page as it is.
 */
async function turnedIfUpsideDown(page: BatchPage, raw: ImageBitmap, blankSig: Signature): Promise<ImageBitmap | null> {
  const info = page.qr_payload as { corners?: unknown; hand_turned?: boolean } | null;
  // A QR code says which way up its page is, and a page the teacher turned stays as they left it.
  if (info?.corners || info?.hand_turned) return null;
  if (!upsideDownAgainst(signatureOf(raw), blankSig)) return null;
  const { turnBatchPage } = await import("./page-cleanup.browser");
  const { fields, image } = await turnBatchPage(page, raw);
  Object.assign(page, fields);
  return createImageBitmap(image);
}

async function loadImage(path: string) {
  const { data, error } = await supabase.storage.from("scans").download(path);
  if (error || !data) throw new Error("Couldn't read a scanned page.");
  return createImageBitmap(data);
}

/** Confirms a checked upload. Refuses if this test is already being confirmed in this tab (confirm-lock.ts). */
export function confirmSplit(input: Input) {
  return oneConfirmAtATime(input.assessment.id, () => confirmOnce(input));
}

async function confirmOnce({ assessment, paper, batch, pages, questions, regions, paperPages, enqueue, onProgress, reopenBlankKeys = new Set() }: Input) {
  const template = paper.layout_mode === "template";
  const byStudent = new Map<string, BatchPage[]>();
  for (const p of pages) if (p.student_id && p.kind && ANSWER_KINDS.has(p.kind)) byStudent.set(p.student_id, [...(byStudent.get(p.student_id) ?? []), p]);
  const regionsByQ = new Map<string, Region[]>();
  // Regions of one question that overlap or nearly touch are cropped as one image.
  const mergedRegions = mergeQuestionRegions(regions);
  for (const r of mergedRegions) regionsByQ.set(r.question_id, [...(regionsByQ.get(r.question_id) ?? []), r]);
  const pageAspect = new Map(paperPages.map((p) => [p.page_number, p.width && p.height ? p.height / p.width : 297 / 210]));
  const jobs: { scriptId: string; payload: Record<string, unknown> }[] = [];
  const scriptIds: string[] = [];
  let n = 0;

  for (const [studentId, list] of byStudent) {
    onProgress(`Preparing script ${++n} of ${byStudent.size}…`);
    // A student's pages can come from two uploads (upload-group.ts): order by page number, then scan order.
    list.splice(0, list.length, ...orderPages(list));
    const { data: script, error } = await supabase.from("scripts")
      .upsert({ teacher_id: assessment.teacher_id, assessment_id: assessment.id, student_id: studentId, status: "pending", error: null, run_started_at: new Date().toISOString() }, { onConflict: "assessment_id,student_id" })
      .select("id").single();
    if (error || !script) throw new Error("Couldn't create a script.");
    scriptIds.push(script.id);
    await Promise.all([
      supabase.from("answer_crops").delete().eq("script_id", script.id),
      supabase.from("answers").delete().eq("script_id", script.id),
    ]);
    await supabase.from("script_pages").delete().eq("script_id", script.id);
    const { data: sp, error: spErr } = await supabase.from("script_pages")
      .insert(list.map((p) => ({ teacher_id: assessment.teacher_id, script_id: script.id, batch_page_id: p.id, template_page_number: p.template_page_number, image_path: p.image_path, thumb_path: p.thumb_path })))
      .select("id, batch_page_id, template_page_number");
    if (spErr || !sp) throw new Error("Couldn't save the script pages.");

    const autoBlank = new Set<string>();
    // Front pages, where students write their names, are only ever used with every mark outside the answer
    // boxes whited out (anonymity.ts). A front page that could not be cleaned gets tight crops and no whole-page images.
    const fronts = frontPages(regions.map((r) => r.page_number));
    const cleaned = new Map<string, HTMLCanvasElement>();
    const uncleaned = new Set<string>();
    if (template) {
      const pageFor = new Map<number, BatchPage>();
      for (const p of list) if (p.template_page_number != null && !pageFor.has(p.template_page_number)) pageFor.set(p.template_page_number, p);
      const images = new Map<string, ImageBitmap>();
      const blanks = new Map<number, ImageBitmap>();
      const blankSigs = new Map<number, Signature>();
      const inks = new Map<string, ReturnType<typeof pageInk>>();
      const crops = [];
      for (const q of questions) {
        const rs = regionsByQ.get(q.id) ?? [];
        for (let ri = 0; ri < rs.length; ri++) {
          const region = rs[ri]!;
          const page = pageFor.get(region.page_number);
          if (!page?.image_path) continue;
          const aspect = pageAspect.get(region.page_number) ?? 297 / 210;
          const paperPage = paperPages.find((p) => p.page_number === region.page_number);
          let blank = blanks.get(region.page_number);
          if (!blank && paperPage?.url) { blank = await createImageBitmap(await (await fetch(paperPage.url)).blob()); blanks.set(region.page_number, blank); }
          let raw = images.get(page.id);
          if (!raw) {
            raw = await loadImage(page.image_path!);
            if (blank && !wrongPrintedPage(page)) {
              let blankSig = blankSigs.get(region.page_number);
              if (!blankSig) { blankSig = signatureOf(blank); blankSigs.set(region.page_number, blankSig); }
              const turned = await turnedIfUpsideDown(page, raw, blankSig).catch(() => null);
              if (turned) { raw.close(); raw = turned; }
            }
            images.set(page.id, raw);
          }
          const front = fronts.has(region.page_number);
          let r = region;
          let ink: ReturnType<typeof pageInk> | undefined;
          if (blank && !wrongPrintedPage(page)) {
            ink = inks.get(page.id);
            if (!ink) { ink = pageInk(raw, blank, page, paper, aspect, assessment.marked_by_teacher); inks.set(page.id, ink); }
            // The answer box grows to take in writing that ran past the printed box, except on a front page,
            // where writing near a box may be the student's name. It never shrinks.
            if (!front) r = fittedRegion(region, mergedRegions, ink.blobs);
          }
          if (front && !cleaned.has(page.id) && !uncleaned.has(page.id)) {
            const c = ink ? cleanFrontPage(raw, page, ink, mergedRegions.filter((x) => x.page_number === region.page_number), paper, aspect) : null;
            if (c) cleaned.set(page.id, c); else uncleaned.add(page.id);
          }
          const img: ImageBitmap | HTMLCanvasElement = cleaned.get(page.id) ?? raw;
          // A page without a QR stamp is lined up by its print, so its crop lands where the answer is.
          const rect = alignedRegion(page, r, paper, aspect, ink?.alignment);
          const c = renderAnswerCrop(img, img.width, img.height, rect);
          let flags = qualityFlags(c, wrongPrintedPage(page));
          // A box that grew has ink of its own, so it is read whatever the blank check makes of the bigger image.
          if (blank && !flags.includes("wrong_page") && !reopenBlankKeys.has(`${studentId}:${q.id}`) && !grewToInk(region, r)) {
            const blankCrop = renderAnswerCrop(blank, blank.width, blank.height, { x: r.x, y: r.y, w: r.w, h: r.h });
            if (autoBlankCrop(c, blankCrop)) flags = [...flags, "auto_blank"];
          }
          // The blank check above looks at the boxes alone; the image kept for a tick-box question also takes in the options' wording beside them.
          const shown = q.type === "multiple_choice" ? renderAnswerCrop(img, img.width, img.height, tickBoxRect(rect)) : c;
          const path = `${assessment.teacher_id}/${script.id}/${q.id}_${ri}.jpg`;
          const { error: upErr } = await supabase.storage.from("crops").upload(path, await toBlob(shown, 0.85), { upsert: true, contentType: "image/jpeg" });
          if (upErr) throw new Error("Couldn't save a crop.");
          crops.push({ teacher_id: assessment.teacher_id, script_id: script.id, question_id: q.id, page_number: region.page_number, region_index: ri, image_path: path, flags });
        }
      }
      images.forEach((i) => i.close());
      blanks.forEach((i) => i.close());
      if (crops.length) {
        const { error: cErr } = await supabase.from("answer_crops").insert(crops);
        if (cErr) throw new Error("Couldn't save the crops.");
      }
      for (const q of questions) {
        if (allCropsBlank(crops.filter((c) => c.question_id === q.id))) autoBlank.add(q.id);
      }
    }

    // Whole-page halves support booklet reading and template fallback. RedPen-printed pages lose their
    // identity bands; ordinary pages are sent whole so printed question numbers stay visible.
    const identityBand = hasIdentityBand(list.map((p) => p.kind));
    const regionPages = new Set(regions.map((r) => r.page_number));
    let prevContext: string | null = null;
    const firstPage = [...sp].sort((a, b) => list.findIndex((p) => p.id === a.batch_page_id) - list.findIndex((p) => p.id === b.batch_page_id))[0]?.id;
    for (const s of sp) {
      if (template && (s.template_page_number == null || !regionPages.has(s.template_page_number))) continue;
      const bp = list.find((p) => p.id === s.batch_page_id);
      if (!bp?.image_path) continue;
      // A paper read as whole pages has no blank paper to clean a page against, so a student's first page,
      // where they write their name, is never sent: its questions come back as "answer not found" for the teacher.
      if (!template && s.id === firstPage) { prevContext = null; continue; }
      // A front page that could not be cleaned is read from its answer boxes alone.
      if (template && uncleaned.has(bp.id)) { jobs.push({ scriptId: script.id, payload: { script_page_id: s.id, template_page_number: s.template_page_number } }); prevContext = null; continue; }
      const img: ImageBitmap | HTMLCanvasElement = cleaned.get(bp.id) ?? await loadImage(bp.image_path);
      const half = async (from: number, to: number, tag: string) => {
        const c = document.createElement("canvas");
        const { y, h } = bandRows({ from, to }, img.height);
        c.width = img.width; c.height = h;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(img, 0, y, img.width, h, 0, 0, c.width, h);
        // An untouched canvas is transparent. If the browser drew nothing, stop here rather than send a black image to be read.
        if (ctx.getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3] === 0) throw new Error("Couldn't prepare a page image. Please try again, or use a different browser.");
        const path = `${assessment.teacher_id}/${script.id}/page_${s.id}_${tag}.jpg`;
        const { error: upErr } = await supabase.storage.from("crops").upload(path, await toBlob(c, 0.85), { upsert: true, contentType: "image/jpeg" });
        if (upErr) throw new Error("Couldn't save a page image.");
        return path;
      };
      const bands = wholePageBands(identityBand);
      const top_path = await half(bands.top.from, bands.top.to, "top");
      const bottom_path = await half(bands.bottom.from, bands.bottom.to, "bottom");
      jobs.push({ scriptId: script.id, payload: { script_page_id: s.id, template_page_number: s.template_page_number, top_path, bottom_path, ...(prevContext ? { prev_context_path: prevContext } : {}) } });
      // Whole-page reading only: keep a small copy of this page's end for the reader of the next page.
      prevContext = null;
      if (!template) {
        const c = document.createElement("canvas");
        const { y, h } = bandRows(bands.bottom, img.height);
        c.width = Math.min(CONTEXT_WIDTH, img.width); c.height = Math.max(1, Math.round(h * (c.width / img.width)));
        c.getContext("2d")!.drawImage(img, 0, y, img.width, h, 0, 0, c.width, c.height);
        const path = `${assessment.teacher_id}/${script.id}/page_${s.id}_context.jpg`;
        if (!(await supabase.storage.from("crops").upload(path, await toBlob(c, 0.8), { upsert: true, contentType: "image/jpeg" })).error) prevContext = path;
      }
      if ("close" in img && typeof img.close === "function") img.close();
    }
    cleaned.clear();

    // Every row carries the same fields. Rows inserted together with different fields have the missing ones sent
    // as null, and a null transcription is refused, so one untouched answer stopped the whole class being confirmed.
    const { data: insertedAnswers, error: aErr } = await supabase.from("answers").insert(questions.map((q) => newAnswerRow(assessment.teacher_id, script.id, q.id, autoBlank.has(q.id)))).select("id, question_id");
    if (aErr) throw new Error("Couldn't create the answers.");
    const ruleRows = (insertedAnswers ?? []).filter((a) => autoBlank.has(a.question_id)).map((a) => noInkPass(assessment.teacher_id, a.id));
    if (ruleRows.length) await supabase.from("passes").insert(ruleRows);
  }

  onProgress("Queueing reading…");
  const seen = new Set<string>();
  const unique = jobs.filter((j) => { const k = `${j.scriptId}:${j.payload["script_page_id"]}`; return seen.has(k) ? false : (seen.add(k), true); });
  await enqueue(unique);
  // A script none of whose pages produced a reading job would wait in "reading" for ever. Say so instead.
  const statuses = partitionScriptsByReadingJobs(scriptIds, unique);
  if (statuses.error.length) await supabase.from("scripts").update({ status: "error", error: NO_READING_JOBS_MESSAGE }).in("id", statuses.error);
  if (statuses.reading.length) await supabase.from("scripts").update({ status: "reading", error: null }).in("id", statuses.reading);
  await supabase.from("batches").update({ status: "confirmed" }).eq("id", batch.id);
  return { scripts: scriptIds.length, jobs: unique.length };
}
