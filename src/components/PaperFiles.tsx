import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import { PaperUpload } from "@/components/PaperUpload";
import { supabase } from "@/integrations/supabase/client";
import type { Paper } from "@/lib/data";
import { deleteBlocked, replaceBlocked, type PaperUse } from "@/lib/paper-use";
import { deletePaper } from "@/lib/papers.functions";

/** How many assessments use a paper, and how many students' scans have been uploaded for them. */
function usePaperUse(paperId: string) {
  return useQuery({
    queryKey: ["paper-use", paperId],
    queryFn: async (): Promise<PaperUse> => {
      const { data, error } = await supabase.from("assessments").select("id, scripts(count)").eq("paper_id", paperId);
      if (error) throw error;
      return { assessments: data.length, scripts: data.reduce((n, a) => n + ((a.scripts as unknown as { count: number }[])?.[0]?.count ?? 0), 0) };
    },
  });
}

/** The paper's Files tab: replace the mark scheme or question paper while no scans use it, and delete it while no assessment does. */
export function PaperFiles({ paper, showReplace }: { paper: Paper; showReplace: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const remove = useServerFn(deletePaper);
  const { data: use } = usePaperUse(paper.id);
  const replaceNote = use ? replaceBlocked(use) : null;
  const deleteNote = use ? deleteBlocked(use) : null;

  async function del() {
    try {
      await remove({ data: { paperId: paper.id } });
      qc.invalidateQueries({ queryKey: ["papers"] });
      toast.success(`Deleted ${paper.title}.`);
      navigate({ to: "/papers" });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't delete the paper."); }
  }

  return (
    <div className="grid gap-4">
      {showReplace && (replaceNote
        ? <section className="paper p-6 text-sm"><h2 className="mb-1 text-xl font-medium">Replace the files</h2><p className="text-muted-foreground">{replaceNote}</p></section>
        : use && <PaperUpload paper={paper} replacing onDone={() => qc.invalidateQueries({ queryKey: ["paper-use", paper.id] })} />)}
      <section className="paper flex flex-wrap items-center justify-between gap-3 p-6">
        <div>
          <h2 className="text-xl font-medium">Delete this paper</h2>
          <p className="text-sm text-muted-foreground">{deleteNote ?? "Removes the paper, its questions, mark scheme and files. This cannot be undone."}</p>
        </div>
        <ConfirmDelete
          trigger={<Button variant="outline" disabled={!use || !!deleteNote}><Trash2 className="h-4 w-4" />Delete paper</Button>}
          title={`Delete ${paper.title}?`}
          body="The paper, its questions, mark scheme, answer spaces and uploaded files are removed for good."
          onConfirm={del}
        />
      </section>
    </div>
  );
}
