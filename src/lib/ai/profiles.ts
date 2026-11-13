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
  /** Writes each question's breakdown for feedback: steps, model answer, common mistake, practice question. */
  breakdown: CLAUDE.sonnet,
} as const satisfies Record<string, ClaudeModel>;
export type PaperJob = keyof typeof PAPER_MODELS;

/** Jobs that run when a student's pages are uploaded, before any reading. */
export const INTAKE_MODELS = {
  /** Puts the uploaded pages into question order when they were not printed by Test-Marking. */
  pageOrder: CLAUDE.haiku,
} as const satisfies Record<string, ClaudeModel>;

/**
 * Jobs that run for every student script. There is one way of marking and no choice of profile:
 * how much each question gets is decided by the question itself (see ../question-depth).
 * A tick box is read and marked once by the cheapest model; an extended answer goes to the strongest.
 */
export const MARKING_MODELS = {
  /** First handwriting reader: transcribes every answer on every page. */
  reader: CLAUDE.haiku,
  /** Second, independent reader. It re-reads calculations only (see ../reader-policy). */
  secondReader: CLAUDE.sonnet,
  /** First marker ("Strict") on simple and ordinary answers: applies the mark scheme to the letter. */
  marker: CLAUDE.haiku,
  /** Second marker ("Meaning") on ordinary and extended answers: credits correct science in unusual wording. */
  meaning: CLAUDE.sonnet,
  /** First marker ("Strict") on extended answers. */
  extendedMarker: CLAUDE.opus,
  /** Third marker ("Sceptic"): every extended answer, and any ordinary answer the first two left unresolved. */
  sceptic: CLAUDE.opus,
  /** Referee: settles whatever the markers still disagree on. */
  referee: CLAUDE.opus,
  /** Writes the short feedback printed under each question. */
  feedback: CLAUDE.haiku,
  /** Reads off the marks a teacher wrote on an already-marked script (ticks, crosses, totals). */
  teacherMarks: CLAUDE.sonnet,
  /** On a teacher-marked script, the one marker for an extended answer: the teacher's mark counts, so this only explains it. */
  teacherMarkedExtended: CLAUDE.sonnet,
  /** When a teacher settles a mark, finds other answers to that question that make the same point. */
  similarAnswers: CLAUDE.haiku,
  /** Reads the handwritten name on a front page, only when the teacher has turned on AI name reading. */
  nameReader: CLAUDE.haiku,
} as const satisfies Record<string, ClaudeModel>;
export type MarkingJob = keyof typeof MARKING_MODELS;

/** Jobs that run once for a whole class, after its scripts are marked. */
export const REPORT_MODELS = {
  /** Writes the class examiner report: how the class did on each question and what to teach next. */
  examinerReport: CLAUDE.sonnet,
} as const satisfies Record<string, ClaudeModel>;
