import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAppAdmin } from "./admin-access";
import { assertAdmin, groupUsage, qualityStats, type AccountActivity, type CallRow, type MonthlySpend } from "./admin-stats";

type Ctx = { supabase: { rpc: (f: "has_role", a: { _user_id: string; _role: "admin" }) => PromiseLike<{ data: boolean | null }> }; userId: string };
async function requireAdmin(context: Ctx) {
  const { data } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  assertAdmin({ is_admin: data === true });
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export const adminUsage = createServerFn({ method: "GET" })
  .middleware([requireAppAdmin])
  .handler(async ({ context }) => {
    const admin = await requireAdmin(context as unknown as Ctx);
    const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
    const [{ data: calls }, { data: profiles }, { data: assessments }, { data: failed }] = await Promise.all([
      admin.from("ai_calls").select("teacher_id, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, cost_credits, latency_ms, ok, ai_jobs(paper_id, scripts(assessment_id))").gte("created_at", since).limit(20000),
      admin.from("profiles").select("id, full_name, school_name"),
      admin.from("assessments").select("id, title, papers(title)"),
      admin.from("ai_jobs").select("id, kind, status, error, attempts, updated_at, teacher_id, script_id").in("status", ["failed", "parked"]).order("updated_at", { ascending: false }).limit(100),
    ]);
    const teacher = new Map((profiles ?? []).map((p) => [p.id, `${p.full_name ?? "Unnamed"}${p.school_name ? ` (${p.school_name})` : ""}`]));
    const asmt = new Map((assessments ?? []).map((a) => [a.id, a.title || (a.papers as unknown as { title: string } | null)?.title || "Untitled"]));
    const rows: CallRow[] = (calls ?? []).map((c) => {
      const j = c.ai_jobs as unknown as { scripts: { assessment_id: string } | null } | null;
      return { ...c, assessment: j?.scripts?.assessment_id ?? null };
    });
    return {
      byModel: groupUsage(rows, (r) => r.model ?? "unknown"),
      byTeacher: groupUsage(rows, (r) => teacher.get(r.teacher_id) ?? "Unknown teacher"),
      byAssessment: groupUsage(rows, (r) => (r.assessment ? asmt.get(r.assessment) ?? "Deleted" : "Papers (not an assessment)")),
      failed: (failed ?? []).map((j) => ({ id: j.id, kind: j.kind, status: j.status, error: j.error, attempts: j.attempts, updated_at: j.updated_at, teacher: teacher.get(j.teacher_id) ?? "Unknown", script_id: j.script_id })),
    };
  });

/** Each account's sign-ins and estimated AI spend, summed in the database (migration 0026). */
export const adminAccounts = createServerFn({ method: "GET" })
  .middleware([requireAppAdmin])
  .handler(async ({ context }) => {
    const admin = await requireAdmin(context as unknown as Ctx);
    // These functions are newer than the generated types.
    const rpc = admin.rpc.bind(admin) as unknown as (f: string) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
    const [accounts, months] = await Promise.all([rpc("admin_account_activity"), rpc("admin_monthly_spend")]);
    if (accounts.error || months.error) throw new Error("Couldn't load accounts. Has migration 0026 been run?");
    const num = (v: unknown) => Number(v ?? 0);
    return {
      accounts: ((accounts.data ?? []) as AccountActivity[]).map((a) => ({ ...a, sign_ins_30d: num(a.sign_ins_30d), sign_ins_total: num(a.sign_ins_total), spend_this_month: num(a.spend_this_month), spend_last_month: num(a.spend_last_month), spend_total: num(a.spend_total), ai_calls_total: num(a.ai_calls_total) })),
      months: ((months.data ?? []) as MonthlySpend[]).map((m) => ({ ...m, ai_calls: num(m.ai_calls), spend_usd: num(m.spend_usd) })),
    };
  });

export const adminQuality = createServerFn({ method: "GET" })
  .middleware([requireAppAdmin])
  .handler(async ({ context }) => {
    const admin = await requireAdmin(context as unknown as Ctx);
    const [{ data: answers }, { data: reports }] = await Promise.all([
      admin.from("answers").select("agreement, needs_review, teacher_marks, marks, transcription_edited").limit(50000),
      admin.from("pilot_reports").select("stats").limit(1000),
    ]);
    return qualityStats(answers ?? [], reports ?? []);
  });

export const adminWorkerRuns = createServerFn({ method: "GET" })
  .middleware([requireAppAdmin])
  .handler(async ({ context }) => {
    const admin = await requireAdmin(context as unknown as Ctx);
    const { data, error } = await admin.from("worker_runs").select("id, started_at, ended_at, depth, processed, chained, outcome").order("started_at", { ascending: false }).limit(20);
    if (error) throw new Error("Couldn't load worker runs");
    return data ?? [];
  });

export const adminRetryJob = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { jobId: string }) => z.object({ jobId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await requireAdmin(context as unknown as Ctx);
    await admin.from("system_state").delete().eq("key", "ai_pause");
    const { data: job } = await admin.from("ai_jobs").update({ status: "queued", attempts: 0, error: null, run_after: new Date().toISOString() }).eq("id", data.jobId).in("status", ["failed", "parked"]).select("kind, script_id").maybeSingle();
    if (job?.script_id) {
      const status = job.kind === "read_page" ? "reading" : job.kind === "referee" ? "refereeing" : job.kind === "feedback" ? "feedback" : "marking";
      await admin.from("scripts").update({ status, error: null }).eq("id", job.script_id).in("status", ["error", "stuck"]);
    }
    return { ok: true };
  });
