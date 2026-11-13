/**
 * Sorting unassigned scans by the name written on each paper. Pure; no I/O.
 *
 * Pages that carry no Test-Marking QR code arrive one student after another. They are cut into runs,
 * one per student, by the number of pages each student's paper has; the teacher then names each run
 * from a close-up of its first page. When the teacher has turned on AI name reading, the name read
 * from that close-up is matched against the class list here, in the app, so the class list itself is
 * never sent anywhere, and a match is only ever a suggestion for the teacher to confirm.
 */

/** Cuts pages, already in scan order, into runs of `perStudent` (the last run may be shorter). */
export function pageRuns<T>(pages: T[], perStudent: number): T[][] {
  const size = Math.max(1, Math.floor(perStudent));
  const runs: T[][] = [];
  for (let i = 0; i < pages.length; i += size) runs.push(pages.slice(i, i + size));
  return runs;
}

/** Pages per student to start from: the paper's page count, else the unassigned pages shared among students without a scan. */
export function guessPagesPerStudent(paperPages: number | null, unassigned: number, studentsWithoutScan: number): number {
  if (paperPages && paperPages > 0) return paperPages;
  if (studentsWithoutScan > 0 && unassigned > 0) return Math.max(1, Math.round(unassigned / studentsWithoutScan));
  return Math.max(1, unassigned);
}

/** The top part of a front page shown as the name close-up, as a share of the page height. */
export const NAME_STRIP = 0.25;

const clean = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z\s'-]/g, " ").replace(/[-']/g, "").replace(/\s+/g, " ").trim();

/** Edit distance between two short strings. */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!; row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length]!;
}

const similar = (a: string, b: string) => (a && b ? 1 - distance(a, b) / Math.max(a.length, b.length) : 0);

export interface NameCandidate { id: string; first_name: string; last_name: string }

/**
 * How well a written name fits one student, 0 to 1. Allows the order to be swapped, a surname
 * written as an initial ("Cara H"), a first name alone, and small misreadings.
 */
export function nameScore(written: string, s: NameCandidate): number {
  const w = clean(written), first = clean(s.first_name), last = clean(s.last_name);
  if (!w || !first) return 0;
  const words = w.split(" ");
  const full = `${first} ${last}`.trim();
  let best = Math.max(similar(w, full), similar(w, `${last} ${first}`.trim()));
  // First name with the surname's initial, either way round.
  const initial = last[0] ?? "";
  if (initial && words.length === 2) {
    const [a, b] = words as [string, string];
    if (b.length === 1 && b === initial) best = Math.max(best, 0.9 * similar(a, first));
    if (a.length === 1 && a === initial) best = Math.max(best, 0.9 * similar(b, first));
  }
  // A first name alone is weaker evidence: classes often share first names, which the margin rule handles.
  if (words.length === 1) best = Math.max(best, 0.75 * similar(w, first));
  return best;
}

/** At or above this score a student can be suggested, and only if no one else comes within MARGIN of them. */
export const MIN_NAME_SCORE = 0.6;
export const NAME_MARGIN = 0.1;

/**
 * The student a written name most likely belongs to, or null when nothing fits well enough or two
 * students fit nearly as well (two Olivers, or a smudged surname), so the teacher always decides.
 */
export function suggestStudent<T extends NameCandidate>(written: string, students: T[]): T | null {
  const ranked = students.map((s) => ({ s, score: nameScore(written, s) })).sort((a, b) => b.score - a.score);
  const [top, next] = ranked;
  if (!top || top.score < MIN_NAME_SCORE) return null;
  if (next && top.score - next.score < NAME_MARGIN) return null;
  return top.s;
}
