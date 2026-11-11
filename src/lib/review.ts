import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { scriptTotals } from "./resolveMarks";

async function sign(bucket: string, paths: (string | null)[]) {
  const ps = [...new Set(paths.filter((p): p is string => !!p))];
  if (!ps.length) return new Map<string, string>();
  const { data } = await supabase.storage.from(bucket).createSignedUrls(ps, 3600);
  return new Map((data ?? []).map((s) => [s.path ?? "", s.signedUrl]));
}

export const scriptReviewQuery = (scriptId: string) =>
  queryOptions({
    queryKey: ["script_review", scriptId],
    queryFn: async () => {
      const [{ data: script, error }, { data: answers }, { data: crops }, { data: pages }, { data: fb }] = await Promise.all([
        supabase.from("scripts").select("*").eq("id", scriptId).maybeSingle(),
        supabase.from("answers").select("*, passes(*)").eq("script_id", scriptId),
        supabase.from("answer_crops").select("*").eq("script_id", scriptId).order("region_index"),
        supabase.from("script_pages").select("*").eq("script_id", scriptId),
        supabase.from("script_feedback").select("*").eq("script_id", scriptId).maybeSingle(),
      ]);
      if (error) throw error;
      const [cropUrls, pageUrls] = await Promise.all([sign("crops", (crops ?? []).map((c) => c.image_path)), sign("scans", (pages ?? []).map((p) => p.image_path))]);
      return {
        script,
        answers: answers ?? [],
        crops: (crops ?? []).map((c) => ({ ...c, url: c.image_path ? cropUrls.get(c.image_path) ?? null : null })),
        pages: (pages ?? []).map((p) => ({ ...p, url: p.image_path ? pageUrls.get(p.image_path) ?? null : null })),
        feedback: fb,
      };
    },
  });
export type ScriptReview = Awaited<ReturnType<NonNullable<ReturnType<typeof scriptReviewQuery>["queryFn"]>>>;
export type ReviewAnswer = ScriptReview["answers"][number];

/** Shared recalculation: run whenever marks change. */
export async function recalcScript(scriptId: string, rigour: string) {
  const { data } = await supabase.from("answers").select("marks, exam_marks, teacher_marks, teacher_marks_status, needs_review").eq("script_id", scriptId);
  const t = scriptTotals(data ?? [], rigour);
  await supabase.from("scripts").update(t).eq("id", scriptId);
  return t;
}

export { estimateRequests } from "./resolveMarks";
