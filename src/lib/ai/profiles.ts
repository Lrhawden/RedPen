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

/**
 * Jobs that run for every student script. There is one way of marking and no choice of profile:
 * how much each question gets is decided by the question itself (see ../question-depth).
 * A tick box is read and marked once by the cheapest model; an extended answer goes to a stronger one.
 *
 * These lines were set by measurement against a teacher's own marks for a Year 10 class (440 answers,
 * November 2026). Two markers on the cheapest model agreed with the teacher as often as one on the
 * cheapest and one on the middle model (83% and 81% each alone), a referee on the middle model settled
 * their disagreements as well as the strongest did, and on the 6-mark answer three markers on the
 * middle model came closer to the teacher than the strongest model had. So no job that runs for every
 * script uses the strongest model: what moved agreement was the rules the markers are given, not the model.
 */
export const MARKING_MODELS = {
  /** First handwriting reader: transcribes every answer on every page. */
  reader: CLAUDE.haiku,
  /**
   * Second reader: checks the first reading against the image for calculations, lone numbers and answers the
   * first reader was unsure of (see ../reader-policy). Haiku was tried in this job and put right 2 of the 17
   * misreadings it was shown, where Sonnet put right 12; Sonnet as the only reader costs about 20 times Haiku.
   */
  secondReader: CLAUDE.sonnet,
  /** First marker ("Strict") on simple and ordinary answers: applies the mark scheme to the letter. */
  marker: CLAUDE.haiku,
  /** Second marker ("Meaning") on ordinary answers: credits correct science in unusual wording. */
  meaning: CLAUDE.haiku,
  /** First marker ("Strict") on extended answers. */
  extendedMarker: CLAUDE.sonnet,
  /** Second marker ("Meaning") on extended answers. */
  extendedMeaning: CLAUDE.sonnet,
  /** Third marker ("Sceptic"): every extended answer. */
  sceptic: CLAUDE.sonnet,
  /** Referee: settles whatever the markers disagree on, with the answer's image where the reading was in doubt. */
  referee: CLAUDE.sonnet,
  /** Writes the short feedback printed under each question. */
  feedback: CLAUDE.haiku,
  /** Reads off the marks a teacher wrote on an already-marked script (ticks, crosses, totals). */
  teacherMarks: CLAUDE.sonnet,
  /** On a teacher-marked script, the one marker for an extended answer: the teacher's mark counts, so this only explains it. */
  teacherMarkedExtended: CLAUDE.sonnet,
  /** When a teacher settles a mark, finds other answers to that question that make the same point. */
  similarAnswers: CLAUDE.haiku,
} as const satisfies Record<string, ClaudeModel>;
export type MarkingJob = keyof typeof MARKING_MODELS;

/** Jobs that run once for a whole class, after its scripts are marked. */
export const REPORT_MODELS = {
  /** Writes the class examiner report: how the class did on each question and what to teach next. */
  examinerReport: CLAUDE.sonnet,
} as const satisfies Record<string, ClaudeModel>;
