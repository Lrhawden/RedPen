/**
 * How far a class's reading and marking has got, and whether it is still moving. Pure; no I/O.
 *
 * Reading and marking run on the server, a paper at a time, for several minutes. The page used to show
 * a badge per paper and nothing else, so a teacher watching it could not tell working from stuck. This
 * turns the papers' statuses and their jobs into what the teacher wants to know: how much is done, when
 * something last happened, roughly how long is left, and whether anything needs them.
 */
export interface ProgressScript { id: string; status: string | null; /** When this paper's present reading and marking was started. */ run_started_at?: string | null }
export interface ProgressJob { script_id: string | null; kind: string; status: string; created_at: string; updated_at: string; locked_at: string | null; run_after: string; attempts: number }

/** A paper in one of these is still being worked on by the server. */
export const BUSY_STATUSES: readonly string[] = ["pending", "reading", "marking", "refereeing", "feedback"];
const FINISHED = ["marked", "reviewed"];
const PROBLEM = ["error", "stuck"];

/** No job starting, finishing or being picked up for this long, with work still to do, is not normal. */
export const STALL_MS = 180_000;

/**
 * How far through one paper is, from 0 to 1. Reading its pages is about half the time a paper takes,
 * so reading fills the first half page by page; marking, settling disagreements and feedback follow.
 */
export function scriptFraction(status: string | null, pagesRead = 0, pages = 0): number {
  if (FINISHED.includes(status ?? "")) return 1;
  if (status === "reading") return pages > 0 ? 0.5 * Math.min(1, pagesRead / pages) : 0;
  if (status === "marking") return 0.5;
  if (status === "refereeing") return 0.8;
  if (status === "feedback") return 0.9;
  return 0;
}

export type ProgressState = "empty" | "working" | "retrying" | "stalled" | "problem" | "done";

export interface ClassProgress {
  state: ProgressState;
  total: number;
  finished: number;
  /** Papers the server is still working on, and how many are at each step. */
  busy: number;
  waiting: number;
  reading: number;
  marking: number;
  settling: number;
  feedback: number;
  /** Papers stopped with a problem: they need the teacher. */
  problems: number;
  /** How far through the papers that have not hit a problem are, 0 to 1. */
  fraction: number;
  pagesRead: number;
  pages: number;
  /** When a job for this class last started, finished or was picked up, or null if none has. */
  lastActivity: number | null;
  /** How long since then (or since the class was first seen busy, when it has no jobs yet). */
  quietFor: number;
  /** When a step that failed will be tried again, if that is what the class is waiting for. */
  retryAt: number | null;
}

/**
 * `seenBusySince` is when this class was first seen with work to do; it stands in for the last activity
 * of a class that has no jobs yet, so papers that never start are noticed too.
 */
export function classProgress(scripts: ProgressScript[], jobs: ProgressJob[], nowMs: number, seenBusySince: number = nowMs): ClassProgress {
  // Only the jobs of each paper's present run: one that is read again keeps its earlier jobs, and counting
  // those would show its pages as already read.
  const started = new Map(scripts.map((s) => [s.id, s.run_started_at ? Date.parse(s.run_started_at) : 0]));
  const own = jobs.filter((j) => j.script_id != null && started.has(j.script_id) && Date.parse(j.created_at) >= (started.get(j.script_id) ?? 0));
  const pagesOf = (id: string) => own.filter((j) => j.script_id === id && j.kind === "read_page");
  const count = (status: string) => scripts.filter((s) => (s.status ?? "pending") === status).length;
  const finished = scripts.filter((s) => FINISHED.includes(s.status ?? "")).length;
  const problems = scripts.filter((s) => PROBLEM.includes(s.status ?? "")).length;
  const busy = scripts.filter((s) => BUSY_STATUSES.includes(s.status ?? "pending")).length;
  const going = scripts.filter((s) => !PROBLEM.includes(s.status ?? ""));
  const fraction = going.length ? going.reduce((n, s) => { const p = pagesOf(s.id); return n + scriptFraction(s.status, p.filter((j) => j.status === "done").length, p.length); }, 0) / going.length : 0;
  const reads = own.filter((j) => j.kind === "read_page");
  const times = own.flatMap((j) => [Date.parse(j.updated_at), j.locked_at ? Date.parse(j.locked_at) : NaN]).filter((t) => Number.isFinite(t));
  const lastActivity = times.length ? Math.max(...times) : null;
  const quietFor = Math.max(0, nowMs - (lastActivity ?? seenBusySince));
  // A step that failed is queued again for a little later; until then nothing is expected to move.
  const waits = own.filter((j) => j.status === "queued" && j.attempts > 0).map((j) => Date.parse(j.run_after)).filter((t) => Number.isFinite(t) && t > nowMs);
  const inHand = own.some((j) => j.status === "running");
  const retryAt = waits.length && !inHand ? Math.min(...waits) : null;
  const state: ProgressState = !scripts.length ? "empty"
    : busy > 0 ? (retryAt != null ? "retrying" : quietFor >= STALL_MS ? "stalled" : "working")
    : problems > 0 ? "problem" : "done";
  return {
    state, total: scripts.length, finished, busy, problems, fraction,
    waiting: count("pending"), reading: count("reading"), marking: count("marking"), settling: count("refereeing"), feedback: count("feedback"),
    pagesRead: reads.filter((j) => j.status === "done").length, pages: reads.length,
    lastActivity, quietFor, retryAt,
  };
}

export interface ProgressSample { at: number; fraction: number }

/** Only what the last few minutes show: the first papers of a class are slower (nothing is cached yet). */
const WINDOW_MS = 240_000;
/** Less than this watched, or less than this gained, says nothing about the pace. */
const MIN_WATCHED_MS = 40_000;
const MIN_GAINED = 0.03;

/**
 * Roughly how long is left, from how fast the class has moved while this page has been watching, or
 * null when it has not watched long enough to say. An estimate from the pace seen, nothing more.
 */
export function remainingMs(samples: ProgressSample[], nowMs: number): number | null {
  const recent = samples.filter((s) => nowMs - s.at <= WINDOW_MS);
  const first = recent[0], last = recent.at(-1);
  if (!first || !last || last.at - first.at < MIN_WATCHED_MS) return null;
  const gained = last.fraction - first.fraction;
  if (gained < MIN_GAINED || last.fraction >= 1) return null;
  return ((1 - last.fraction) / gained) * (last.at - first.at);
}

/** "about 4 minutes left". Never more exact than the estimate is. */
export function leftText(ms: number): string {
  if (ms < 60_000) return "under a minute left";
  const minutes = Math.ceil(ms / 60_000);
  return minutes > 60 ? "over an hour left" : `about ${minutes} minute${minutes === 1 ? "" : "s"} left`;
}

/** "6 seconds ago", for the line that shows the class is still moving. */
export function agoText(ms: number): string {
  if (ms < 5_000) return "just now";
  if (ms < 90_000) return `${Math.round(ms / 1000)} seconds ago`;
  const minutes = Math.round(ms / 60_000);
  return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
}

/** The steps the class is at, in the order a paper goes through them: "3 being read · 6 being marked". */
export function stepsText(p: Pick<ClassProgress, "waiting" | "reading" | "marking" | "settling" | "feedback">): string {
  return [
    p.reading ? `${p.reading} being read` : "",
    p.marking ? `${p.marking} being marked` : "",
    p.settling ? `${p.settling} having disagreements settled` : "",
    p.feedback ? `${p.feedback} getting feedback written` : "",
    p.waiting ? `${p.waiting} waiting ${p.waiting === 1 ? "its" : "their"} turn` : "",
  ].filter(Boolean).join(" · ");
}

/**
 * One line for a list of assessments: where each one's marking has got to, without opening it.
 * Null for an assessment with no papers yet.
 */
export function listStatus(scripts: (ProgressScript & { needs_review_count?: number | null })[]): { tone: "working" | "problem" | "done"; text: string } | null {
  if (!scripts.length) return null;
  const total = scripts.length;
  const finished = scripts.filter((s) => FINISHED.includes(s.status ?? "")).length;
  const problems = scripts.filter((s) => PROBLEM.includes(s.status ?? "")).length;
  if (scripts.some((s) => BUSY_STATUSES.includes(s.status ?? "pending"))) return { tone: "working", text: `Being marked: ${finished} of ${total} done` };
  if (problems) return { tone: "problem", text: `${problems} of ${total} stopped with a problem` };
  const toCheck = scripts.reduce((n, s) => n + (s.needs_review_count ?? 0), 0);
  return { tone: "done", text: `${total} marked${toCheck ? ` · ${toCheck} to check` : ""}` };
}
