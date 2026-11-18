/** Shared crop rendering and quality checks for preview and final AI images. */
import type { BatchPage, Paper, PaperPage, Question, Region } from "./data";
import { cropQualityFlags } from "./scan-analysis";
import { clampRect, mergeQuestionRegions, paddedRect, tickBoxRect } from "./regions";
import { alignRect, computeAlignment, stampRect, type Alignment, type StampCorner } from "./stamp";
import { estimatePageAlignment } from "./page-align";
import { isAutoBlank, newInkMetrics } from "./blank-diff";
import { fitToInk, grewToInk, inkBlobs, inkMask, insideAny, type Blob as InkBlob } from "./ink-fit";
import { isRedInk } from "./teacher-marks";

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

/** The alignment a page's own QR stamp gives, or null for a page without one (see page-align.ts for those). */
export function stampAlignment(page: BatchPage, paper: Paper, aspect: number): Alignment | null {
  const box = (page.qr_payload as unknown as QrBox | null)?.box;
  return page.kind === "personalised" && box ? computeAlignment(stampRect(paper.stamp_corner as StampCorner, aspect), box) : null;
}

/**
 * Where an answer box on the paper lands on this scan: by the page's QR stamp when it has one, else by
 * `fallback` (the alignment found by matching the page's print, pageInk), else as drawn.
 */
export function alignedRegion(page: BatchPage, region: Region, paper: Paper, aspect: number, fallback?: Alignment | null) {
  const rect = { x: region.x, y: region.y, w: region.w, h: region.h };
  const a = stampAlignment(page, paper, aspect) ?? fallback ?? null;
  return a ? alignRect(rect, a) : rect;
}

/** Width of the grid a page is compared on: about half a millimetre a cell on A4. */
const INK_GRID_W = 420;
/** The page's outer strip, where scanner shadows and staple marks live, is never treated as writing. */
const EDGE = 0.03;

/**
 * The writing the student added to one page, as blobs in the paper's own coordinates, and how the
 * page lines up with the paper. A page with a QR stamp is lined up by it; any other page (a booklet
 * printed smaller and shifted, a plain photocopy) is lined up by matching its print against the blank
 * paper (estimatePageAlignment), and that alignment is returned so its answer crops land in the same
 * place. The stamp and its name label, the page edge and (on a teacher-marked test) red pen are left out.
 */
export function pageInk(scan: CanvasImageSource & { width: number; height: number }, blank: CanvasImageSource & { width: number; height: number }, page: BatchPage, paper: Paper, aspect: number, ignoreRed = false): { blobs: InkBlob[]; alignment: Alignment | null } {
  const W = INK_GRID_W, H = Math.max(1, Math.round(INK_GRID_W * aspect));
  const fromStamp = stampAlignment(page, paper, aspect);
  const grid = (img: CanvasImageSource & { width: number; height: number }, r: { x: number; y: number; w: number; h: number }) => {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(img, r.x * img.width, r.y * img.height, r.w * img.width, r.h * img.height, 0, 0, W, H);
    return ctx.getImageData(0, 0, W, H).data;
  };
  const greyOf = (d: Uint8ClampedArray) => { const g = new Uint8Array(W * H); for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = 0.299 * d[p]! + 0.587 * d[p + 1]! + 0.114 * d[p + 2]!; return g; };
  const full = { x: 0, y: 0, w: 1, h: 1 };
  const bg = greyOf(grid(blank, full));
  let alignment = fromStamp;
  if (!alignment) {
    const found = estimatePageAlignment(greyOf(grid(scan, full)), bg, W, H);
    alignment = found.sx === 1 && found.sy === 1 && found.dx === 0 && found.dy === 0 ? null : found;
  }
  const s = grid(scan, alignment ? alignRect(full, alignment) : full);
  const sg = greyOf(s), red = new Uint8Array(W * H);
  if (ignoreRed) for (let i = 0, p = 0; i < sg.length; i++, p += 4) if (isRedInk(s[p]!, s[p + 1]!, s[p + 2]!)) red[i] = 1;
  const stamp = stampRect(paper.stamp_corner as StampCorner, aspect);
  // The student's name is printed beside the QR, on the side away from the page edge.
  const label = paper.stamp_corner === "top_left" ? { ...stamp, w: stamp.w * 3.8 } : { ...stamp, x: stamp.x - stamp.w * 2.8, w: stamp.w * 3.8 };
  const skipStamp = page.kind === "personalised" ? insideAny([label], W, H) : () => false;
  const skip = (x: number, y: number) => red[y * W + x] === 1 || x < EDGE * W || x > (1 - EDGE) * W || y < EDGE * H || y > (1 - EDGE) * H || skipStamp(x, y);
  return { blobs: inkBlobs(inkMask(sg, bg, W, H, skip), W, H), alignment };
}

/**
 * One answer box fitted to the student's writing on its page (see ink-fit.ts): grown to take in
 * writing that ran outside it. It never shrinks: only dark ink is found, so shrinking to it cut
 * faint pencil lines out of the image the readers see.
 * `pageRegions` are all the answer boxes on that page, so writing goes to the nearest one.
 */
export function fittedRegion<R extends Region>(r: R, pageRegions: Region[], blobs: InkBlob[]): R {
  const others = pageRegions.filter((o) => o !== r && o.page_number === r.page_number);
  const fit = fitToInk(r, others, blobs, { shrink: false });
  return { ...r, ...fit };
}

export function wrongPrintedPage(page: BatchPage) {
  const payload = (page.qr_payload as unknown as QrBox | null)?.payload;
  return payload?.t === "p" && payload.p != null && page.template_page_number != null && payload.p !== page.template_page_number;
}

export interface CropPreview { questionId: string; number: string; regionIndex: number; pageNumber: number; url: string; flags: string[] }

/** Build the same crops locally before confirmation; no student data is uploaded by this preview step. */
export async function previewAnswerCrops({ pages, questions, regions, paper, paperPages, markedByTeacher = false }: {
  pages: (BatchPage & { url: string | null })[]; questions: Question[]; regions: Region[]; paper: Paper; paperPages: PaperPage[]; markedByTeacher?: boolean;
}): Promise<CropPreview[]> {
  const pageFor = new Map<number, BatchPage & { url: string | null }>();
  for (const p of pages) if (p.template_page_number != null && !pageFor.has(p.template_page_number)) pageFor.set(p.template_page_number, p);
  const aspects = new Map(paperPages.map((p) => [p.page_number, p.width && p.height ? p.height / p.width : 297 / 210]));
  const images = new Map<string, ImageBitmap>();
  const blanks = new Map<number, ImageBitmap>();
  const inks = new Map<string, ReturnType<typeof pageInk>>();
  const out: CropPreview[] = [];
  try {
    const merged = mergeQuestionRegions(regions);
    for (const q of questions) for (const [regionIndex, region] of merged.filter((x) => x.question_id === q.id).entries()) {
      const page = pageFor.get(region.page_number);
      if (!page?.url) continue;
      let img = images.get(page.id);
      if (!img) {
        const blob = await (await fetch(page.url)).blob();
        img = await createImageBitmap(blob); images.set(page.id, img);
      }
      const aspect = aspects.get(region.page_number) ?? 297 / 210;
      const paperPage = paperPages.find((p) => p.page_number === region.page_number);
      let blank = blanks.get(region.page_number);
      if (!blank && paperPage?.url) { blank = await createImageBitmap(await (await fetch(paperPage.url)).blob()); blanks.set(region.page_number, blank); }
      // Grow the box to take in writing that ran outside it, unless the page is the wrong one.
      let r = region;
      let ink: ReturnType<typeof pageInk> | undefined;
      if (blank && !wrongPrintedPage(page)) {
        ink = inks.get(page.id);
        if (!ink) { ink = pageInk(img, blank, page, paper, aspect, markedByTeacher); inks.set(page.id, ink); }
        r = fittedRegion(region, merged, ink.blobs);
      }
      const rect = alignedRegion(page, r, paper, aspect, ink?.alignment);
      const c = renderAnswerCrop(img, img.width, img.height, rect);
      let flags = qualityFlags(c, wrongPrintedPage(page));
      // As at confirmation: a box that grew has ink of its own and is never shown as blank.
      if (blank && !flags.includes("wrong_page") && !grewToInk(region, r)) {
        const blankCrop = renderAnswerCrop(blank, blank.width, blank.height, { x: r.x, y: r.y, w: r.w, h: r.h });
        if (autoBlankCrop(c, blankCrop)) flags = [...flags, "auto_blank"];
      }
      // A tick-box question is shown with its options' wording, as it will be read (tickBoxRect).
      const shown = q.type === "multiple_choice" ? renderAnswerCrop(img, img.width, img.height, tickBoxRect(rect)) : c;
      const blob = await new Promise<Blob>((resolve, reject) => shown.toBlob((b) => b ? resolve(b) : reject(new Error("Couldn't preview crop")), "image/jpeg", 0.85));
      out.push({ questionId: q.id, number: q.number, regionIndex, pageNumber: region.page_number, url: URL.createObjectURL(blob), flags });
    }
  } finally {
    images.forEach((i) => i.close());
    blanks.forEach((i) => i.close());
  }
  return out;
}
