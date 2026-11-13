import { budgetLevel, monthStartUtc } from "./budget";

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
const MARKING_KINDS = new Set(["read_page", "mark_script", "referee", "feedback", "examiner_report", "similar_answers", "read_name"]);
export const BUDGET_MESSAGE = "Monthly spend limit reached. Raise the limit in Settings or wait until next month, then press Retry.";

export class BudgetPausedError extends Error {
  constructor() { super(BUDGET_MESSAGE); this.name = "BudgetPausedError"; }
}

export async function monthlyCredits(admin: Admin, teacherId: string, now = new Date()): Promise<number> {
  const { data, error } = await admin.rpc("teacher_month_credits", { p_teacher: teacherId, p_month: monthStartUtc(now) });
  if (error) throw new Error("Couldn't check monthly AI spend");
  return Number(data ?? 0);
}

/** Checked before every AI request, including corrections and retries. In-flight calls may finish. */
export async function assertWithinBudget(admin: Admin, teacherId: string, kind: string) {
  if (!MARKING_KINDS.has(kind)) return;
  const { data: profile, error } = await admin.from("profiles").select("monthly_credit_limit").eq("id", teacherId).single();
  if (error) throw new Error("Couldn't check the monthly spend limit");
  if (profile?.monthly_credit_limit == null) return;
  const spent = await monthlyCredits(admin, teacherId);
  if (budgetLevel(spent, Number(profile.monthly_credit_limit)) === "stopped") throw new BudgetPausedError();
}
