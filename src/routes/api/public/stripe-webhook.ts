import { createFileRoute } from "@tanstack/react-router";

/**
 * Stripe tells RedPen here when a Checkout payment has gone through (pay per batch, billing.ts). The request is
 * trusted only if its Stripe-Signature matches STRIPE_WEBHOOK_SECRET. The order is then marked paid; the teacher's
 * page, waiting on it, starts the marking. Moving to another domain only means changing this address in Stripe.
 */
export const Route = createFileRoute("/api/public/stripe-webhook")({
  server: { handlers: { POST: async ({ request }) => {
    const secret = process.env["STRIPE_WEBHOOK_SECRET"]?.trim();
    if (!secret) return new Response("Webhook not configured", { status: 503 });
    const payload = await request.text();
    const { verifyStripeSignature, recordPaidSession } = await import("@/lib/billing.server");
    if (!verifyStripeSignature(payload, request.headers.get("stripe-signature"), secret)) return new Response("Bad signature", { status: 400 });
    let event: { type?: string; data?: { object?: Record<string, unknown> }; related_object?: { id?: string } };
    try { event = JSON.parse(payload); } catch { return new Response("Bad payload", { status: 400 }); }
    // A "thin" event (Stripe's newer default) names the session without its details: ask Stripe for them.
    const thinId = !event.data?.object && event.related_object?.id?.startsWith("cs_") ? event.related_object.id : null;
    if (thinId && event.type?.startsWith("checkout.session.")) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { confirmSession } = await import("@/lib/billing.server");
      try { await confirmSession(supabaseAdmin, thinId); } catch { return new Response("Couldn't check the payment", { status: 500 }); }
      return Response.json({ received: true });
    }
    const session = event.data?.object;
    if (session && (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded")) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      try {
        await recordPaidSession(supabaseAdmin, session);
      } catch (e) {
        console.error("Couldn't record a Stripe payment", e instanceof Error ? e.message : e);
        return new Response("Couldn't record the payment", { status: 500 }); // Stripe tries again
      }
    }
    if (session && event.type === "checkout.session.expired") {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const orderId = (session["metadata"] as Record<string, string> | undefined)?.["order_id"];
      if (orderId) await supabaseAdmin.from("billing_orders").update({ status: "expired" }).eq("id", orderId).eq("status", "pending");
    }
    return Response.json({ received: true });
  } } },
});
