/**
 * One split confirmation at a time for each test in this browser tab. No I/O of its own.
 *
 * Confirming runs in the tab for several minutes and rewrites each student's pages, crops and answer
 * rows as it goes. The button that starts it is disabled while it runs, but that is the state of one
 * component: hiding the upload, or switching to another tab of the page and back, mounts the component
 * again with the button live while the first run carries on unseen. A second run started then deletes
 * what the first has written for a student; when one class was confirmed twice like this and the tab
 * was closed after the first run's success message, the second run died part-way, one script was left
 * with reading jobs but no answer rows, and every one of its pages failed to read.
 */
const running = new Set<string>();

export const CONFIRM_RUNNING_MESSAGE = "This test's scans are already being confirmed in this tab. Leave the tab open until that has finished.";

export const confirmRunning = (assessmentId: string) => running.has(assessmentId);

/** Runs `work` unless a confirmation for the same test is still running, in which case it refuses. */
export async function oneConfirmAtATime<T>(assessmentId: string, work: () => Promise<T>): Promise<T> {
  if (running.has(assessmentId)) throw new Error(CONFIRM_RUNNING_MESSAGE);
  running.add(assessmentId);
  try { return await work(); } finally { running.delete(assessmentId); }
}
