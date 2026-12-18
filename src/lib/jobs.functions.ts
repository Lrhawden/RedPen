import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAppAdmin } from "./admin-access";
import { FEEDBACK_PARTS } from "./feedback-tailoring";

/** Enqueue a database-held worker request so closing the browser cannot kill it. */
export const kickWorker = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { chainWorker } = await import("./jobs/worker-config.server");
    const { monthlyCredits, BUDGET_MESSAGE } = await import("./budget.server");
    const { budgetLevel } = await import("./budget");
    const { data: profile } = await supabaseAdmin.from("profiles").select("monthly_credit_limit").eq("id", context.userId).single();
    if (profile?.monthly_credit_limit != null) {
      const spent = await monthlyCredits(supabaseAdmin, context.userId);
      if (budgetLevel(spent, Number(profile.monthly_credit_limit)) !== "stopped") {
        await supabaseAdmin.from("ai_jobs").update({ status: "queued", run_after: new Date().toISOString(), error: null, locked_at: null }).eq("teacher_id", context.userId).eq("status", "queued").eq("error", BUDGET_MESSAGE);
      }
    }
    await chainWorker(supabaseAdmin, 0);
    return { queued: true };
  });

const enqueueInput = z.object({
  kind: z.enum(["extract_paper", "expand_scheme", "propose_regions", "write_breakdown"]),
  paperId: z.string().uuid(),
  payload: z.record(z.string(), z.unknown()).default({}),
});

export const stopSchemeExpansion = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { paperId: string }) => z.object({ paperId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: paper, error: ownershipError } = await context.supabase.from("papers").select("id").eq("id", data.paperId).maybeSingle();
    if (ownershipError || !paper) throw new Error("Paper not found");
    const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
    const { error } = await admin.from("ai_jobs").update({ status: "cancelled", error: null, locked_at: null })
      .eq("paper_id", paper.id).eq("teacher_id", context.userId).eq("kind", "expand_scheme").in("status", ["queued", "running"]);
    if (error) throw new Error("Couldn't stop expansion");
    return { ok: true };
  });

export const budgetStatus = createServerFn({ method: "GET" })
  .middleware([requireAppAdmin])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { monthlyCredits } = await import("./budget.server");
    const { budgetLevel } = await import("./budget");
    const { data: profile } = await supabaseAdmin.from("profiles").select("monthly_credit_limit").eq("id", context.userId).single();
    const spent = await monthlyCredits(supabaseAdmin, context.userId);
    const limit = profile?.monthly_credit_limit == null ? null : Number(profile.monthly_credit_limit);
    return { spent, limit, level: budgetLevel(spent, limit) };
  });

export const enqueuePaperJob = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: z.input<typeof enqueueInput>) => enqueueInput.parse(d))
  .handler(async ({ data, context }) => {
    // Ownership check through RLS as the signed-in teacher
    const { data: paper } = await context.supabase.from("papers").select("id").eq("id", data.paperId).maybeSingle();
    if (!paper) throw new Error("Paper not found");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: job, error } = await supabaseAdmin
      .from("ai_jobs")
      .insert({ teacher_id: context.userId, paper_id: data.paperId, kind: data.kind, payload: data.payload as never })
      .select("id")
      .single();
    if (error) throw new Error("Couldn't queue the job");
    return { jobId: job.id };
  });

export const retryJob = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { jobId: string }) => z.object({ jobId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: job } = await context.supabase.from("ai_jobs").select("id, status").eq("id", data.jobId).maybeSingle();
    if (!job) throw new Error("Job not found");
    if (job.status !== "failed") return { ok: true };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // An explicit owner retry also lifts a credit/policy pause.
    await supabaseAdmin.from("system_state").delete().eq("key", "ai_pause");
    await supabaseAdmin
      .from("ai_jobs")
      .update({ status: "queued", attempts: 0, error: null, run_after: new Date().toISOString() })
      .eq("id", data.jobId);
    return { ok: true };
  });

const readJobsInput = z.object({
  assessmentId: z.string().uuid(),
  jobs: z.array(z.object({ scriptId: z.string().uuid(), payload: z.record(z.string(), z.unknown()) })).max(2000),
  /** "turn": a page the app put the wrong way up is being read again, which is never charged. */
  reason: z.enum(["confirm", "turn"]).default("confirm"),
});

/** Queue read_page jobs for confirmed scripts. Ownership is checked through RLS first. */
export const enqueueReadJobs = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: z.input<typeof readJobsInput>) => readJobsInput.parse(d))
  .handler(async ({ data, context }) => {
    const { data: a } = await context.supabase.from("assessments").select("id, paper_id").eq("id", data.assessmentId).maybeSingle();
    if (!a) throw new Error("Assessment not found");
    const ids = [...new Set(data.jobs.map((j) => j.scriptId))];
    const { data: owned } = ids.length ? await context.supabase.from("scripts").select("id").eq("assessment_id", a.id).in("id", ids) : { data: [] };
    if ((owned ?? []).length !== ids.length) throw new Error("Script not found");
    if (!data.jobs.length) return { queued: 0 };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Pay per batch (billing.ts): the pages are taken from what was paid for this assessment before anything is queued.
    if (data.reason === "confirm") {
      const { chargeScripts, scriptPageCounts } = await import("./billing.server");
      const [{ data: billed }, counts] = await Promise.all([
        supabaseAdmin.from("scripts").select("id, billed_at").in("id", ids),
        scriptPageCounts(supabaseAdmin, ids),
      ]);
      const wasBilled = new Map((billed ?? []).map((s) => [s.id, !!s.billed_at]));
      await chargeScripts(supabaseAdmin, context.userId, a.id, a.paper_id, ids.map((id) => ({ scriptId: id, pages: counts.get(id) ?? 0, remark: wasBilled.get(id) ?? false })));
    }
    // Replace any not-yet-run reading jobs for these scripts
    await supabaseAdmin.from("ai_jobs").delete().in("script_id", ids).eq("kind", "read_page").eq("status", "queued");
    const { error } = await supabaseAdmin.from("ai_jobs").insert(
      data.jobs.map((j) => ({ teacher_id: context.userId, paper_id: a.paper_id, script_id: j.scriptId, kind: "read_page", payload: j.payload as never })),
    );
    if (error) throw new Error("Couldn't queue reading");
    await breakdownForAssessment(supabaseAdmin, context.userId, a.id);
    return { queued: data.jobs.length };
  });

/** Re-queue a script's failed reading jobs and put it back into reading. */
export const retryScript = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { scriptId: string }) => z.object({ scriptId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: s } = await context.supabase.from("scripts").select("id").eq("id", data.scriptId).maybeSingle();
    if (!s) throw new Error("Script not found");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("system_state").delete().eq("key", "ai_pause");
    // A script left without answer rows cannot be read; put them back before its pages are tried again.
    const { restoreMissingAnswers } = await import("./jobs/script-answers.server");
    await restoreMissingAnswers(supabaseAdmin, s.id);
    const { data: failed } = await supabaseAdmin.from("ai_jobs").update({ status: "queued", attempts: 0, error: null, run_after: new Date().toISOString() })
      .eq("script_id", s.id).eq("status", "failed").select("kind");
    const { BUDGET_MESSAGE } = await import("./budget.server");
    const { data: budgetPaused } = await supabaseAdmin.from("ai_jobs").update({ status: "queued", attempts: 0, error: null, run_after: new Date().toISOString() }).eq("script_id", s.id).eq("status", "queued").eq("error", BUDGET_MESSAGE).select("kind");
    const kinds = new Set([...(failed ?? []), ...(budgetPaused ?? [])].map((j) => j.kind));
    const status = kinds.has("read_page") ? "reading" : kinds.has("mark_script") ? "marking" : kinds.has("referee") ? "refereeing" : kinds.has("feedback") ? "feedback" : "reading";
    await supabaseAdmin.from("scripts").update({ status, error: null }).eq("id", s.id);
    return { ok: true };
  });

/**
 * Re-mark a script, either keeping transcriptions or re-reading everything. Pilot marks are kept.
 * Keeping the readings also keeps every mark the teacher has set: a teacher corrects a reading, sets a
 * few marks, then re-marks to see the rest again, and their own marks must not vanish with the AI's.
 * Re-reading everything starts the script afresh and clears them.
 */
export const remarkScript = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { scriptId: string; mode: "keep_transcriptions" | "full" }) => z.object({ scriptId: z.string().uuid(), mode: z.enum(["keep_transcriptions", "full"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: s } = await context.supabase.from("scripts").select("id, teacher_id, assessments(paper_id)").eq("id", data.scriptId).maybeSingle();
    if (!s) throw new Error("Script not found");
    const paperId = (s.assessments as unknown as { paper_id: string } | null)?.paper_id ?? null;
    // A typed paper has nothing to read: "Re-read and re-mark" marks its typed answers again.
    // Asked on its own so re-marking still works on a database without migration 0028's column.
    const { data: src } = await context.supabase.from("scripts").select("source").eq("id", s.id).maybeSingle();
    if (src?.source === "typed") data = { ...data, mode: "keep_transcriptions" };
    const runConfig = { run_started_at: new Date().toISOString() };
    const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
    // Pay per batch: a few re-marks of each assessment are free, then a re-mark is paid by the page (billing.ts).
    // Checked before anything is cleared, so a re-mark that needs paying leaves the script as it was.
    {
      const { chargeScripts, scriptPageCounts } = await import("./billing.server");
      const { data: row } = await admin.from("scripts").select("assessment_id").eq("id", s.id).single();
      const counts = await scriptPageCounts(admin, [s.id]);
      if (row) await chargeScripts(admin, context.userId, row.assessment_id, paperId, [{ scriptId: s.id, pages: counts.get(s.id) ?? 0, remark: true }]);
    }
    await admin.from("ai_jobs").delete().eq("script_id", s.id).in("kind", ["mark_script", "referee", "feedback"]).in("status", ["queued", "failed"]);
    const { data: ans } = await admin.from("answers").select("id, transcription_edited").eq("script_id", s.id);
    const ids = (ans ?? []).map((a) => a.id);
    const cleared = { marks: null, exam_marks: null, verdict: null, reason: null, agreement: null, review_reasons: [], needs_review: false, calc_check: "na", feedback: "", keyword: "" };
    if (data.mode === "full") {
      // Marks a teacher wrote on a teacher-marked script are theirs, not a review override, so even a fresh start keeps them.
      await admin.from("answers").update({ ...cleared, teacher_marks: null }).eq("script_id", s.id).is("teacher_marks_status", null);
      await admin.from("answers").update(cleared).eq("script_id", s.id).not("teacher_marks_status", "is", null);
    } else {
      await admin.from("answers").update(cleared).eq("script_id", s.id);
    }
    if (ids.length) await admin.from("passes").delete().in("answer_id", ids).in("pass_type", ["mark", "referee"]);
    await admin.from("script_feedback").delete().eq("script_id", s.id);
    if (data.mode === "full") {
      const unedited = (ans ?? []).filter((a) => !a.transcription_edited).map((a) => a.id);
      if (unedited.length) {
        await admin.from("answers").update({ transcription: "", alt_transcription: "", reading_status: "pending", reading_flags: [] }).in("id", unedited);
        await admin.from("passes").delete().in("answer_id", unedited).eq("pass_type", "read");
      }
      const { count } = await admin.from("ai_jobs").update({ status: "queued", attempts: 0, error: null, result: null, run_after: new Date().toISOString() }, { count: "exact" }).eq("script_id", s.id).eq("kind", "read_page");
      if (!count) throw new Error("This script has no pages to read. Confirm its pages again.");
      await admin.from("scripts").update({ ...runConfig, status: "reading", error: null, total_marks: null, exam_total: null, needs_review_count: 0, reviewed_at: null }).eq("id", s.id);
    } else {
      await admin.from("scripts").update({ ...runConfig, status: "marking", error: null, total_marks: null, exam_total: null, needs_review_count: 0, reviewed_at: null }).eq("id", s.id);
      await admin.from("ai_jobs").insert({ teacher_id: s.teacher_id, script_id: s.id, paper_id: paperId, kind: "mark_script", payload: {} });
    }
    return { ok: true };
  });

/** Rewrite feedback for a script (teacher marks are used where set). */
export const rewriteFeedback = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { scriptId: string }) => z.object({ scriptId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: s } = await context.supabase.from("scripts").select("id, teacher_id, status, assessments(id, paper_id)").eq("id", data.scriptId).maybeSingle();
    if (!s) throw new Error("Script not found");
    if (!["marked", "reviewed"].includes(s.status ?? "")) throw new Error("This script hasn't finished marking yet");
    const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
    const assessment = s.assessments as unknown as { id: string; paper_id: string } | null;
    // The breakdown is read when the marked papers are printed, so it may finish after the feedback does.
    if (assessment) await breakdownForAssessment(admin, s.teacher_id, assessment.id);
    await admin.from("ai_jobs").insert({ teacher_id: s.teacher_id, script_id: s.id, paper_id: assessment?.paper_id ?? null, kind: "feedback", payload: {} });
    await admin.from("scripts").update({ status: "feedback" }).eq("id", s.id);
    return { ok: true };
  });

/** After a teacher deletes a student, class, assessment or paper: remove the queued files now. */
export const purgeDeletedFiles = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { drainPurge } = await import("./retention.server");
    return { purged: await drainPurge(supabaseAdmin) };
  });

type ServiceClient = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];

/**
 * Queues the paper's question breakdowns when this assessment's feedback uses them and some are
 * missing, so they are written once, before the first student's feedback.
 */
async function breakdownForAssessment(admin: ServiceClient, teacherId: string, assessmentId: string) {
  const { data: a } = await admin.from("assessments").select("paper_id, feedback_parts").eq("id", assessmentId).maybeSingle();
  if (!a) return;
  const { BREAKDOWN_PARTS, feedbackParts } = await import("./feedback-tailoring");
  if (!feedbackParts(a.feedback_parts).some((p) => BREAKDOWN_PARTS.includes(p))) return;
  const { queueBreakdownIfNeeded } = await import("./jobs/write-breakdown.server");
  await queueBreakdownIfNeeded(admin, teacherId, a.paper_id);
}

const feedbackSettingsInput = z.object({
  assessmentId: z.string().uuid(),
  parts: z.array(z.enum(FEEDBACK_PARTS)),
  limit: z.number().int().min(1).max(50).nullable(),
  priority: z.enum(["long_first", "most_lost", "paper_order"]),
});

/** Saves an assessment's feedback choices and, if they now need breakdowns the paper lacks, queues them. */
export const saveFeedbackSettings = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: z.input<typeof feedbackSettingsInput>) => feedbackSettingsInput.parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("assessments")
      .update({ feedback_parts: data.parts, feedback_limit: data.limit, feedback_priority: data.priority })
      .eq("id", data.assessmentId);
    if (error) throw new Error("Couldn't save the feedback settings");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await breakdownForAssessment(supabaseAdmin, context.userId, data.assessmentId);
    return { ok: true };
  });

/** Queues the class examiner report for an assessment. Ownership is checked through RLS first. */
export const requestExaminerReport = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { assessmentId: string }) => z.object({ assessmentId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: a } = await context.supabase.from("assessments").select("id, paper_id").eq("id", data.assessmentId).maybeSingle();
    if (!a) throw new Error("Assessment not found");
    const { count } = await context.supabase.from("scripts").select("id", { count: "exact", head: true }).eq("assessment_id", a.id).in("status", ["marked", "reviewed"]);
    if (!count) throw new Error("Mark some scripts first.");
    const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
    const { data: job, error } = await admin.from("ai_jobs").insert({ teacher_id: context.userId, paper_id: null, kind: "examiner_report", payload: { assessment_id: a.id } }).select("id").single();
    if (error || !job) throw new Error("Couldn't queue the report");
    const { data: existing } = await admin.from("examiner_reports").select("assessment_id").eq("assessment_id", a.id).maybeSingle();
    const { error: saveError } = existing
      ? await admin.from("examiner_reports").update({ job_id: job.id }).eq("assessment_id", a.id)
      : await admin.from("examiner_reports").insert({ assessment_id: a.id, teacher_id: context.userId, job_id: job.id });
    if (saveError) throw new Error("Couldn't queue the report");
    const { chainWorker } = await import("./jobs/worker-config.server");
    await chainWorker(admin, 0).catch(() => {});
    return { jobId: job.id };
  });
