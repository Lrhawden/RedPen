import { createHmac, timingSafeEqual } from "node:crypto";
import { billFor, capReached, FREE_REMARKS, onFreeList, pagesBought, PAYMENT_NEEDED, type Account, type Bill, type PaperToMark } from "./billing";

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];

export const CAP_MESSAGE = "This class has used all the AI marking its payment covers, so marking has paused. Contact RedPen support.";

export class PaymentNeededError extends Error {
  constructor(public bill: Bill) { super(PAYMENT_NEEDED); this.name = "PaymentNeededError"; }
}
export class SpendCapError extends Error {
  constructor() { super(CAP_MESSAGE); this.name = "SpendCapError"; }
}

/** Billing is on only once the owner has put a Stripe secret key in Netlify. Until then marking is free, as before. */
export function billingEnabled(): boolean {
  return !!process.env["STRIPE_SECRET_KEY"]?.trim();
}

/** Accounts on BILLING_FREE_EMAILS (the owner's own school, testers) mark without paying. */
export async function isFreeAccount(admin: Admin, teacherId: string): Promise<boolean> {
  const list = process.env["BILLING_FREE_EMAILS"];
  if (!list?.trim()) return false;
  const { data } = await admin.auth.admin.getUserById(teacherId);
  return onFreeList(data.user?.email, list);
}

/** Pays nothing: billing is off, or the account is on the free list. */
export async function marksFree(admin: Admin, teacherId: string): Promise<boolean> {
  return !billingEnabled() || (await isFreeAccount(admin, teacherId));
}

/** What an assessment has paid for and used, and whether its paper's set-up fee is still due. */
export async function loadAccount(admin: Admin, teacherId: string, assessmentId: string, paperId: string | null): Promise<Account> {
  const [orders, usage, paperPaid] = await Promise.all([
    admin.from("billing_orders").select("amount_pence, setup_fee_pence").eq("assessment_id", assessmentId).eq("status", "paid"),
    admin.from("billing_usage").select("kind, pages").eq("assessment_id", assessmentId),
    paperId
      ? admin.from("billing_orders").select("id", { count: "exact", head: true }).eq("teacher_id", teacherId).eq("paper_id", paperId).eq("status", "paid").gt("setup_fee_pence", 0)
      : Promise.resolve({ count: 1, error: null }),
  ]);
  if (orders.error || usage.error || paperPaid.error) throw new Error("Couldn't check what has been paid for this class.");
  const bought = (orders.data ?? []).reduce((n, o) => n + pagesBought(o.amount_pence, o.setup_fee_pence), 0);
  const used = (usage.data ?? []).filter((u) => u.kind !== "remark_free").reduce((n, u) => n + u.pages, 0);
  const freeUsed = (usage.data ?? []).filter((u) => u.kind === "remark_free").length;
  return { balancePages: Math.max(0, bought - used), freeRemarksLeft: Math.max(0, FREE_REMARKS - freeUsed), setupDue: (paperPaid.count ?? 0) === 0 };
}

export interface ScriptPages { scriptId: string; pages: number; remark: boolean }

/**
 * Takes what these scripts' reading costs from what was paid for the assessment, or throws PaymentNeededError.
 * Free accounts and billing switched off pay nothing and record nothing.
 */
export async function chargeScripts(admin: Admin, teacherId: string, assessmentId: string, paperId: string | null, scripts: ScriptPages[]): Promise<void> {
  if (!scripts.length || (await marksFree(admin, teacherId))) return;
  const account = await loadAccount(admin, teacherId, assessmentId, paperId);
  const bill = billFor(scripts, account);
  if (bill.pagesDue > 0) throw new PaymentNeededError(bill);
  let free = account.freeRemarksLeft;
  const rows = scripts.map((s) => {
    const kind = !s.remark ? "mark" : free > 0 ? (free--, "remark_free") : "remark_paid";
    return { teacher_id: teacherId, assessment_id: assessmentId, script_id: s.scriptId, kind, pages: Math.max(0, Math.round(s.pages)) };
  });
  const { error } = await admin.from("billing_usage").insert(rows);
  if (error) throw new Error("Couldn't record the marking against the payment.");
  const now = new Date().toISOString();
  await admin.from("scripts").update({ billed_at: now }).in("id", scripts.filter((s) => !s.remark).map((s) => s.scriptId));
}

/** Pages of each script, counted from its script pages (the pages a teacher confirmed). */
export async function scriptPageCounts(admin: Admin, scriptIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>(scriptIds.map((id) => [id, 0]));
  if (!scriptIds.length) return out;
  const { data, error } = await admin.from("script_pages").select("script_id").in("script_id", scriptIds).limit(20000);
  if (error) throw new Error("Couldn't count the pages.");
  for (const r of data ?? []) out.set(r.script_id, (out.get(r.script_id) ?? 0) + 1);
  return out;
}

/** Checked before every AI request of a job: an assessment never spends on AI more than was paid for it. */
export async function assertWithinPaid(admin: Admin, jobId: string | null | undefined): Promise<void> {
  if (!jobId || !billingEnabled()) return;
  const { data, error } = await admin.rpc("billing_job_spend", { p_job: jobId });
  // Before migration 0030 is run the function does not exist: marking carries on as before.
  if (error) return;
  const row = data?.[0];
  if (row && capReached(Number(row.spent_usd), Number(row.paid_pence))) throw new SpendCapError();
}

// ---- Stripe -------------------------------------------------------------------------------------------------

/** The address Stripe sends a teacher back to. A custom domain only needs APP_ORIGIN (or Netlify's URL) to change. */
export function appOrigin(): string {
  return (process.env["APP_ORIGIN"] ?? process.env["URL"] ?? "http://localhost:3000").trim().replace(/\/+$/, "");
}

async function stripe(path: string, init: { method?: string; form?: Record<string, string> } = {}): Promise<Record<string, unknown>> {
  const key = process.env["STRIPE_SECRET_KEY"]?.trim();
  if (!key) throw new Error("Payments are not set up yet.");
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: init.method ?? (init.form ? "POST" : "GET"),
    headers: { Authorization: `Bearer ${key}`, ...(init.form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    ...(init.form ? { body: new URLSearchParams(init.form).toString() } : {}),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message = (body["error"] as { message?: string } | undefined)?.message;
    console.error("Stripe request failed", res.status, message);
    throw new Error("Couldn't reach the payment service. Try again in a minute.");
  }
  return body;
}

export interface CheckoutInput {
  teacherId: string;
  email: string | null;
  assessmentId: string;
  paperId: string | null;
  title: string;
  bill: Bill;
}

/** Creates a pending order and a Stripe Checkout page for it. Card, Google Pay and Apple Pay are offered by Stripe. */
export async function createCheckout(admin: Admin, input: CheckoutInput): Promise<string> {
  const { bill } = input;
  const pages = pagesBought(bill.amountPence, bill.setupFeePence);
  const { data: order, error } = await admin.from("billing_orders").insert({
    teacher_id: input.teacherId, assessment_id: input.assessmentId, paper_id: input.paperId,
    pages, setup_fee_pence: bill.setupFeePence, amount_pence: bill.amountPence,
  }).select("id").single();
  if (error || !order) throw new Error("Couldn't start the payment.");
  const back = `${appOrigin()}/assessments/${input.assessmentId}`;
  const form: Record<string, string> = {
    mode: "payment",
    client_reference_id: order.id,
    "metadata[order_id]": order.id,
    "payment_intent_data[metadata][order_id]": order.id,
    success_url: `${back}?paid={CHECKOUT_SESSION_ID}`,
    cancel_url: `${back}?paid=cancelled`,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "gbp",
    "line_items[0][price_data][unit_amount]": String(bill.amountPence - bill.setupFeePence),
    "line_items[0][price_data][product_data][name]": `Marking: ${input.title}`.slice(0, 250),
    "line_items[0][price_data][product_data][description]": bill.minimumApplied
      ? `${bill.pagesDue} pages at 2p (minimum £2 a payment; unused pages cover later re-marks of this class)`
      : `${bill.pagesDue} pages at 2p a page`,
  };
  if (bill.setupFeePence > 0) {
    form["line_items[1][quantity]"] = "1";
    form["line_items[1][price_data][currency]"] = "gbp";
    form["line_items[1][price_data][unit_amount]"] = String(bill.setupFeePence);
    form["line_items[1][price_data][product_data][name]"] = "New paper set-up (one-off)";
  }
  if (input.email) form["customer_email"] = input.email;
  const session = await stripe("checkout/sessions", { form });
  await admin.from("billing_orders").update({ stripe_session_id: String(session["id"]) }).eq("id", order.id);
  return String(session["url"]);
}

/** Marks an order paid from a Checkout session Stripe says is paid. Safe to call twice (webhook and the return page). */
export async function recordPaidSession(admin: Admin, session: Record<string, unknown>): Promise<{ paid: boolean; assessmentId: string | null }> {
  const orderId = String((session["metadata"] as Record<string, string> | undefined)?.["order_id"] ?? session["client_reference_id"] ?? "");
  if (!orderId) return { paid: false, assessmentId: null };
  const { data: order } = await admin.from("billing_orders").select("id, status, amount_pence, assessment_id").eq("id", orderId).maybeSingle();
  if (!order) return { paid: false, assessmentId: null };
  if (order.status === "paid") return { paid: true, assessmentId: order.assessment_id };
  if (session["payment_status"] !== "paid") return { paid: false, assessmentId: order.assessment_id };
  if (Number(session["amount_total"]) < order.amount_pence || String(session["currency"]).toLowerCase() !== "gbp") {
    console.error("Stripe session amount does not match its order", order.id);
    return { paid: false, assessmentId: order.assessment_id };
  }
  await admin.from("billing_orders").update({
    status: "paid", paid_at: new Date().toISOString(), stripe_session_id: String(session["id"]),
    stripe_payment_intent: session["payment_intent"] ? String(session["payment_intent"]) : null,
  }).eq("id", order.id).neq("status", "paid");
  return { paid: true, assessmentId: order.assessment_id };
}

/** Asks Stripe about a Checkout session the teacher has come back from, and records it if paid. */
export async function confirmSession(admin: Admin, sessionId: string): Promise<{ paid: boolean; assessmentId: string | null }> {
  const session = await stripe(`checkout/sessions/${encodeURIComponent(sessionId)}`);
  return recordPaidSession(admin, session);
}

/**
 * Checks a Stripe webhook's signature (the Stripe-Signature header: t=timestamp,v1=hmac). Pure apart from the clock,
 * which tests pass in. Rejects anything older than five minutes so a captured request cannot be replayed.
 */
export function verifyStripeSignature(payload: string, header: string | null, secret: string, nowSeconds = Math.floor(Date.now() / 1000), toleranceSeconds = 300): boolean {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
  if (!Number.isFinite(t) || !signatures.length || Math.abs(nowSeconds - t) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${payload}`, "utf8").digest("hex");
  return signatures.some((s) => s.length === expected.length && timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

export type { PaperToMark };
