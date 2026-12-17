/**
 * Scans that arrive in several files. Pure; no I/O.
 *
 * A school scanner takes a few papers at a time, so one class arrives as several PDFs. Each used to
 * become its own upload, with its own split check, and confirming a later upload replaced a student's
 * whole paper with only the pages in it: a paper split across two PDFs lost its first part. Now a new
 * file joins the upload that is still open, so the class is sorted, checked and confirmed once; and a
 * student who already has pages from an earlier upload is either added to or replaced, as the teacher
 * chooses.
 */

/**
 * Upload states in which more files can still be added: sorted and waiting for the split check, or not
 * yet sorted. Not one being sorted, one confirmed, or one that stopped with a problem (it is finished
 * first, from its own Continue or Re-process button).
 */
const JOINABLE = new Set(["received", "awaiting_confirmation"]);

/**
 * An upload whose QR codes are not used (owner's request, December 2026): papers photocopied or printed for
 * another test carry codes that name the wrong student, page or test. Its pages are sorted like papers not
 * printed by RedPen: matched to the question paper by their print, turned by their print or letters, and
 * given to students on the split check (Sort by name). Kept in batches.source, so no migration is needed.
 */
export const UPLOAD_IGNORING_QR = "upload_no_qr";
export const ignoresQr = (b: { source: string | null }) => b.source === UPLOAD_IGNORING_QR;

/** The upload new files should join: the newest one uploaded by hand that is not yet confirmed, or null. */
export function openUpload<B extends { source: string | null; status: string | null; created_at: string }>(batches: B[], sorting: (b: B) => boolean = () => false): B | null {
  const open = batches.filter((b) => (b.source === "upload" || ignoresQr(b)) && JOINABLE.has(b.status ?? "received") && !sorting(b));
  return open.sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
}

/** Where the next files of an upload are stored, numbered on from the files it already has, so name order is kept. */
export function appendedPaths(base: string, existing: number, names: string[]): string[] {
  return names.map((name, i) => `${base}/originals/${String(existing + i).padStart(3, "0")}-${name.replace(/[^\w.-]+/g, "_")}`);
}

export interface PageLike { id: string; batch_id: string; page_index: number; template_page_number: number | null }

/**
 * A student's pages when this upload is added to their earlier ones. A page this upload has again (the
 * same page number) replaces the earlier copy; every other earlier page is kept. Pages without a number
 * (papers read as whole pages) keep their order: the earlier upload's first, then this one's. The list
 * comes back in reading order.
 */
export function combinePages<P extends PageLike>(earlier: P[], current: P[]): P[] {
  const numbered = new Set(current.map((p) => p.template_page_number).filter((n): n is number => n != null));
  const kept = earlier.filter((p) => p.template_page_number == null || !numbered.has(p.template_page_number));
  return orderPages([...kept, ...current]);
}

/**
 * Pages in reading order: by page number, and pages without one in the order given. Within one upload
 * that is the order they were scanned; across uploads, the earlier upload's pages come first.
 */
export function orderPages<P extends PageLike>(pages: P[]): P[] {
  const given = new Map(pages.map((p, i) => [p.id, i]));
  return [...pages].sort((a, b) =>
    (a.template_page_number ?? 1e9) - (b.template_page_number ?? 1e9)
    || (a.batch_id === b.batch_id ? a.page_index - b.page_index : given.get(a.id)! - given.get(b.id)!));
}
