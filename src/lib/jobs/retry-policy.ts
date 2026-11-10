/** Pure scheduling rules for the AI job queue. */
export const MAX_JOB_ATTEMPTS = 3;
/** HTTP backoff for transient model errors (429 / 5xx / network), in ms. */
export const CALL_BACKOFF_MS = [2000, 6000, 15000];

export function nextJobState(attempts: number, now = Date.now(), failImmediately = false) {
  if (!failImmediately && attempts < MAX_JOB_ATTEMPTS) {
    return { status: "queued" as const, run_after: new Date(now + attempts * attempts * 30_000).toISOString() };
  }
  return { status: "failed" as const, run_after: null };
}

export function isTransientStatus(status: number | undefined): boolean {
  return status === undefined || status === 429 || status >= 500;
}
