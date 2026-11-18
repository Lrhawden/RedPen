/**
 * The answer key check: what a teacher is asked to settle before a paper is marked. Pure; no I/O.
 *
 * A school mark scheme is short, and some of its lines can be read two ways. "retinal/optical nerve"
 * is "retinal nerve or optical nerve" to one reader and "retinal, or optical nerve" to another. The
 * markers used to pick a reading without saying so: on one Year 8 class, three students who wrote
 * "retina" lost the mark the teacher meant them to have. So each such line becomes a query on the
 * paper's Answer key tab, with both readings written out; the teacher picks one, rewrites the line,
 * or ticks the question as checked. Nothing here calls a model.
 */
import { correctPositions, parseOptions } from "./mcq-options";
import { readMarkNote, scaledMarks } from "./mark-note";

export interface KeyQuestion { id: string; type?: string | null; question_text: string; mark_scheme: string; max_marks?: number | null }

/** One way of reading an ambiguous line: how it reads, and the whole mark scheme rewritten that way. */
export interface Reading { label: string; scheme: string }
export interface KeyQuery {
  kind: "alternatives" | "no_correct_option" | "marks_differ";
  /** What the teacher is asked, in one sentence. */
  message: string;
  /** For "alternatives": the two readings, either of which settles the query when chosen. */
  readings: Reading[];
}

/** A short answer line is at most this many words. Longer lines are sentences, where a slash joins whole ideas. */
export const MAX_QUERY_WORDS = 6;

/** Where one answer ends and the next begins. A full stop inside a number ("0.42") is not a break. */
const BREAK = /[\n,;:()[\]]|\.(?!\d)|\s[-–—]\s/g;
/** Words joined by slashes with no space: "retinal/optical", "atoms/particles/circles". */
const SLASHED = /[^\s/]+(?:\/[^\s/]+)+/g;
const CORRECT_LINE = /^[ \t]*Correct options?:.*$/gim;

/** A letter, a number, a unit or a formula: "A/C/E", "1/2", "m/s", "O₂/O2". These are never a query. */
const isSymbol = (s: string) => s.length <= 2 || /[\d₀-₉⁰-⁹]/.test(s);
const words = (s: string) => s.replace(/[.…_]{2,}/g, " ").split(/\s+/).filter(Boolean);

/**
 * The first line of a mark scheme whose alternatives can be read two ways, or null.
 * A slash written tight between words, in a short answer with other words around it, is the case:
 * either the words around it belong to every alternative, or the slash splits the whole answer in two.
 * A slash with a space each side is taken as already clear, which is how a chosen reading is written.
 */
export function alternativesQuery(markScheme: string): KeyQuery | null {
  // The correct-option line of a tick-box question is not an answer line (its text may hold slashes).
  const text = markScheme.replace(CORRECT_LINE, (line) => " ".repeat(line.length));
  for (const m of text.matchAll(SLASHED)) {
    const alts = m[0].split("/");
    if (alts.some(isSymbol)) continue;
    const at = m.index!;
    let start = 0, end = text.length;
    for (const b of text.matchAll(BREAK)) {
      if (b.index! < at) start = b.index! + b[0].length;
      else if (b.index! >= at + m[0].length) { end = b.index!; break; }
    }
    const head = words(text.slice(start, at)), tail = words(text.slice(at + m[0].length, end));
    if (!head.length && !tail.length) continue;
    if ([...head, ...tail].some((w) => w.includes("/"))) continue;
    if (head.length + tail.length + 1 > MAX_QUERY_WORDS) continue;
    const join = (...parts: string[][]) => parts.flat().join(" ");
    const shared = alts.map((a) => join(head, [a], tail)).join(" / ");
    const split = alts.map((a, i) => join(i === 0 ? head : [], [a], i === alts.length - 1 ? tail : [])).join(" / ");
    // Only the words are replaced: the spacing either side of them stays as the teacher's mark scheme has it.
    while (start < at && /\s/.test(text[start]!)) start++;
    while (end > at + m[0].length && /\s/.test(text[end - 1]!)) end--;
    const rewrite = (line: string) => `${markScheme.slice(0, start)}${line}${markScheme.slice(end)}`;
    const quoted = join(head, [m[0]], tail);
    return {
      kind: "alternatives",
      message: `"${quoted}" can be read two ways. Which answers earn the mark?`,
      readings: [{ label: shared, scheme: rewrite(shared) }, { label: split, scheme: rewrite(split) }],
    };
  }
  return null;
}

/**
 * The question paper gives a part more or fewer marks than its mark scheme does (mark-note.ts), or null.
 * A school had made a 1-mark answer worth 2 on its paper; paper set-up filled the gap with a marking
 * point of its own, and 16 of 20 students lost a mark their teacher gave. Set-up now keeps the mark
 * scheme as written, and the teacher is told here how the marks will be shared before anything is marked.
 */
export function marksQuery(q: KeyQuestion): KeyQuery | null {
  const note = readMarkNote(q.mark_scheme);
  if (!note || (q.max_marks != null && q.max_marks !== note.paper)) return null;
  const s = (n: number) => `${n} mark${n === 1 ? "" : "s"}`;
  const shares = Array.from({ length: note.scheme }, (_, i) => `${i + 1} of the mark scheme's ${note.scheme === 1 ? "mark" : "marks"} gets ${scaledMarks(i + 1, note.scheme, note.paper)}`).join(", ");
  return {
    kind: "marks_differ",
    message: `The question paper gives this ${s(note.paper)} and the mark scheme gives ${s(note.scheme)}. As it stands the marks are shared in proportion: an answer earning ${shares}. To mark it another way, rewrite the mark scheme lines so they add up to ${s(note.paper)}, or change the marks.`,
    readings: [],
  };
}

/** Everything the teacher is asked about one question. Empty when there is nothing to settle. */
export function keyQueries(q: KeyQuestion): KeyQuery[] {
  const out: KeyQuery[] = [];
  if (q.type === "multiple_choice") {
    const options = parseOptions(q.question_text);
    if (options.length < 2 || !correctPositions(q.mark_scheme, options).length) {
      out.push({
        kind: "no_correct_option",
        message: options.length < 2
          ? "This tick-box question has no list of options, so it cannot be marked by rule. Add a last line to the question: Options: A first | B second | C third."
          : "The mark scheme does not say which option is correct. Add a line: Correct option: followed by the option's letter or wording.",
        readings: [],
      });
    }
  }
  const alt = alternativesQuery(q.mark_scheme);
  if (alt) out.push(alt);
  const marks = marksQuery(q);
  if (marks) out.push(marks);
  return out;
}

/**
 * The questions still waiting for the teacher: those with a query that the teacher has not ticked as
 * checked. Rewriting the line so the query no longer arises settles it too.
 */
export function openQueries<Q extends KeyQuestion>(questions: Q[], checked: (questionId: string) => boolean): { question: Q; queries: KeyQuery[] }[] {
  return questions.map((question) => ({ question, queries: checked(question.id) ? [] : keyQueries(question) })).filter((x) => x.queries.length > 0);
}

/** The line that stops a paper being marked ready while answer-key queries are open; null when there are none. */
export function keyIssue(open: number): string | null {
  return open ? `${open} mark scheme ${open === 1 ? "line needs" : "lines need"} your decision on the Answer key tab` : null;
}
