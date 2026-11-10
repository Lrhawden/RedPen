/** Combine one or two blind transcriptions of the same answer. Pure; no I/O. */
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

export function combineReadings(a?: Reading, b?: Reading | null): { main: string; alt: string; status: ReadingStatus } {
  if (!a && !b) return { main: "", alt: "", status: "not_found" };
  if (a?.answerAreaVisible === false || b?.answerAreaVisible === false) return { main: "", alt: "", status: "not_found" };
  if (!a) return { main: b?.text ?? "", alt: "", status: b?.legibility === "illegible" ? "illegible" : "single" };
  if (!b) {
    const status = a.legibility === "illegible" ? "illegible" : uncertainCount(a.text) || a.legibility !== "clear" ? "unclear" : "single";
    return { main: a.text, alt: "", status };
  }
  const differ = similarity(a.text, b.text) < 0.6 || numbersOf(a.text) !== numbersOf(b.text);
  const status: ReadingStatus =
    a.legibility === "illegible" || b.legibility === "illegible" ? "illegible"
    : differ ? "differ"
    : uncertainCount(a.text) || uncertainCount(b.text) || a.legibility !== "clear" || b.legibility !== "clear" ? "unclear"
    : "agree";
  const useB = uncertainCount(b.text) < uncertainCount(a.text);
  const main = useB ? b.text : a.text, other = useB ? a.text : b.text;
  const alt = (status === "differ" || status === "unclear") && other !== main ? other : "";
  return { main, alt, status };
}
