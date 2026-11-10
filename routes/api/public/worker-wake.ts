import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/** The short managed callback only enqueues; pg_net holds the processing request open. */
export const Route = createFileRoute("/api/public/worker-wake")({
  server: { handlers: { POST: async ({ request }) => {
    const denied = await authenticateCronRequest(request);
    if (denied) return denied;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // The minute backup is a no-op when nothing can run; crucially, it creates no worker_runs row.
    const { data: ready, error: countError } = await supabaseAdmin.rpc("count_ready_jobs");
    if (countError) return new Response("Couldn't check the queue", { status: 500 });
    if (!ready) return Response.json({ queued: false });
    const { chainWorker } = await import("@/lib/jobs/worker-config.server");
    try {
      await chainWorker(supabaseAdmin, 0);
      return Response.json({ queued: true });
    } catch {
      return new Response("Couldn't start worker", { status: 500 });
    }
  } } },
});