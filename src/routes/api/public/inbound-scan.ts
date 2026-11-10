import { createFileRoute } from "@tanstack/react-router";
import { safeEqual, type PostmarkInbound } from "@/lib/inbound";

// Postmark inbound webhook: https://<app>/api/public/inbound-scan?token=<POSTMARK_INBOUND_TOKEN>
export const Route = createFileRoute("/api/public/inbound-scan")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const expected = process.env["POSTMARK_INBOUND_TOKEN"];
        const domain = process.env["INBOUND_DOMAIN"];
        const token = new URL(request.url).searchParams.get("token") ?? "";
        if (!expected || !domain || !safeEqual(token, expected)) return new Response("Unauthorised", { status: 401 });
        let body: PostmarkInbound;
        try { body = (await request.json()) as PostmarkInbound; } catch { return Response.json({ ok: false, outcome: "bad-json" }); }
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { handleInbound } = await import("@/lib/inbound.server");
          return Response.json({ ok: true, outcome: await handleInbound(supabaseAdmin, body, domain) });
        } catch {
          console.error("[inbound-scan] failed");
          return Response.json({ ok: false, outcome: "error" }); // always 200 so Postmark doesn't retry forever
        }
      },
    },
  },
});
