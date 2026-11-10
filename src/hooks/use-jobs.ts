import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";

export type Job = Tables<"ai_jobs">;

/** Live list of AI jobs for a paper or script, kept fresh through Realtime. */
export function useJobs({ paperId, scriptId }: { paperId?: string; scriptId?: string }) {
  const qc = useQueryClient();
  const key = ["jobs", paperId ?? null, scriptId ?? null];
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      let q = supabase.from("ai_jobs").select("*").order("created_at", { ascending: false }).limit(20);
      if (paperId) q = q.eq("paper_id", paperId);
      if (scriptId) q = q.eq("script_id", scriptId);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    const filter = paperId ? `paper_id=eq.${paperId}` : scriptId ? `script_id=eq.${scriptId}` : undefined;
    const channel = supabase
      .channel(`jobs-${paperId ?? scriptId ?? "all"}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "ai_jobs", ...(filter ? { filter } : {}) }, (payload) => {
        qc.invalidateQueries({ queryKey: key });
        const row = payload.new as Partial<Job> | undefined;
        if (row?.status === "done" && row.paper_id) {
          qc.invalidateQueries({ queryKey: ["paper", row.paper_id] });
          qc.invalidateQueries({ queryKey: ["questions", row.paper_id] });
          qc.invalidateQueries({ queryKey: ["guidance", row.paper_id] });
          qc.invalidateQueries({ queryKey: ["papers"] });
        }
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperId, scriptId]);

  return query;
}
