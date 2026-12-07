import type { ReadingStatus } from "./combineReadings";

/**
 * One page's reading of one answer. A question whose answer space runs over two pages (a 6-mark
 * answer continued overleaf) is read by two read_page jobs, one per page; each keeps what it read
 * here, and joinPageReadings puts them together once every page is read. Pure; no I/O.
 */
export interface PageReading { page: number | null; main: string; alt: string; status: ReadingStatus; flags?: string[] }

/** The role of the read pass that keeps a page's final reading of an answer (read-page.server.ts). */
export const PAGE_READING_ROLE = "Page reading";

const SURE: ReadingStatus[] = ["agree", "single"];
/** Most worrying first: the joined answer carries the status of its least certain page. */
const WORST: ReadingStatus[] = ["illegible", "differ", "unclear"];

/**
 * Join the readings of one answer from the pages it is written on, in page order. A page with no
 * writing on it (the student did not need the second page, or its area was not found) adds nothing.
 * Returns null when there is nothing to join: one page only, or no page where the answer space was found.
 * Why: each page used to write its reading over the other's, so the page read last decided what the
 * markers saw, and the end of a long answer, or all of it, was lost.
 */
export function joinPageReadings(pages: PageReading[]): { main: string; alt: string; status: ReadingStatus; flags: string[] } | null {
  if (pages.length < 2) return null;
  const sorted = [...pages].sort((a, b) => (a.page ?? Infinity) - (b.page ?? Infinity));
  const written = sorted.filter((p) => p.main.trim() !== "" || p.alt.trim() !== "");
  if (!written.length) {
    // Nothing written on any page. If one page found the answer space empty, the answer is blank, not
    // missing, whichever page happened to finish last.
    const seen = sorted.find((p) => p.status !== "not_found");
    return seen ? { main: "", alt: "", status: seen.status, flags: seen.flags ?? [] } : null;
  }
  const main = written.map((p) => p.main).filter((t) => t.trim() !== "").join("\n");
  const alt = written.some((p) => p.alt.trim() !== "") ? written.map((p) => (p.alt.trim() !== "" ? p.alt : p.main)).filter((t) => t.trim() !== "").join("\n") : "";
  const statuses = written.map((p) => p.status);
  const status: ReadingStatus = WORST.find((s) => statuses.includes(s))
    ?? (statuses.every((s) => s === "agree") ? "agree" : statuses.every((s) => SURE.includes(s)) ? "single" : "unclear");
  const flags = [...new Set(written.flatMap((p) => p.flags ?? []))];
  return { main, alt, status, flags };
}
