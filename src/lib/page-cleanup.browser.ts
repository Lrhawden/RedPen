/** Browser-only page recovery. OpenCV is imported only when a page needs clean-up. */
import { supabase } from "@/integrations/supabase/client";
import type { BatchPage } from "./data";
import { detectQr } from "./qr-detect";
import { parseQr } from "./qr-payload";
import { boxOf, isBlank, turnedImagePath, turnedPageInfo, type Pt } from "./scan-analysis";
import { stampRect, type StampCorner } from "./stamp";

type Cv = any;
type Corners = { tl: Pt; tr: Pt; br: Pt; bl: Pt };

let cvPromise: Promise<Cv> | null = null;
function openCv(): Promise<Cv> {
  cvPromise ??= import("@techstark/opencv-js").then(async (m) => {
    const loaded = m.default as unknown as Cv | Promise<Cv>;
    const cv = await loaded;
    if (cv.Mat) return cv;
    return new Promise<Cv>((resolve) => { cv.onRuntimeInitialized = () => resolve(cv); });
  });
  return cvPromise;
}

export function canvasBlob(c: HTMLCanvasElement, quality = 0.88) {
  return new Promise<Blob>((resolve, reject) => c.toBlob((b) => b ? resolve(b) : reject(new Error("Couldn't encode page")), "image/jpeg", quality));
}

export function cropCanvas(src: HTMLCanvasElement, x: number, w: number) {
  const c = document.createElement("canvas");
  c.width = w; c.height = src.height;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, x, 0, w, src.height, 0, 0, w, src.height);
  return c;
}

export function splitPageCanvases(src: HTMLCanvasElement) {
  const mid = Math.round(src.width / 2);
  return [cropCanvas(src, 0, mid), cropCanvas(src, mid, src.width - mid)];
}

function ordered(points: Pt[]): Corners {
  const sum = (p: Pt) => p.x + p.y, diff = (p: Pt) => p.y - p.x;
  return {
    tl: points.reduce((a, p) => sum(p) < sum(a) ? p : a),
    br: points.reduce((a, p) => sum(p) > sum(a) ? p : a),
    tr: points.reduce((a, p) => diff(p) < diff(a) ? p : a),
    bl: points.reduce((a, p) => diff(p) > diff(a) ? p : a),
  };
}

/** Correct to an upright A4 canvas using QR corners, or detected paper edges. */
export async function cleanUpPage(src: HTMLCanvasElement, qrCorners?: Corners | null, stampCorner: StampCorner = "top_right") {
  const cv = await openCv();
  const input = cv.imread(src);
  const output = document.createElement("canvas");
  output.width = 1400; output.height = 1980;
  let small: Cv | null = null, grey: Cv | null = null, edges: Cv | null = null, contours: Cv | null = null, hierarchy: Cv | null = null, matrix: Cv | null = null, dst: Cv | null = null;
  try {
    let points: Pt[];
    if (qrCorners) {
      points = [qrCorners.tl, qrCorners.tr, qrCorners.br, qrCorners.bl];
    } else {
      const scale = Math.min(1, 900 / Math.max(src.width, src.height));
      small = new cv.Mat(); grey = new cv.Mat(); edges = new cv.Mat(); contours = new cv.MatVector(); hierarchy = new cv.Mat();
      cv.resize(input, small, new cv.Size(Math.round(src.width * scale), Math.round(src.height * scale)), 0, 0, cv.INTER_AREA);
      cv.cvtColor(small, grey, cv.COLOR_RGBA2GRAY);
      cv.GaussianBlur(grey, grey, new cv.Size(5, 5), 0);
      cv.Canny(grey, edges, 50, 150);
      cv.findContours(edges, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
      let best: Pt[] | null = null, bestArea = small.rows * small.cols * 0.2;
      for (let i = 0; i < contours.size(); i++) {
        const contour = contours.get(i);
        const perimeter = cv.arcLength(contour, true);
        const approx = new cv.Mat();
        cv.approxPolyDP(contour, approx, perimeter * 0.02, true);
        const area = cv.contourArea(approx);
        if (approx.rows === 4 && area > bestArea) {
          bestArea = area;
          best = Array.from({ length: 4 }, (_, k) => ({ x: approx.data32S[k * 2]! / scale, y: approx.data32S[k * 2 + 1]! / scale }));
        }
        approx.delete(); contour.delete();
      }
      if (!best) throw new Error("Couldn't find all four paper edges. Retake the photo with the whole page visible.");
      const o = ordered(best);
      points = [o.tl, o.tr, o.br, o.bl];
    }
    const target = qrCorners
      ? (() => {
        const r = stampRect(stampCorner, output.height / output.width);
        const x = r.x * output.width, y = r.y * output.height, w = r.w * output.width, h = r.h * output.height;
        return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
      })()
      : [{ x: 0, y: 0 }, { x: output.width, y: 0 }, { x: output.width, y: output.height }, { x: 0, y: output.height }];
    const from = cv.matFromArray(4, 1, cv.CV_32FC2, points.flatMap((p) => [p.x, p.y]));
    const to = cv.matFromArray(4, 1, cv.CV_32FC2, target.flatMap((p) => [p.x, p.y]));
    matrix = cv.getPerspectiveTransform(from, to);
    dst = new cv.Mat();
    cv.warpPerspective(input, dst, matrix, new cv.Size(output.width, output.height), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255));
    cv.imshow(output, dst);
    from.delete(); to.delete();
    return output;
  } finally {
    input.delete(); dst?.delete(); matrix?.delete(); hierarchy?.delete(); contours?.delete(); edges?.delete(); grey?.delete(); small?.delete();
  }
}

async function bitmapCanvas(blob: Blob) {
  const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
  const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext("2d")!; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bmp, 0, 0); bmp.close();
  return c;
}

function qrInfo(c: HTMLCanvasElement) {
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  const hit = detectQr(data, c.width, c.height);
  const payload = parseQr(hit?.text);
  return { payload, box: hit ? boxOf([hit.corners.tl, hit.corners.tr, hit.corners.br, hit.corners.bl], c.width, c.height) : null, corners: hit?.corners ?? null, blank: hit ? false : isBlank(data, c.width, c.height) };
}

async function uploadPage(path: string, c: HTMLCanvasElement) {
  const { error } = await supabase.storage.from("scans").upload(path, await canvasBlob(c), { upsert: true, contentType: "image/jpeg" });
  if (error) throw new Error("Couldn't save the cleaned page.");
}

/** Manual left/right split for a landscape page whose gutter was not clear enough to automate. */
export async function splitBatchPage(page: BatchPage) {
  if (!page.image_path) throw new Error("This page has no image.");
  const { data: rows } = await supabase.from("batch_pages").select("*").eq("batch_id", page.batch_id).order("page_index", { ascending: false });
  const { data: blob, error } = await supabase.storage.from("scans").download(page.image_path);
  if (error || !blob) throw new Error("Couldn't read the scanned page.");
  const halves = splitPageCanvases(await bitmapCanvas(blob));
  const left = halves[0]!, right = halves[1]!;
  const leftInfo = qrInfo(left), rightInfo = qrInfo(right);
  // A half with nothing on it is filed as blank and takes no page number, so the teacher does not have to mark it.
  const numbered = page.template_page_number != null && !leftInfo.blank && !rightInfo.blank;
  for (const row of rows ?? []) {
    if (row.page_index <= page.page_index) continue;
    const renumber = numbered && row.student_id === page.student_id && row.template_page_number != null && row.template_page_number > page.template_page_number!;
    await supabase.from("batch_pages").update({ page_index: row.page_index + 1, ...(renumber ? { template_page_number: row.template_page_number! + 1 } : {}) }).eq("id", row.id);
  }
  await uploadPage(page.image_path, left);
  const rightPath = page.image_path.replace(/\.jpg$/i, "-right.jpg");
  await uploadPage(rightPath, right);
  const cleanFlags = page.flags.filter((f) => !["possible_spread", "cleanup_failed"].includes(f));
  await supabase.from("batch_pages").update({
    flags: cleanFlags, qr_payload: leftInfo as never,
    ...(leftInfo.blank ? { kind: "blank", template_page_number: null } : {}),
  }).eq("id", page.id);
  const rightNumber = rightInfo.blank || page.template_page_number == null ? null : page.template_page_number + (numbered ? 1 : 0);
  const { error: insertError } = await supabase.from("batch_pages").insert({
    teacher_id: page.teacher_id, batch_id: page.batch_id, page_index: page.page_index + 1, image_path: rightPath,
    kind: rightInfo.blank ? "blank" : page.kind === "personalised" ? "answer" : page.kind, student_id: page.student_id, template_page_number: rightNumber,
    rotation: 0, flags: cleanFlags, qr_payload: rightInfo as never,
  });
  if (insertError) throw new Error("Couldn't save the second page.");
}

/** Retry clean-up from Check the split, preserving the existing assignment. */
export async function cleanUpBatchPage(page: BatchPage, stampCorner: StampCorner) {
  if (!page.image_path) throw new Error("This page has no image.");
  const { data: blob, error } = await supabase.storage.from("scans").download(page.image_path);
  if (error || !blob) throw new Error("Couldn't read the scanned page.");
  const old = page.qr_payload as unknown as { corners?: Corners | null } | null;
  const cleaned = await cleanUpPage(await bitmapCanvas(blob), old?.corners, stampCorner);
  await uploadPage(page.image_path, cleaned);
  const { error: updateError } = await supabase.from("batch_pages").update({ flags: page.flags.filter((f) => f !== "cleanup_failed"), qr_payload: qrInfo(cleaned) as never }).eq("id", page.id);
  if (updateError) throw new Error("Couldn't save the cleaned page.");
}

/** The image turned clockwise by `deg`. */
function turnedCanvas(src: CanvasImageSource & { width: number; height: number }, deg: 90 | 180 | 270 = 180) {
  const c = document.createElement("canvas");
  c.width = deg === 180 ? src.width : src.height; c.height = deg === 180 ? src.height : src.width;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

function smallCopy(src: HTMLCanvasElement, width: number) {
  const c = document.createElement("canvas");
  c.width = Math.min(width, src.width); c.height = Math.round((src.height / src.width) * c.width);
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

type TurnablePage = Pick<BatchPage, "id" | "image_path" | "thumb_path" | "rotation" | "qr_payload"> & { flags?: string[] };

/**
 * Turns a stored page upside down: the page whose QR stamp could not be read and whose print did not say
 * which way up it was, so it was kept as it came through the scanner. The turned image is saved under a new
 * name (the old one could still be shown from a cached copy), the page row and any script page made from it
 * point at it, and the old image is removed. `image` is the page already loaded, if the caller has it.
 * A page turned by hand is marked so (qr_payload.hand_turned) and confirming never turns it back.
 * Returns the page's new fields and the turned image.
 */
export async function turnBatchPage(page: TurnablePage, image?: CanvasImageSource & { width: number; height: number }, opts: { byHand?: boolean; deg?: 90 | 180 | 270 } = {}) {
  const deg = opts.deg ?? 180;
  if (!page.image_path) throw new Error("This page has no image.");
  let src = image;
  if (!src) {
    const { data: blob, error } = await supabase.storage.from("scans").download(page.image_path);
    if (error || !blob) throw new Error("Couldn't read the scanned page.");
    src = await bitmapCanvas(blob);
  }
  const turned = turnedCanvas(src, deg);
  const stamp = Date.now();
  const image_path = turnedImagePath(page.image_path, stamp);
  const thumb_path = page.thumb_path ? turnedImagePath(page.thumb_path, stamp) : null;
  await uploadPage(image_path, turned);
  if (thumb_path) await supabase.storage.from("scans").upload(thumb_path, await canvasBlob(smallCopy(turned, 400), 0.8), { upsert: true, contentType: "image/jpeg" });
  const info = turnedPageInfo(page.qr_payload as unknown as { corners?: Corners | null; box?: { x: number; y: number; w: number; h: number } | null } | null, src.width, src.height, deg);
  const fields = {
    image_path, thumb_path, rotation: ((page.rotation ?? 0) + deg) % 360,
    qr_payload: (opts.byHand ? { ...(info ?? {}), hand_turned: true } : info) as BatchPage["qr_payload"],
  };
  // A page turned by hand has been looked at: it no longer asks to be checked.
  const flags = opts.byHand && page.flags ? { flags: page.flags.filter((f) => f !== "orientation_unsure") } : {};
  const { error: rowError } = await supabase.from("batch_pages").update({ ...fields, ...flags }).eq("id", page.id);
  if (rowError) {
    await supabase.storage.from("scans").remove([image_path, ...(thumb_path ? [thumb_path] : [])]);
    throw new Error("Couldn't save the turned page.");
  }
  const { error: scriptError } = await supabase.from("script_pages").update({ image_path, thumb_path }).eq("batch_page_id", page.id);
  // The old image goes only once nothing points at it.
  if (!scriptError) await supabase.storage.from("scans").remove([page.image_path, ...(page.thumb_path ? [page.thumb_path] : [])]);
  return { fields, image: turned };
}
