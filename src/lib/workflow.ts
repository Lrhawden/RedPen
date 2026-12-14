/**
 * The teacher's journey through RedPen, in order: a class (and its students), a paper (and its answer key), then an
 * assessment (print, scan, check the split, marking, flagged answers, feedback). Pure: pages pass what they know and
 * get back which step is next, so the box or button that holds it can glow (the `glow` utility in styles.css).
 * Owner's request: "have the box that is next on the workflow glow so the teacher knows where to click next".
 */

/** Where the whole journey has got to, from the dashboard's counts. "carryOn" once there is an assessment. */
export type JourneyStage = "class" | "students" | "paper" | "answerKey" | "assessment" | "carryOn";

export function journeyStage(input: { classes: number; students: number; papers: number; readyPapers: number; assessments: number }): JourneyStage {
  const { classes, students, papers, readyPapers, assessments } = input;
  if (classes === 0) return "class";
  if (students === 0) return "students";
  if (papers === 0) return "paper";
  if (readyPapers === 0) return "answerKey";
  if (assessments === 0) return "assessment";
  return "carryOn";
}

/** The page (top menu item) each stage's work is on. */
export const STAGE_PAGE: Record<JourneyStage, "/classes" | "/papers" | "/assessments"> = {
  class: "/classes",
  students: "/classes",
  paper: "/papers",
  answerKey: "/papers",
  assessment: "/assessments",
  carryOn: "/assessments",
};

/**
 * The menu item that should glow: the stage's page, unless the teacher is already on it, the journey is set up, or they
 * are on the dashboard, whose next step card already has a glowing button to the same page.
 */
export function navGlow(stage: JourneyStage | null, pathname: string): string | null {
  if (!stage || stage === "carryOn" || pathname === "/dashboard") return null;
  const page = STAGE_PAGE[stage];
  return pathname === page || pathname.startsWith(`${page}/`) ? null : page;
}

/** The five headline steps shown on the dashboard, each done or not, with the one to do now. */
export const JOURNEY: { stage: Exclude<JourneyStage, "carryOn">; title: string; body: string }[] = [
  { stage: "class", title: "Create a class", body: "Give it a name and year group, and choose how strictly it is marked." },
  { stage: "students", title: "Add the students", body: "Paste a list from your MIS or a spreadsheet, or add them one at a time." },
  { stage: "paper", title: "Add a paper", body: "Name it, then upload the mark scheme and, ideally, the question paper." },
  { stage: "answerKey", title: "Check the answer key", body: "Tick each question as checked, then press Mark paper ready." },
  { stage: "assessment", title: "Set an assessment", body: "Choose the class and the ready paper. Then print, scan, check and give feedback." },
];
const ORDER: JourneyStage[] = ["class", "students", "paper", "answerKey", "assessment", "carryOn"];
export const stageDone = (step: JourneyStage, current: JourneyStage) => ORDER.indexOf(step) < ORDER.indexOf(current);

/** An assessment's own steps, in order, for the trail at the top of its page. */
export type AssessmentStage = "print" | "scan" | "split" | "marking" | "review" | "feedback";
export const ASSESSMENT_STEPS: { stage: AssessmentStage; label: string }[] = [
  { stage: "print", label: "Print" },
  { stage: "scan", label: "Scan and upload" },
  { stage: "split", label: "Check the split" },
  { stage: "marking", label: "Marking" },
  { stage: "review", label: "Check flagged answers" },
  { stage: "feedback", label: "Give feedback" },
];

/**
 * Which of an assessment's steps is next. `printed` is remembered in this browser once a print file has been made, so
 * the glow moves from Print to the upload box; any upload means printing is done anyway.
 */
export function assessmentStage(input: {
  printed: boolean;
  batches: { status: string | null }[];
  scripts: { status: string | null; needs_review_count?: number | null }[];
  busy: readonly string[];
  sorting: boolean;
}): AssessmentStage {
  const { printed, batches, scripts, busy, sorting } = input;
  if (scripts.some((s) => busy.includes(s.status ?? "pending"))) return "marking";
  if (batches.some((b) => b.status === "awaiting_confirmation")) return "split";
  if (sorting || batches.some((b) => b.status === "processing" || b.status === "received")) return "split";
  if (scripts.some((s) => s.status === "error")) return "marking";
  if (scripts.some((s) => (s.needs_review_count ?? 0) > 0)) return "review";
  if (scripts.length > 0) return "feedback";
  if (printed || batches.length > 0) return "scan";
  return "print";
}

/**
 * Which field of a form is next, so it can glow. A required field glows until it is filled; an optional one until it
 * is filled or the teacher has moved past it (`furthest`: one past the last field they left). Null means every field
 * is settled and the form's main button is next.
 */
export function nextField<K extends string>(steps: { key: K; done: boolean; required?: boolean }[], furthest: number): K | null {
  const i = steps.findIndex((s, i) => !s.done && (s.required || i >= furthest));
  return i === -1 ? null : steps[i]!.key;
}
