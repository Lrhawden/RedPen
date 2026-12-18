import { AiBlockedError, AiTruncatedError } from "../ai/call-model.server";
import { nextJobState } from "./retry-policy";
import { extractPaper } from "./extract-paper.server";
import { expandScheme } from "./expand-scheme.server";
import { afterReadPage, failReadPage, readPage } from "./read-page.server";
import { feedback, markScript, referee } from "./mark-script.server";
import { proposeRegions } from "./propose-regions.server";
import { writeBreakdown } from "./write-breakdown.server";
import { examinerReport } from "./examiner-report.server";
import type { AiJob, JobContext } from "./types";
import { shouldChain, shouldWaitForRetry, workerLeaseSeconds } from "../worker-chain";
import { JobCancelledError } from "./cancellation";
import { CALLER_TIMEOUT_MS, chainWorker } from "./worker-config.server";
import { BudgetPausedError, BUDGET_MESSAGE } from "../budget.server";
import { CAP_MESSAGE, SpendCapError } from "../billing.server";

const CONCURRENCY = 4;
const MARKING_JOB_KINDS = ["mark_script", "referee", "feedback"];
const RETRY_WINDOW_MS = 90_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Bounded queue run: four independent claim loops, with a single-flight lease. */
export async function runWorker(maxMs = 45_000, opts: { depth?: number } = {}) {
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  const started = Date.now();
  const depth = opts.depth ?? 0;
  const { data: run, error: runError } = await admin.from("worker_runs").insert({ depth, caller_timeout_ms: CALLER_TIMEOUT_MS }).select("id").single();
  if (runError || !run) throw new Error("Couldn't record worker run");
  let processed = 0, chained = false, outcome = "error";
  let token: string | null = null;
  // Recording the run's end must not hide whatever went wrong inside it: a throw from
  // "finally" replaces the original error, so remember the failure and raise it afterwards.
  let completionError: Error | null = null;
  let outcomeResult: { processed: number; chained?: boolean; skipped?: true } = { processed: 0, chained: false };
  try {
    const lease = await admin.rpc("acquire_worker_lease", { p_seconds: workerLeaseSeconds(CALLER_TIMEOUT_MS) });
    if (lease.error) throw new Error("Couldn't acquire worker lease");
    token = lease.data;
    if (!token) {
      outcome = "skipped";
      outcomeResult = { processed: 0, skipped: true as const };
    } else {
      const result = await runLeased(admin, started, maxMs);
      processed = result.processed;
      outcome = result.blocked ? "blocked" : result.paused ? "paused" : "completed";
      // Only this run's token can release this lease; never release a successor's lease.
      const release = await admin.rpc("release_worker_lease", { p_token: token });
      if (release.error) throw new Error("Couldn't release worker lease");
      token = null;
      if (shouldChain({ timedOut: result.timedOut, blocked: result.blocked, paused: result.paused, readyRemaining: result.readyRemaining, dueSoon: result.dueSoon, depth })) {
        try {
          await chainWorker(admin, depth + 1);
          chained = true;
        } catch {
          outcome = "chain_failed";
        }
      }
      outcomeResult = { processed, chained };
    }
  } finally {
    if (token) await admin.rpc("release_worker_lease", { p_token: token });
    const endedAt = new Date();
    const ended = await admin.from("worker_runs").update({
      ended_at: endedAt.toISOString(),
      processed,
      chained,
      outcome,
      finished_before_caller_timeout: endedAt.getTime() - started < CALLER_TIMEOUT_MS,
    }).eq("id", run.id);
    if (ended.error) completionError = new Error("Couldn't record worker completion");
  }
  if (completionError) throw completionError;
  return outcomeResult;
}

async function queueStatus(admin: JobContext["admin"]) {
  const now = Date.now();
  const { data, error } = await admin.from("ai_jobs").select("run_after").eq("status", "queued")
    .lte("run_after", new Date(now + RETRY_WINDOW_MS).toISOString()).order("run_after").limit(1000);
  if (error) throw new Error("Couldn't check remaining jobs");
  const rows = data ?? [];
  return {
    readyRemaining: rows.filter((j) => Date.parse(j.run_after) <= now).length,
    dueSoon: rows.length,
    nextDueMs: rows[0] ? Date.parse(rows[0].run_after) : null,
  };
}

async function runLeased(admin: JobContext["admin"], started: number, maxMs: number) {
  const { data: pause } = await admin.from("system_state").select("value").eq("key", "ai_pause").maybeSingle();
  let paused = !!pause;
  const claimEnds = started + maxMs;
  let processed = 0;
  let blockedRun = false;
  let stop = false;

  // Each worker claims one job at a time: a slow job never holds up a batch of eight.
  await Promise.all(Array.from({ length: paused ? 1 : CONCURRENCY }, async () => {
    while (!stop && Date.now() < claimEnds) {
      const { data: jobs, error } = await admin.rpc("claim_jobs", { p_limit: 1 });
      if (error) throw new Error("Couldn't claim a job");
      const job = jobs?.[0];
      if (job) {
        const res = await runOne(admin, job);
        processed++;
        if (res === "blocked") { blockedRun = true; stop = true; }
        else if (res === "done" && paused) {
          await admin.from("system_state").delete().eq("key", "ai_pause");
          paused = false;
          stop = true; // a successful probe ends this run; the next run resumes normal batches
        }
        continue;
      }

      const status = await queueStatus(admin);
      const now = Date.now();
      if (status.readyRemaining > 0) continue; // another claimant may be between claim and update
      if (status.nextDueMs != null && shouldWaitForRetry(now, claimEnds, status.nextDueMs)) {
        await sleep(Math.min(1000, Math.max(1, status.nextDueMs - now)));
        continue;
      }
      stop = true;
    }
  }));

  const status = await queueStatus(admin);
  return {
    processed,
    timedOut: Date.now() >= claimEnds,
    blocked: blockedRun,
    paused,
    readyRemaining: status.readyRemaining,
    dueSoon: status.dueSoon,
  };
}

/** Exported for tests, which pass their own handler. */
export async function runOne(admin: JobContext["admin"], job: AiJob, handlerOverride?: (c: JobContext) => Promise<unknown>): Promise<"done" | "retry" | "blocked"> {
  const handler = handlerOverride ?? HANDLERS[job.kind];
  if (!handler) {
    // No handler for this kind: park it visibly for an admin instead of looping.
    await admin.from("ai_jobs").update({ status: "parked", attempts: Math.max(0, job.attempts - 1), locked_at: null, error: `Parked: no handler for job kind "${job.kind}"` }).eq("id", job.id);
    if (job.script_id) await admin.from("scripts").update({ status: "stuck", error: "Stuck — contact admin" }).eq("id", job.script_id);
    return "retry";
  }
  try {
    const result = await handler({ admin, job });
    await admin.from("ai_jobs").update({ status: "done", result: (result ?? {}) as never, error: null, locked_at: null }).eq("id", job.id);
    if (job.kind === "read_page" && job.script_id) await afterReadPage(admin, job.script_id);
    return "done";
  } catch (e) {
    if (e instanceof JobCancelledError) return "retry";
    if (e instanceof BudgetPausedError) {
      // One teacher reaching their own limit must not stop the queue for everyone else. Fail this job and
      // that teacher's waiting marking jobs, so they stop being retried, and carry on with other teachers' work.
      await admin.from("ai_jobs").update({ status: "failed", error: BUDGET_MESSAGE, locked_at: null }).eq("id", job.id);
      await admin.from("ai_jobs").update({ status: "failed", error: BUDGET_MESSAGE, locked_at: null })
        .eq("teacher_id", job.teacher_id).eq("status", "queued").in("kind", MARKING_JOB_KINDS);
      if (job.script_id) await admin.from("scripts").update({ status: "error", error: BUDGET_MESSAGE }).eq("id", job.script_id);
      return "retry";
    }
    if (e instanceof SpendCapError) {
      // The class has used what was paid for it: stop this job without retrying. Its other jobs stop the same way
      // at their first request, so nothing more is spent and other classes carry on.
      await admin.from("ai_jobs").update({ status: "failed", error: CAP_MESSAGE, locked_at: null }).eq("id", job.id);
      if (job.script_id) await admin.from("scripts").update({ status: "error", error: CAP_MESSAGE }).eq("id", job.script_id);
      return "retry";
    }
    if (e instanceof AiBlockedError) {
      const msg = e.status === 402 ? "The Anthropic account has a billing problem. Fix it, then press Retry." : e.status === 401 ? "The AI key is missing or invalid. Ask an admin, then press Retry." : "AI access is blocked for this key. Ask an admin, then press Retry.";
      await admin.from("system_state").upsert({ key: "ai_pause", value: { status: e.status, at: new Date().toISOString() } });
      await admin.from("ai_jobs").update({ status: "failed", error: msg, locked_at: null }).eq("id", job.id);
      if (job.script_id) await admin.from("scripts").update({ status: "error", error: msg }).eq("id", job.script_id);
      return "blocked";
    }
    // A reply cut off twice has already had its one retry with more room; running the job again would only repeat it.
    const next = nextJobState(job.attempts, Date.now(), e instanceof AiTruncatedError);
    const message = (e instanceof Error ? e.message : "Unknown error").slice(0, 300);
    await admin
      .from("ai_jobs")
      .update({ status: next.status, error: message, locked_at: null, ...(next.run_after ? { run_after: next.run_after } : {}) })
      .eq("id", job.id);
    if (next.status === "failed" && job.script_id) {
      if (job.kind === "read_page") await failReadPage(admin, job.script_id);
      else await admin.from("scripts").update({ status: "error", error: "Marking didn't finish for this script. Press Retry to try again." }).eq("id", job.script_id);
    }
    return "retry";
  }
}

const HANDLERS: Partial<Record<string, (c: JobContext) => Promise<unknown>>> = {
  extract_paper: extractPaper,
  expand_scheme: expandScheme,
  propose_regions: proposeRegions,
  write_breakdown: writeBreakdown,
  examiner_report: examinerReport,
  read_page: readPage,
  mark_script: markScript,
  referee,
  feedback,
};
