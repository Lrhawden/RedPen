/**
 * The one thing a teacher should do next on a page, with the picture that shows it (illustrations.ts). Pure:
 * each page passes what it already knows and shows the card (NextStep.tsx). Owner's request: pictures that
 * gently direct teachers into the step they need to take next.
 */
import type { Illustration } from "./illustrations";
import { BUSY_STATUSES } from "./marking-progress";

export type AssessmentTab = "scans" | "mark" | "analysis";
export interface NextStep {
  image: Illustration;
  title: string;
  body: string;
  /** The assessment tab that holds the step, when the card should offer to go there. */
  tab?: AssessmentTab;
  /** A page elsewhere in the app that holds the step. */
  to?: "/classes" | "/papers" | "/assessments";
  action?: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** An assessment, from the class's size, its uploads and its papers: print, scan, check the split, wait, check flags, give feedback. */
export function assessmentNextStep(input: {
  students: number;
  batches: { status: string | null }[];
  scripts: { status: string | null; needs_review_count?: number | null }[];
  sorting: boolean;
}): NextStep {
  const { students, batches, scripts, sorting } = input;
  if (students === 0) return { image: "classList", title: "Add the class's students first", body: "Each student needs to be on the class list before their paper can be printed and marked.", to: "/classes", action: "Open classes" };
  const problems = scripts.filter((s) => s.status === "error").length;
  const busy = scripts.filter((s) => BUSY_STATUSES.includes(s.status ?? "pending")).length;
  const flagged = scripts.reduce((n, s) => n + (s.needs_review_count ?? 0), 0);
  if (busy > 0) return { image: "marking", title: "Marking is under way", body: `${plural(busy, "paper")} still being read and marked. It runs on our servers, so you can close this page and come back.`, tab: "mark", action: "See progress" };
  if (batches.some((b) => b.status === "awaiting_confirmation")) return { image: "scan", title: "Check the split, then confirm", body: "Make sure each student's pages are in the right place. Confirming starts the marking.", tab: "scans", action: "Check the split" };
  if (sorting || batches.some((b) => b.status === "processing" || b.status === "received")) return { image: "scan", title: "Sorting the pages", body: "The scans are being put in order in this tab. Keep it open until they are sorted.", tab: "scans" };
  if (problems > 0) return { image: "review", title: `${plural(problems, "paper")} stopped with a problem`, body: "Each one says what went wrong. Most only need trying again.", tab: "mark", action: "See the problems" };
  if (scripts.length > 0 && flagged > 0) return { image: "review", title: `Check ${plural(flagged, "flagged answer")}`, body: "Answers the marking was unsure of are grouped, so one decision settles every student who wrote the same thing.", tab: "mark", action: "Check flagged answers" };
  if (scripts.length > 0) return { image: "feedback", title: "Give your students their feedback", body: "Download each student's sheet with three things to fix, and the class report with what to teach next.", tab: "analysis", action: "Get the feedback" };
  return { image: "print", title: "Print a paper for every student", body: "Download the personalised papers below. Once the class has sat the test, scan the pile and upload it here.", tab: "scans" };
}

/** A paper: set it up, check its answer key, then use it for an assessment. Nothing while it is still being read. */
export function paperNextStep(input: { questions: number; extracting: boolean; status: string | null; ready: boolean; openQueries: number; blockers?: string[]; unchecked?: number }): NextStep | null {
  const { questions, extracting, status, ready, openQueries, blockers = [], unchecked = 0 } = input;
  if (extracting || questions === 0) return null;
  if (status === "ready") return { image: "print", title: "Set an assessment with this paper", body: "Choose a class, print a personalised paper for each student, and the paper is ready to sit.", to: "/assessments", action: "Go to assessments" };
  if (openQueries > 0) return { image: "markScheme", title: `Settle ${plural(openQueries, "query", "queries")} on the answer key`, body: "Some mark scheme lines can be read two ways. Choose what you meant, so every student is marked the same." };
  // The workflow goes through the key question by question before the button (the glowing box follows the same order).
  if (unchecked > 0) return { image: "markScheme", title: "Check the answer key", body: `${plural(unchecked, "question")} still to tick. Read each one's marks and what earns them, then tick Checked. The box to tick next is glowing.` };
  // Ticking questions as checked is not what stops the button: say what does, or a teacher who has ticked every one is left guessing.
  if (!ready && blockers.length) return { image: "markScheme", title: blockers.length === 1 ? "One thing left before it can be marked ready" : `${blockers.length} things left before it can be marked ready`, body: `${blockers.join(". ")}.` };
  if (ready) return { image: "markScheme", title: "Mark the paper ready", body: "The answer key is checked. Press Mark paper ready at the top, then set an assessment." };
  return { image: "markScheme", title: "Check the answer key", body: "Read each question's marks and what earns them, and tick it as checked. Then mark the paper ready." };
}

/** The dashboard: the first step of the whole journey not yet done. */
export function dashboardNextStep(input: { classes: number; students: number; papers: number; readyPapers: number; assessments: number }): NextStep {
  const { classes, students, papers, readyPapers, assessments } = input;
  if (classes === 0 || students === 0) return { image: "classList", title: classes === 0 ? "Add your first class" : "Add students to your class", body: "Type the names in or paste a list from your MIS. Each student gets a short code, so no names go on the papers.", to: "/classes", action: "Open classes" };
  if (papers === 0) return { image: "addTest", title: "Add a test", body: "Upload the mark scheme and, ideally, the question paper. Every question is listed for you to check.", to: "/papers", action: "Add a paper" };
  if (readyPapers === 0) return { image: "markScheme", title: "Check your paper's answer key", body: "Tick each question as checked and mark the paper ready.", to: "/papers", action: "Open papers" };
  if (assessments === 0) return { image: "print", title: "Set your first assessment", body: "Link a class to a ready paper, then print a personalised paper for every student.", to: "/assessments", action: "New assessment" };
  return { image: "feedback", title: "Carry on with your assessments", body: "Scan the next pile, check flagged answers, or give students their feedback.", to: "/assessments", action: "Open assessments" };
}
