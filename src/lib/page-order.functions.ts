import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAppAdmin } from "./admin-access";
import { MAX_PAGES_TO_ORDER } from "./page-order";

/**
 * Suggest the question order for one student's uploaded pages.
 * Returns the same page ids rearranged, or null when no trustworthy order was found.
 */
export const sortPagesByQuestion = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { assessmentId: string; pageIds: string[] }) =>
    z.object({ assessmentId: z.string().uuid(), pageIds: z.array(z.string().uuid()).min(2).max(MAX_PAGES_TO_ORDER) }).parse(d))
  .handler(async ({ data, context }) => {
    // Read through the caller's own session, so row-level security decides what they may touch.
    const { data: assessment } = await context.supabase.from("assessments").select("id, paper_id").eq("id", data.assessmentId).maybeSingle();
    if (!assessment) throw new Error("Assessment not found");
    const { data: rows } = await context.supabase.from("batch_pages").select("id, image_path").in("id", data.pageIds);
    const paths = data.pageIds.map((id) => rows?.find((r) => r.id === id)?.image_path);
    if (paths.some((p) => !p)) throw new Error("Page not found");
    const { data: questions } = await context.supabase.from("questions").select("number").eq("paper_id", assessment.paper_id).order("order_index");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { suggestPageOrder } = await import("./page-order.server");
    const order = await suggestPageOrder(supabaseAdmin, { teacherId: context.userId, paths: paths as string[], questionNumbers: (questions ?? []).map((q) => q.number) });
    return { pageIds: order ? order.map((i) => data.pageIds[i]!) : null };
  });
