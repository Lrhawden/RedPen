/** Combine the reading of an answer with the second reader's check of it. Neither reader sees the mark scheme. Pure; no I/O. */
export type Legibility = "clear" | "some_uncertain" | "illegible";
export interface Reading { text: string; legibility: Legibility; answerAreaVisible?: boolean }
export type ReadingStatus = "agree" | "single" | "unclear" | "differ" | "illegible" | "not_found";

export const UNCERTAIN = /\[\?\]|\[[^\]\/]+\/[^\]]+\]/g;
export const uncertainCount = (t: string) => (t.match(UNCERTAIN) ?? []).length;

export function numbersOf(t: string): string {
  const joined = t.replace(/(\d)[ ,](?=\d{3}\b)/g, "$1");
  return (joined.match(/\d+(?:\.\d+)?/g) ?? []).sort().join(",");
}

/**
 * Words and numbers. Punctuation is not part of a word: a dot counts only as a decimal
 * point inside a number, and apostrophes are dropped, so "gas." matches "gas" and "it's" matches "its".
 */
const tokens = (t: string) => new Set(t.toLowerCase().replace(/['’]/g, "").match(/[a-z0-9]+(?:\.[0-9]+)*/g) ?? []);
export function similarity(a: string, b: string): number {
  const A = tokens(a), B = tokens(b);
  if (!A.size && !B.size) return 1;
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

/**
 * The operators of a calculation, sorted, so "15 × 10" and "15 ÷ 10" are not taken for the same working:
 * their words and numbers are identical. "x", "*" and "/" between numbers count as × and ÷.
 */
export function operatorsOf(t: string): string {
  const s = t.replace(/(\d)\s*[xX*]\s*(?=\d)/g, "$1×").replace(/(\d)\s*\/\s*(?=\d)/g, "$1÷");
  return (s.match(/[×÷+]|(?<=\d\s*)[-−](?=\s*\d)/g) ?? []).map((o) => (o === "-" ? "−" : o)).sort().join("");
}

const wordsOf = (t: string) => new Set(t.toLowerCase().match(/[a-z]+/g) ?? []);

/**
 * Whether the check says something different from the first reading: another number, another
 * operator, or different words. One reader often copies the printed label and unit round a number
 * ("current = 250 A") and the other only the number ("250"). With the same numbers and operators,
 * and one side holding nothing but a word or two that the other also has, that is one reading, not
 * a disagreement; "9 J" against "9 N" still is one.
 */
export function readingChanged(first: string, check: string): boolean {
  if (numbersOf(first) !== numbersOf(check) || operatorsOf(first) !== operatorsOf(check)) return true;
  const [few, many] = [wordsOf(first), wordsOf(check)].sort((x, y) => x.size - y.size) as [Set<string>, Set<string>];
  if (numbersOf(first) !== "" && few.size < 3 && [...few].every((w) => many.has(w))) return false;
  return similarity(first, check) < 0.6;
}

/** Whether a reading leaves something in doubt: the reader said so, or marked a word as [a/b] or [?]. */
export const isUnsure = (r: { text: string; legibility: Legibility }) => r.legibility !== "clear" || uncertainCount(r.text) > 0;

/**
 * Combine the first reading of an answer with the second reader's check of it, when there is one.
 *
 * The second reader is the stronger model. It is shown the first reading beside the image and told
 * that the image decides, so its text is the one kept, and the first reading is kept beside it when
 * the two differ. (Two readers who never saw each other's work came first: measured on 63 answers the
 * first reader was unsure of, the first reading was right on 46, an independent second reading on 51
 * and a check on 55.)
 * - "agree": the check is sure and says what the first reading said.
 * - "differ": the check changed words, a number or an operator.
 * - "unclear": the check kept the reading but is still not sure of it.
 * With no check, a reading the first reader was sure of is "single" and any other is "unclear".
 */
export function combineReadings(first?: Reading, check?: Reading | null): { main: string; alt: string; status: ReadingStatus } {
  if (!first && !check) return { main: "", alt: "", status: "not_found" };
  if (first?.answerAreaVisible === false || check?.answerAreaVisible === false) return { main: "", alt: "", status: "not_found" };
  if (!first) return { main: check?.text ?? "", alt: "", status: check?.legibility === "illegible" ? "illegible" : "single" };
  if (!check) return { main: first.text, alt: "", status: first.legibility === "illegible" ? "illegible" : isUnsure(first) ? "unclear" : "single" };
  const status: ReadingStatus = check.legibility === "illegible" ? "illegible" : readingChanged(first.text, check.text) ? "differ" : isUnsure(check) ? "unclear" : "agree";
  return { main: check.text, alt: status !== "agree" && first.text !== check.text ? first.text : "", status };
}
