import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireAppAdmin } from "./admin-access";
import { billFor, upToEstimate, type Bill } from "./billing";

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];

const papersInput = z.object({
  assessmentId: z.string().uuid(),
  /** One entry a student: the pages that will be read. Leave pages out to use the student's confirmed pages (a re-mark). */
  papers: z.array(z.object({ studentId: z.string().uuid(), pages: z.number().int().min(0).max(500).optional() })).max(1000),
});

export type Quote = { mode: "free" } | { mode: "covered" | "pay"; bill: Bill };

/** The bill for confirming these students' papers, worked out on the server from what was paid and used. */
async function quoteFor(admin: Admin, teacherId: string, assessment: { id: string; paper_id: string | null }, papers: z.infer<typeof papersInput>["papers"]): Promise<Quote> {
  const { marksFree, loadAccount, scriptPageCounts } = await import("./billing.server");
  if (await marksFree(admin, teacherId)) return { mode: "free" };
  const ids = papers.map((p) => p.studentId);
  const { data: scripts } = ids.length
    ? await admin.from("scripts").select("id, student_id, billed_at").eq("assessment_id", assessment.id).in("student_id", ids)
    : { data: [] };
  const byStudent = new Map((scripts ?? []).map((s) => [s.student_id, s]));
  const missing = papers.filter((p) => p.pages == null).map((p) => byStudent.get(p.studentId)?.id).filter((x): x is string => !!x);
  const counts = await scriptPageCounts(admin, missing);
  const account = await loadAccount(admin, teacherId, assessment.id, assessment.paper_id);
  const bill = billFor(papers.map((p) => {
    const s = byStudent.get(p.studentId);
    return { pages: p.pages ?? (s ? counts.get(s.id) ?? 0 : 0), remark: !!s?.billed_at };
  }), account);
  return { mode: bill.pagesDue > 0 ? "pay" : "covered", bill };
}

async function ownedAssessment(context: { supabase: SupabaseClient<Database> }, id: string) {
  const { data } = await context.supabase.from("assessments").select("id, paper_id, title, papers(title)").eq("id", id).maybeSingle();
  if (!data) throw new Error("Assessment not found");
  return data as unknown as { id: string; paper_id: string | null; title: string | null; papers: { title: string } | null };
}

/** What confirming these papers will cost now. */
export const billingQuote = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: z.input<typeof papersInput>) => papersInput.parse(d))
  .handler(async ({ data, context }): Promise<Quote> => {
    const a = await ownedAssessment(context, data.assessmentId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return quoteFor(supabaseAdmin, context.userId, a, data.papers);
  });

/** Opens Stripe Checkout for what these papers still need paying. Returns the page to send the teacher to. */
export const startCheckout = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: z.input<typeof papersInput>) => papersInput.parse(d))
  .handler(async ({ data, context }) => {
    const a = await ownedAssessment(context, data.assessmentId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const quote = await quoteFor(supabaseAdmin, context.userId, a, data.papers);
    if (quote.mode !== "pay") return { url: null as string | null };
    const { createCheckout } = await import("./billing.server");
    const { data: user } = await supabaseAdmin.auth.admin.getUserById(context.userId);
    const url = await createCheckout(supabaseAdmin, {
      teacherId: context.userId, email: user.user?.email ?? null, assessmentId: a.id, paperId: a.paper_id,
      title: a.title || a.papers?.title || "class set", bill: quote.bill,
    });
    return { url };
  });

/** Called when Stripe sends the teacher back: checks with Stripe, so marking can start even before the webhook lands. */
export const confirmPayment = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { sessionId: string }) => z.object({ sessionId: z.string().min(8).max(255) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: order } = await supabaseAdmin.from("billing_orders").select("id, teacher_id").eq("stripe_session_id", data.sessionId).maybeSingle();
    if (!order || order.teacher_id !== context.userId) throw new Error("Payment not found");
    const { confirmSession } = await import("./billing.server");
    return confirmSession(supabaseAdmin, data.sessionId);
  });

/** The "up to £X" shown when an assessment is set up: every student in the class, every page of the paper. */
export const billingEstimate = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { classId: string; paperId: string }) => z.object({ classId: z.string().uuid(), paperId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { marksFree } = await import("./billing.server");
    if (await marksFree(supabaseAdmin, context.userId)) return { free: true as const };
    const [students, pages, paid] = await Promise.all([
      context.supabase.from("students").select("id", { count: "exact", head: true }).eq("class_id", data.classId),
      context.supabase.from("paper_pages").select("id", { count: "exact", head: true }).eq("paper_id", data.paperId),
      supabaseAdmin.from("billing_orders").select("id", { count: "exact", head: true }).eq("teacher_id", context.userId).eq("paper_id", data.paperId).eq("status", "paid").gt("setup_fee_pence", 0),
    ]);
    const setupDue = (paid.count ?? 0) === 0;
    return { free: false as const, students: students.count ?? 0, pages: pages.count ?? 0, setupDue, upToPence: upToEstimate(students.count ?? 0, pages.count ?? 0, setupDue) };
  });
