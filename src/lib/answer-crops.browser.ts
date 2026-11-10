/** Shared crop rendering and quality checks for preview and final AI images. */
import type { BatchPage, Paper, PaperPage, Question, Region } from "./data";
import { cropQualityFlags } from "./scan-analysis";
import { clampRect, mergeQuestionRegions, paddedRect } from "./regions";
import { alignRect, computeAlignment, stampRect, type StampCorner } from "./stamp";
import { isAutoBlank, newInkMetrics } from "./blank-diff";

export const AI_IMAGE_MAX = 1600;

interface QrBox { box: { x: number; y: number; w: number; h: number } | null; payload: { t: string; p?: number } | null }

export function renderAnswerCrop(img: CanvasImageSource, sourceW: number, sourceH: number, rect: { x: number; y: number; w: number; h: number }) {
  const pad = paddedRect(clampRect(rect));
  const sourceCropW = Math.max(1, Math.round(pad.w * sourceW));
  const sourceCropH = Math.max(1, Math.round(pad.h * sourceH));
  const scale = Math.min(1, AI_IMAGE_MAX / Math.max(sourceCropW, sourceCropH));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(sourceCropW * scale));
  c.height = Math.max(1, Math.round(sourceCropH * scale));
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, pad.x * sourceW, pad.y * sourceH, sourceCropW, sourceCropH, 0, 0, c.width, c.height);
  return c;
}

function analysisPixels(source: HTMLCanvasElement) {
  const scale = Math.min(1, 240 / source.width);
  const c = document.createElement("canvas");
  c.width = Math.max(5, Math.round(source.width * scale));
  c.height = Math.max(5, Math.round(source.height * scale));
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return { data: ctx.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
}

/** True only when all visible new-ink checks are below the conservative blank threshold. */
export function autoBlankCrop(scan: HTMLCanvasElement, blank: HTMLCanvasElement): boolean {
  const s = analysisPixels(scan), b = analysisPixels(blank);
  if (s.w !== b.w || s.h !== b.h) return false;
  return isAutoBlank(newInkMetrics(s.data, b.data, s.w, s.h));
}

export function qualityFlags(c: HTMLCanvasElement, wrongPage: boolean) {
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const flags = cropQualityFlags(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
  return wrongPage ? [...flags, "wrong_page"] : flags;
}

export function alignedRegion(page: BatchPage, region: Region, paper: Paper, aspect: number) {
  const rect = { x: region.x, y: region.y, w: region.w, h: region.h };
  const box = (page.qr_payload as unknown as QrBox | null)?.box;
  return page.kind === "personalised" && box
    ? alignRect(rect, computeAlignment(stampRect(paper.stamp_corner as StampCorner, aspect), box))
    : rect;
}

export function wrongPrintedPage(page: BatchPage) {
  const payload = (page.qr_payload as unknown as QrBox | null)?.payload;
  return payload?.t === "p" && payload.p != null && page.template_page_number != null && payload.p !== page.template_page_number;
}

export interface CropPreview { questionId: string; number: string; regionIndex: number; pageNumber: number; url: string; flags: string[] }

/** Build the same crops locally before confirmation; no student data is uploaded by this preview step. */
export async function previewAnswerCrops({ pages, questions, regions, paper, paperPages }: {
  pages: (BatchPage & { url: string | null })[]; questions: Question[]; regions: Region[]; paper: Paper; paperPages: PaperPage[];
}): Promise<CropPreview[]> {
  const pageFor = new Map<number, BatchPage & { url: string | null }>();
  for (const p of pages) if (p.template_page_number != null && !pageFor.has(p.template_page_number)) pageFor.set(p.template_page_number, p);
  const aspects = new Map(paperPages.map((p) => [p.page_number, p.width && p.height ? p.height / p.width : 297 / 210]));
  const images = new Map<string, ImageBitmap>();
  const blanks = new Map<number, ImageBitmap>();
  const out: CropPreview[] = [];
  try {
    const merged = mergeQuestionRegions(regions);
    for (const q of questions) for (const [regionIndex, r] of merged.filter((x) => x.question_id === q.id).entries()) {
      const page = pageFor.get(r.page_number);
      if (!page?.url) continue;
      let img = images.get(page.id);
      if (!img) {
        const blob = await (await fetch(page.url)).blob();
        img = await createImageBitmap(blob); images.set(page.id, img);
      }
      const rect = alignedRegion(page, r, paper, aspects.get(r.page_number) ?? 297 / 210);
      const c = renderAnswerCrop(img, img.width, img.height, rect);
      let flags = qualityFlags(c, wrongPrintedPage(page));
      const paperPage = paperPages.find((p) => p.page_number === r.page_number);
      if (paperPage?.url && !flags.includes("wrong_page")) {
        let blank = blanks.get(r.page_number);
        if (!blank) { blank = await createImageBitmap(await (await fetch(paperPage.url)).blob()); blanks.set(r.page_number, blank); }
        const blankCrop = renderAnswerCrop(blank, blank.width, blank.height, { x: r.x, y: r.y, w: r.w, h: r.h });
        if (autoBlankCrop(c, blankCrop)) flags = [...flags, "auto_blank"];
      }
      const blob = await new Promise<Blob>((resolve, reject) => c.toBlob((b) => b ? resolve(b) : reject(new Error("Couldn't preview crop")), "image/jpeg", 0.85));
      out.push({ questionId: q.id, number: q.number, regionIndex, pageNumber: r.page_number, url: URL.createObjectURL(blob), flags });
    }
  } finally {
    images.forEach((i) => i.close());
    blanks.forEach((i) => i.close());
  }
  return out;
}
