import { CLAUDE, type ClaudeModel } from "./models";

/**
 * Every AI job has its own line here. To trial a different model on one job,
 * change that line only; nothing else depends on which model a job uses.
 * Each call is logged with its job, model, tokens and cost, so jobs can be
 * compared on value afterwards.
 */

/** Jobs that run once when a paper is set up. They are the same for every marking profile. */
export const PAPER_MODELS = {
  /** Reads the mark scheme and question paper into questions, marks and mark-scheme text. */
  extract: CLAUDE.opus,
  /** Finds where each answer is written on the printed page. */
  regions: CLAUDE.opus,
  /** Expands the mark scheme: the range of correct wordings a class would produce. */
  expandA: CLAUDE.opus,
  /** Expands the mark scheme again, independently: borderline answers and near-misses. */
  expandB: CLAUDE.sonnet,
} as const satisfies Record<string, ClaudeModel>;
export type PaperJob = keyof typeof PAPER_MODELS;

/** Jobs that run when a student's pages are uploaded, before any reading. */
export const INTAKE_MODELS = {
  /** Puts the uploaded pages into question order when they were not printed by ScanMark. */
  pageOrder: CLAUDE.haiku,
} as const satisfies Record<string, ClaudeModel>;

/** Jobs that run for every student script. */
export const MARKING_JOBS = ["readerA", "readerB", "markerA", "markerB", "sceptic", "referee", "feedback"] as const;
export type MarkingJob = (typeof MARKING_JOBS)[number];
export type ProfileModels = Record<MarkingJob, ClaudeModel>;

export type ModelProfile = "economy" | "premium";
export type MarkingMode = "standard" | "thorough" | "quick";

export const PROFILE_MODELS: Record<ModelProfile, ProfileModels> = {
  economy: {
    /** First handwriting reader: transcribes every answer. */
    readerA: CLAUDE.haiku,
    /** Second, independent reader. In Economy it re-reads only the risky answers. */
    readerB: CLAUDE.sonnet,
    /** First marker ("Strict"): applies the mark scheme to the letter. */
    markerA: CLAUDE.haiku,
    /** Second marker ("Meaning"): credits correct science in unusual wording. */
    markerB: CLAUDE.sonnet,
    /** Third marker ("Sceptic"): challenges the first two. Standard mode sends it only unresolved answers. */
    sceptic: CLAUDE.opus,
    /** Referee: settles whatever the markers still disagree on. */
    referee: CLAUDE.opus,
    /** Writes the short feedback printed under each question. */
    feedback: CLAUDE.haiku,
  },
  premium: {
    readerA: CLAUDE.opus,
    readerB: CLAUDE.sonnet,
    markerA: CLAUDE.opus,
    markerB: CLAUDE.sonnet,
    sceptic: CLAUDE.opus,
    referee: CLAUDE.opus,
    feedback: CLAUDE.haiku,
  },
};

export function modelsFor(profile: string | null | undefined): ProfileModels {
  return PROFILE_MODELS[profile === "economy" ? "economy" : "premium"];
}

export function markingModeFor(mode: string | null | undefined): MarkingMode {
  return mode === "quick" || mode === "thorough" ? mode : "standard";
}
