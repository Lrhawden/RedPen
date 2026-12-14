import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { enqueuePaperJob, kickWorker } from "@/lib/jobs.functions";
import { processPaperUpload } from "@/lib/paper-upload";
import { useTabTask } from "@/hooks/use-tab-work";
import { startTabWork } from "@/lib/tab-work";
import type { Paper } from "@/lib/data";
import { isOldWordFile, isWordFile } from "@/lib/word-pages";

/** PDF, or a Word document, which is turned into a PDF in this tab first (word-to-pdf.browser.ts). */
const ACCEPT = "application/pdf,.pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function FilePick({ label, hint, file, onFile, note, glow }: { label: string; hint: string; file: File | null; onFile: (f: File | null) => void; note?: string | undefined; glow?: boolean }) {
  return (
    <label className={`${glow ? "glow " : ""}flex cursor-pointer flex-col gap-1 rounded-lg border border-dashed p-4 transition-colors hover:border-ring`}>
      <span className="flex items-center gap-2 font-medium"><FileUp className="h-4 w-4" />{label}{note && <span className="font-normal text-muted-foreground"> ({note})</span>}</span>
      <span className="text-sm text-muted-foreground">{file ? file.name : hint}</span>
      <input type="file" accept={ACCEPT} className="sr-only" onChange={(e) => {
        const f = e.target.files?.[0] ?? null;
        e.target.value = "";
        if (f && isOldWordFile(f)) { toast.error(`${f.name} is an old Word file. In Word, save it as .docx or PDF, then upload that.`); return; }
        onFile(f);
      }} />
    </label>
  );
}

/**
 * Uploads a paper's mark scheme and question paper. With `replacing`, either file can be replaced on
 * its own: a new mark scheme sets the paper up again (new questions), a new question paper alone keeps
 * the questions and finds the answer spaces again.
 */
export function PaperUpload({ paper, replacing = false, onDone }: { paper: Paper; replacing?: boolean; onDone?: () => void }) {
  const qc = useQueryClient();
  const enqueue = useServerFn(enqueuePaperJob);
  const kick = useServerFn(kickWorker);
  const [qp, setQp] = useState<File | null>(null);
  const [ms, setMs] = useState<File | null>(null);
  // Reading the PDFs and uploading their pages runs in this tab; its state is kept outside this component (tab-work.ts).
  const taskId = `paper:${paper.id}`;
  const progress = useTabTask(taskId)?.detail ?? null;
  // A first upload glows one step at a time: the mark scheme, then the question paper, then the button.
  const [skipQp, setSkipQp] = useState(false);
  const next = replacing || progress ? null : !ms ? "ms" : !qp && !skipQp ? "qp" : "go";

  async function start() {
    if ((!ms && !(replacing && qp)) || progress) return;
    const task = startTabWork(taskId, "Uploading the paper", "Starting…");
    const setProgress = (message: string | null) => { if (message) task.report(message); };
    try {
      const wordText: { ms?: string; qp?: string } = {};
      const { wordToPdf } = ms && isWordFile(ms) || qp && isWordFile(qp) ? await import("@/lib/word-to-pdf.browser") : { wordToPdf: null };
      let msFile = ms, qpFile = qp;
      if (wordToPdf && ms && isWordFile(ms)) { const w = await wordToPdf(ms, setProgress); msFile = w.pdf; wordText.ms = w.text; }
      if (wordToPdf && qp && isWordFile(qp)) { const w = await wordToPdf(qp, setProgress); qpFile = w.pdf; wordText.qp = w.text; }
      const payload = await processPaperUpload(paper, qpFile, msFile, setProgress, wordText);
      setProgress("Queuing…");
      if (payload) {
        await enqueue({ data: { kind: "extract_paper", paperId: paper.id, payload } });
      } else {
        // Only the question paper changed: its old answer spaces belong to the old pages, so they are found again.
        const { data: qs } = await supabase.from("questions").select("id").eq("paper_id", paper.id);
        if (qs?.length) await supabase.from("question_regions").delete().in("question_id", qs.map((q) => q.id));
        await enqueue({ data: { kind: "propose_regions", paperId: paper.id } });
      }
      if (paper.status === "ready") await supabase.from("papers").update({ status: "draft" }).eq("id", paper.id);
      void kick().catch(() => console.warn("Worker will start on the next scheduled check"));
      for (const key of [["paper", paper.id], ["papers"], ["jobs", paper.id, null], ["pages", paper.id], ["regions", paper.id]]) qc.invalidateQueries({ queryKey: key });
      toast.success(payload ? "Uploaded. Reading the mark scheme now." : "Uploaded. Finding the answer spaces on the new pages now.");
      setQp(null); setMs(null);
      onDone?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      task.end();
    }
  }

  return (
    <section className="paper grid gap-4 p-6">
      <div>
        <h2 className="text-xl font-medium">{replacing ? "Replace the files" : "Upload the paper"}</h2>
        {replacing ? (
          <div className="grid gap-1 text-sm text-muted-foreground">
            <p>Choose either file, or both. Papers you have already printed are not affected.</p>
            <p><strong className="font-medium text-foreground">A new mark scheme</strong> sets the paper up again: the questions are read afresh and replace the ones here, including any changes you made to marks or mark scheme lines. Wordings you added under Also accept and Do not accept are kept.</p>
            <p><strong className="font-medium text-foreground">A new question paper on its own</strong> keeps the questions and finds the answer spaces again on the new pages. Answer spaces you drew are removed.</p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">The mark scheme is required. Adding the question paper lets RedPen find where each answer is written. PDF or Word (.docx). A Word file is turned into a PDF first, and its layout may differ a little from Word's.</p>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FilePick label="Mark scheme" hint={replacing ? "Leave empty to keep the current one" : "Required"} file={ms} onFile={setMs} glow={next === "ms"} />
        <FilePick label="Question paper" hint={replacing ? (paper.question_pdf_path ? "Leave empty to keep the current one" : "None yet") : "Blank paper, as printed"} file={qp} onFile={setQp} note={replacing ? undefined : "recommended"} glow={next === "qp"} />
      </div>
      {next === "qp" && <p className="-mt-1 text-sm text-muted-foreground">Next, add the blank question paper so RedPen can find each answer. No question paper? <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => setSkipQp(true)}>Carry on without it</button>.</p>}
      <div>
        <Button className={next === "go" ? "glow" : ""} disabled={(!ms && !(replacing && qp)) || !!progress} onClick={start}>
          {progress ? <><Loader2 className="h-4 w-4 animate-spin" />{progress} Keep this tab open.</> : replacing ? (ms ? "Upload and set the paper up again" : "Upload the new question paper") : "Upload and read questions"}
        </Button>
      </div>
    </section>
  );
}
