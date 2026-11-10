/** Deterministic answer handling. Anything ambiguous still goes to an AI marker. */
export type McqDecision =
  | { kind: "mark"; correct: string; chosen: string; marks: 0 | 1; reason: string }
  | { kind: "multiple"; correct: string; marks: 0; reason: "more than one option chosen" }
  | { kind: "ai" };
export type AutoMcqDecision = Exclude<McqDecision, { kind: "ai" }>;

/** Accept a key only when exactly one standalone A–D option is named. */
export function singleCorrectOption(markScheme: string): string | null {
  const upper = markScheme.match(/\b[A-D]\b/g) ?? [];
  const lowerExplicit = upper.length ? [] : [...markScheme.matchAll(/(?:option|answer|for|is)\s*\(?([a-d])\)?\s*$/gi)].map((m) => m[1]!.toUpperCase());
  const letters = [...upper, ...lowerExplicit];
  const unique = [...new Set(letters.map((x) => x.toUpperCase()))];
  return unique.length === 1 && letters.length === 1 ? unique[0]! : null;
}

const OPTION_NOISE = /\b(?:ticked|circled|selected|chosen|options?|answers?|box|and|or)\b|[\[\]{}().,;:!?\-–—_/\\+\s&]/gi;

/** Read only option notation, not a letter that happens to occur in prose. */
export function transcribedOptions(text: string): { letters: string[]; uncertain: boolean } {
  const uncertain = /\[?\s*[a-d]\s*\/\s*[a-d]\s*\]?/i.test(text) || text.includes("[?]");
  const cleaned = text.replace(OPTION_NOISE, "");
  const letters = (cleaned.match(/[a-d]/gi) ?? []).map((x) => x.toUpperCase());
  const residue = cleaned.replace(/[a-d]/gi, "").trim();
  return { letters: residue || uncertain ? [] : [...new Set(letters)], uncertain };
}

export function autoMcq(question: { type: string | null; mark_scheme: string }, answer: { transcription: string; reading_status: string }): McqDecision {
  if (question.type !== "multiple_choice" || !["agree", "single", "teacher"].includes(answer.reading_status)) return { kind: "ai" };
  const correct = singleCorrectOption(question.mark_scheme);
  if (!correct) return { kind: "ai" };
  const { letters, uncertain } = transcribedOptions(answer.transcription);
  if (uncertain) return { kind: "ai" };
  if (letters.length > 1) return { kind: "multiple", correct, marks: 0, reason: "more than one option chosen" };
  if (letters.length !== 1) return { kind: "ai" };
  const chosen = letters[0]!;
  const marks = chosen === correct ? 1 as const : 0 as const;
  return { kind: "mark", correct, chosen, marks, reason: marks ? `Correct option ${correct}.` : `Correct option is ${correct}.` };
}

export const isAutoMcq = (d: McqDecision): d is AutoMcqDecision => d.kind !== "ai";
