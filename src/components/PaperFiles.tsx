import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { PaperUpload } from "@/components/PaperUpload";
import { supabase } from "@/integrations/supabase/client";
import type { Paper } from "@/lib/data";
import { deleteBlocked, replaceBlocked, type PaperUse } from "@/lib/paper-use";
import { deletePaper } from "@/lib/papers.functions";

/** How many assessments use a paper, and how many students' scans have been uploaded for them. */
function usePaperUse(paperId: string) {
  return useQuery({
    queryKey: ["paper-use", paperId],
    queryFn: async (): Promise<PaperUse & { names: { id: string; title: string }[] }> => {
      const { data, error } = await supabase.from("assessments").select("id, title, scripts(count)").eq("paper_id", paperId);
      if (error) throw error;
      return { assessments: data.length, names: data.map((a) => ({ id: a.id, title: a.title ?? "Untitled assessment" })), scripts: data.reduce((n, a) => n + ((a.scripts as unknown as { count: number }[])?.[0]?.count ?? 0), 0) };
    },
  });
}

/** Deletes the paper after a confirm, then goes back to the papers list. */
function useDeletePaper(paper: Paper) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const remove = useServerFn(deletePaper);
  return async function del() {
    try {
      await remove({ data: { paperId: paper.id } });
      qc.invalidateQueries({ queryKey: ["papers"] });
      toast.success(`Deleted ${paper.title}.`);
      navigate({ to: "/papers" });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't delete the paper."); }
  };
}

const DELETE_BODY = "The paper, its questions, mark scheme, answer spaces and uploaded files are removed for good.";

/**
 * The Delete button in the paper's page header, beside the title as on a class or an assessment.
 * While assessments use the paper it still opens, and says which assessments to delete first.
 */
export function DeletePaperButton({ paper }: { paper: Paper }) {
  const { data: use } = usePaperUse(paper.id);
  const del = useDeletePaper(paper);
  const note = use ? deleteBlocked(use) : null;
  const trigger = <Button variant="outline" size="sm" disabled={!use}><Trash2 className="h-4 w-4" />Delete</Button>;
  if (!note) return <ConfirmDelete trigger={trigger} title={`Delete ${paper.title}?`} body={DELETE_BODY} onConfirm={del} />;
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="font-display font-medium">{`${paper.title} can't be deleted yet`}</AlertDialogTitle>
          <AlertDialogDescription>{note} Deleting an assessment removes its scans and marks, so it isn't done for you.</AlertDialogDescription>
        </AlertDialogHeader>
        {use && use.names.length > 0 && (
          <ul className="grid gap-1 text-sm">
            {use.names.map((a) => <li key={a.id}><Link to="/assessments/$assessmentId" params={{ assessmentId: a.id }} className="underline underline-offset-2 hover:text-foreground">{a.title}</Link></li>)}
          </ul>
        )}
        <AlertDialogFooter><AlertDialogCancel>Close</AlertDialogCancel></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The paper's Files tab: replace the mark scheme or question paper while no scans use it, and delete it while no assessment does. */
export function PaperFiles({ paper, showReplace }: { paper: Paper; showReplace: boolean }) {
  const qc = useQueryClient();
  const del = useDeletePaper(paper);
  const { data: use } = usePaperUse(paper.id);
  const replaceNote = use ? replaceBlocked(use) : null;
  const deleteNote = use ? deleteBlocked(use) : null;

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
          body={DELETE_BODY}
          onConfirm={del}
        />
      </section>
    </div>
  );
}
