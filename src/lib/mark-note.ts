/**
 * When a question paper gives an answer a different number of marks from its mark scheme. Pure; no I/O.
 *
 * Teachers adapt bought-in tests, so the paper may say 2 marks where the mark scheme has one marking
 * point worth 1. Paper set-up keeps the mark scheme's own points and ends the question's mark scheme
 * with one line, the note below. Markers are then given a table turning the mark scheme's marks into
 * the paper's, worked out here and not by a model: told only that the numbers differ, one marker gave
 * 1 out of 2 to every answer that met the whole mark scheme.
 */
const NOTE = /Mark scheme note: the mark scheme gives this answer (\d+) marks?; the question paper gives (\d+)\.?/i;

/** The note paper set-up writes when the two disagree. */
export function markNote(schemeMarks: number, paperMarks: number): string {
  return `Mark scheme note: the mark scheme gives this answer ${schemeMarks} mark${schemeMarks === 1 ? "" : "s"}; the question paper gives ${paperMarks}.`;
}

/**
 * The mark scheme as it is stored: with the note on the end when the mark scheme's own marks for the
 * part are known and are not the paper's.
 */
export function withMarkNote(markScheme: string, schemeMarks: number | null | undefined, paperMarks: number): string {
  const text = markScheme.replace(new RegExp(`\\s*${NOTE.source}\\s*$`, "i"), "");
  if (!schemeMarks || schemeMarks <= 0 || paperMarks <= 0 || schemeMarks === paperMarks) return text;
  return `${text.trimEnd()}\n${markNote(schemeMarks, paperMarks)}`;
}

/** The marks the mark scheme and the paper give, read from a mark scheme's note, or null when it has none. */
export function readMarkNote(markScheme: string | null | undefined): { scheme: number; paper: number } | null {
  const m = NOTE.exec(markScheme ?? "");
  if (!m) return null;
  const scheme = Number(m[1]), paper = Number(m[2]);
  return scheme > 0 && paper > 0 && scheme !== paper ? { scheme, paper } : null;
}

/** The paper's marks for an answer that earns `earned` of the mark scheme's: the same share, a half rounding up. */
export function scaledMarks(earned: number, scheme: number, paper: number): number {
  return Math.min(paper, Math.max(0, Math.floor((earned * paper) / scheme + 0.5)));
}

/**
 * The mark scheme as markers are given it: unchanged, or with the table of marks to give after its note.
 * `maxMarks` is what the question is worth now; a note the teacher has since made untrue (by changing
 * the marks on the Answer key tab) gets no table.
 */
export function withMarkTable(markScheme: string, maxMarks: number): string {
  const note = readMarkNote(markScheme);
  if (!note || note.paper !== maxMarks) return markScheme;
  const steps = Array.from({ length: note.scheme }, (_, i) => `${i + 1} gets ${scaledMarks(i + 1, note.scheme, note.paper)}`);
  return `${markScheme.trimEnd()}\nMarks to give out of ${note.paper}: an answer earning 0 of the mark scheme's marks gets 0; ${steps.join("; ")}.`;
}
