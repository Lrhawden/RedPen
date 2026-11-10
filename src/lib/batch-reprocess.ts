/**
 * Re-processing an upload: sorting its original files again without uploading them again. Pure; no I/O.
 *
 * Pages are re-done in place. A page's row and image keep their place (same batch, same page number)
 * and are overwritten, because deleting a row queues its image for removal and the fresh image is
 * written to that same path: delete-and-recreate would have the clean-up remove the new image later.
 * Only pages beyond the new page count are deleted.
 */
import { UNREADABLE_SCAN_MESSAGE } from "./pdf-options";

/**
 * An upload can be re-processed while its original files are still stored and it has not been
 * confirmed. Once confirmed, its scripts point at the very page images re-processing would overwrite,
 * so marked work could end up showing different pages: that upload is left alone.
 */
export function canReprocess(batch: { status: string | null; file_paths: string[] }): boolean {
  return batch.file_paths.length > 0 && (batch.status === "awaiting_confirmation" || batch.status === "error");
}

/**
 * Carrying on after an interruption skips pages already done. That is wrong when the earlier attempt
 * finished but could not read the images: every page is "done" and blank, so they must be done again.
 */
export function resumeMustReprocess(batch: { status: string | null; error: string | null }): boolean {
  return batch.status === "error" && batch.error === UNREADABLE_SCAN_MESSAGE;
}

/**
 * Image files the old pages pointed at that the new run did not write again (the second half of a
 * page split by hand, a thumbnail that could not be made this time). They are removed directly,
 * because no row is left to remember them.
 */
export function stalePagePaths(old: { image_path: string | null; thumb_path: string | null }[], written: Iterable<string>): string[] {
  const kept = new Set(written);
  const stale = new Set<string>();
  for (const row of old) for (const p of [row.image_path, row.thumb_path]) if (p && !kept.has(p)) stale.add(p);
  return [...stale];
}

export const REPROCESS_IN_USE_MESSAGE = "Pages from this upload are already part of a student's script, so it can't be sorted again. Upload the files again instead.";
export const REPROCESS_TITLE = "Re-process this upload?";
export const REPROCESS_BODY = "The files you uploaded are sorted into pages again from scratch. Any changes you made to this upload on the split check (which student a page belongs to, page order, pages set aside) are lost. Scripts you have already confirmed and marked are not affected.";
