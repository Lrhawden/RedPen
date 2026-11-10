/** Pure rules for chaining worker runs. */
export const MAX_CHAIN_DEPTH = 40;

/** A cut-off run blocks successors only briefly beyond the caller's deadline. */
export function workerLeaseSeconds(callerTimeoutMs: number): number {
  return Math.ceil(callerTimeoutMs / 1000) + 20;
}

export interface RunEnd { timedOut: boolean; blocked: boolean; paused: boolean; readyRemaining: number; dueSoon?: number; depth: number }

/** Chain for ready work at the claim deadline, or for a retry due within 90 seconds. */
export function shouldChain(r: RunEnd): boolean {
  return !r.blocked && !r.paused && ((r.timedOut && r.readyRemaining > 0) || (r.dueSoon ?? 0) > 0) && r.depth < MAX_CHAIN_DEPTH;
}

/** Idle runs may wait for a near retry only while claiming is still open. */
export function shouldWaitForRetry(nowMs: number, claimEndsMs: number, runAfterMs: number): boolean {
  return runAfterMs > nowMs && runAfterMs <= nowMs + 90_000 && runAfterMs <= claimEndsMs;
}

/**
 * Simulated drain time (seconds) for n equal jobs.
 * Each run claims until budgetS has passed (finishing in-flight jobs), with `concurrency` workers.
 * Without chaining the next run waits for the backstop interval.
 */
export function simulateDrain(o: { jobs: number; jobSeconds: number; concurrency: number; budgetS: number; batch: number; chain: boolean; backstopS: number; chainGapS?: number }) {
  let left = o.jobs, t = 0, runs = 0;
  while (left > 0) {
    runs++;
    let runT = 0;
    while (left > 0 && runT < o.budgetS) {
      const take = Math.min(o.batch, left);
      runT += Math.ceil(take / o.concurrency) * o.jobSeconds;
      left -= take;
    }
    t += runT;
    if (left > 0) t += o.chain ? (o.chainGapS ?? 2) : Math.max(0, o.backstopS - runT);
  }
  return { seconds: t, runs };
}
