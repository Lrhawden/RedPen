import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAppAdmin } from "./admin-access";
import { deleteBlocked } from "./paper-use";

/**
 * Deletes a paper no assessment uses, with its questions, pages, regions and guidance, and every file
 * stored for it. Ownership is checked through the teacher's own RLS session before the service client
 * removes the files.
 */
export const deletePaper = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { paperId: string }) => z.object({ paperId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: paper } = await context.supabase.from("papers").select("id, teacher_id").eq("id", data.paperId).maybeSingle();
    if (!paper) throw new Error("Paper not found");
    const { count } = await context.supabase.from("assessments").select("id", { count: "exact", head: true }).eq("paper_id", paper.id);
    const blocked = deleteBlocked({ assessments: count ?? 0, scripts: 0 });
    if (blocked) throw new Error(blocked);
    const { error } = await context.supabase.from("papers").delete().eq("id", paper.id);
    if (error) throw new Error("Couldn't delete the paper.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // The rows' own files are queued by triggers; the rendered mark scheme pages and copied text are not, so the paper's folder is emptied here.
    const folder = `${paper.teacher_id}/${paper.id}`;
    const paths: string[] = [];
    for (const dir of [folder, `${folder}/ms-pages`, `${folder}/pages`]) {
      const { data: files } = await supabaseAdmin.storage.from("papers").list(dir, { limit: 1000 });
      for (const f of files ?? []) if (f.id) paths.push(`${dir}/${f.name}`);
    }
    if (paths.length) await supabaseAdmin.storage.from("papers").remove(paths);
    const { drainPurge } = await import("./retention.server");
    await drainPurge(supabaseAdmin).catch(() => 0);
    return { ok: true };
  });
