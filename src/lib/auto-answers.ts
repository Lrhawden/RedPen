/** Deterministic answer handling. Anything ambiguous still goes to an AI marker. */
import { chosenPositions, correctPositions, optionForStudent, optionName, parseOptions } from "./mcq-options";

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

/** A letter a reader gave as the choice: "[chosen: C gamma]" names C even when the options are not known. */
function chosenLetters(text: string): string[] | null {
  const notes = [...text.matchAll(/\[\s*chosen\s*:\s*([^\]]*)\]/gi)].map((m) => m[1]!.trim());
  if (!notes.length || text.replace(/\[\s*chosen\s*:[^\]]*\]/gi, "").trim()) return null;
  const letters = notes.map((n) => (/[?/]/.test(n) ? null : n.match(/^\(?([A-Da-d])\)?(?:[\s.:)]|$)/)?.[1]?.toUpperCase() ?? null));
  return letters.every((l): l is string => l != null) ? [...new Set(letters)] : null;
}

type McqQuestion = { type: string | null; mark_scheme: string; question_text?: string | null; max_marks?: number };

/**
 * A one-mark tick-box question whose options were recorded when the paper was set up (mcq-options.ts):
 * the reading names the chosen option and the mark scheme names the correct one, so no AI is needed
 * and none can guess. Anything less certain returns null and falls through.
 */
function byOptions(question: McqQuestion, transcription: string): McqDecision | null {
  const options = parseOptions(question.question_text);
  const correct = correctPositions(question.mark_scheme, options);
  if (correct.length !== 1 || (question.max_marks ?? 1) !== 1) return null;
  const chosen = chosenPositions(transcription, options);
  if (!chosen?.length) return null;
  const right = options[correct[0]! - 1]!;
  if (chosen.length > 1) return { kind: "multiple", correct: optionForStudent(right), marks: 0, reason: "more than one option chosen" };
  const marks = chosen[0] === correct[0] ? 1 as const : 0 as const;
  const picked = options[chosen[0]! - 1]!;
  return { kind: "mark", correct: optionForStudent(right), chosen: optionName(picked), marks, reason: marks ? `Chose ${optionName(picked)}, the correct option.` : `Chose ${optionName(picked)}. The correct option is ${optionName(right)}.` };
}

export function autoMcq(question: McqQuestion, answer: { transcription: string; reading_status: string }): McqDecision {
  if (question.type !== "multiple_choice" || !["agree", "single", "teacher", "typed"].includes(answer.reading_status)) return { kind: "ai" };
  const known = byOptions(question, answer.transcription);
  if (known) return known;
  const correct = singleCorrectOption(question.mark_scheme);
  if (!correct) return { kind: "ai" };
  const named = chosenLetters(answer.transcription);
  const { letters, uncertain } = named ? { letters: named, uncertain: false } : transcribedOptions(answer.transcription);
  if (uncertain) return { kind: "ai" };
  if (letters.length > 1) return { kind: "multiple", correct, marks: 0, reason: "more than one option chosen" };
  if (letters.length !== 1) return { kind: "ai" };
  const chosen = letters[0]!;
  const marks = chosen === correct ? 1 as const : 0 as const;
  return { kind: "mark", correct, chosen, marks, reason: marks ? `Correct option ${correct}.` : `Correct option is ${correct}.` };
}

export const isAutoMcq = (d: McqDecision): d is AutoMcqDecision => d.kind !== "ai";
