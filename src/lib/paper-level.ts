/**
 * Who a paper is for: its key stage, its tier and a reading age. Pure; no I/O.
 *
 * Why (owner's request): explanations and extension questions were written the same for a Year 8 test,
 * a Foundation paper and a Higher paper. The level is set once on the paper and goes into everything
 * written for students from it: the question breakdowns, and each student's feedback, where a student's
 * or a class's own reading age still wins over the paper's.
 */
import { formatReadingAge, readingAgeStyle } from "./reading-age";

/** Matches papers_key_stage_check in migration 0029. */
export const KEY_STAGES = ["ks3", "ks4", "ks5"] as const;
export type KeyStage = (typeof KEY_STAGES)[number];
export const KEY_STAGE_LABELS: Record<KeyStage, string> = { ks3: "Key stage 3", ks4: "GCSE", ks5: "A level" };
/** A paper made before the level existed is treated as GCSE, as every paper was. */
export const DEFAULT_KEY_STAGE: KeyStage = "ks4";

export interface PaperLevel { key_stage?: string | null; tier?: string | null; reading_age?: number | string | null }

export const keyStageOf = (stored: string | null | undefined): KeyStage => ((KEY_STAGES as readonly string[]).includes(stored ?? "") ? (stored as KeyStage) : DEFAULT_KEY_STAGE);
const readingAgeOf = (p: PaperLevel): number | null => { const n = p.reading_age == null || p.reading_age === "" ? NaN : Number(p.reading_age); return Number.isFinite(n) ? n : null; };

/** "GCSE · Higher · reading age 12y", for showing a paper's level. */
export function paperLevelLabel(p: PaperLevel): string {
  const age = readingAgeOf(p);
  return [KEY_STAGE_LABELS[keyStageOf(p.key_stage)], p.tier === "higher" ? "Higher" : p.tier === "foundation" ? "Foundation" : null, age != null ? `reading age ${formatReadingAge(age)}` : null].filter(Boolean).join(" · ");
}

/** "an experienced GCSE science teacher", for the opening of a prompt. */
export function teacherFor(p: PaperLevel): string {
  const stage = keyStageOf(p.key_stage);
  return `an experienced ${stage === "ks3" ? "key stage 3" : stage === "ks5" ? "A-level" : "GCSE"} science teacher`;
}

const STAGE: Record<KeyStage, string> = {
  ks3: "LEVEL: key stage 3 (Years 7 to 9). This is a school test and not a GCSE paper. Use only ideas taught by the end of Year 9, and ask for no GCSE detail the mark scheme does not ask for.",
  ks4: "LEVEL: GCSE (key stage 4). Write at the standard of the GCSE specification this paper examines.",
  ks5: "LEVEL: A level (key stage 5). Use full A-level terminology and expect reasoning in depth.",
};
const TIER: Record<string, string> = {
  foundation: "TIER: Foundation (grades 1 to 5). Ask one thing at a time, with direct command words such as state, name, give, describe and calculate. A calculation is one or two steps, with the equation given or named. Nothing harder than a grade 5 question, the stretch question included, and no Higher-only content.",
  higher: "TIER: Higher (grades 4 to 9). The harder questions ask for explanation, a calculation of more than one step or two ideas linked together, as the top-grade questions on a Higher paper do. Do not put hints or prompts inside a question.",
};
/** Said for every paper: plain language never means dropping the subject's own words. */
export const KEY_TERMS_RULE = "KEY TERMS: always use the subject's own terms, as the mark scheme words them (subatomic particle, relative atomic mass, electronic configuration), and never swap one for a vaguer everyday word. For a younger or weaker reader, keep the term and give its meaning in plain words beside it.";

/**
 * How to write for this paper's students, as prompt text. It depends on the paper alone, so it can sit in
 * the part of a prompt that every script of a class shares.
 */
export function paperLevelGuidance(p: PaperLevel): string {
  const age = readingAgeOf(p);
  return [
    STAGE[keyStageOf(p.key_stage)],
    TIER[p.tier ?? ""] ?? "",
    age != null ? `READING AGE: write for a reading age of ${formatReadingAge(age)}. ${readingAgeStyle(age)} The questions quoted from the paper stay as printed.` : "",
    KEY_TERMS_RULE,
  ].filter(Boolean).join("\n");
}
