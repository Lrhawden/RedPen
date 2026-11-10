import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { z } from "zod";
import { MAX_CHAIN_DEPTH } from "@/lib/worker-chain";

export const Route = createFileRoute("/api/public/worker")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { runWorker } = await import("@/lib/jobs/worker.server");
        const body = z.object({ depth: z.number().int().min(0).max(MAX_CHAIN_DEPTH).default(0) }).safeParse(await request.json().catch(() => ({})));
        if (!body.success) return new Response("Invalid worker request", { status: 400 });
        const depth = body.data.depth;
        const res = await runWorker(45_000, { depth });
        return Response.json(res);
      },
    },
  },
});
