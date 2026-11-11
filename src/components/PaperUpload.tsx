import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { enqueuePaperJob, kickWorker } from "@/lib/jobs.functions";
import { processPaperUpload } from "@/lib/paper-upload";
import type { Paper } from "@/lib/data";

function FilePick({ label, hint, file, onFile, required }: { label: string; hint: string; file: File | null; onFile: (f: File | null) => void; required?: boolean }) {
  return (
    <label className="flex cursor-pointer flex-col gap-1 rounded-lg border border-dashed p-4 transition-colors hover:border-ring">
      <span className="flex items-center gap-2 font-medium"><FileUp className="h-4 w-4" />{label}{required ? "" : <span className="font-normal text-muted-foreground"> (recommended)</span>}</span>
      <span className="text-sm text-muted-foreground">{file ? file.name : hint}</span>
      <input type="file" accept="application/pdf" className="sr-only" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
    </label>
  );
}

export function PaperUpload({ paper }: { paper: Paper }) {
  const qc = useQueryClient();
  const enqueue = useServerFn(enqueuePaperJob);
  const kick = useServerFn(kickWorker);
  const [qp, setQp] = useState<File | null>(null);
  const [ms, setMs] = useState<File | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  async function start() {
    if (!ms) return;
    try {
      const payload = await processPaperUpload(paper, qp, ms, setProgress);
      setProgress("Queuing…");
      await enqueue({ data: { kind: "extract_paper", paperId: paper.id, payload } });
      void kick().catch(() => console.warn("Worker will start on the next scheduled check"));
      qc.invalidateQueries({ queryKey: ["paper", paper.id] });
      qc.invalidateQueries({ queryKey: ["jobs", paper.id, null] });
      toast.success("Uploaded. Reading the mark scheme now.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setProgress(null);
    }
  }

  return (
    <section className="paper grid gap-4 p-6">
      <div>
        <h2 className="text-xl font-medium">Upload the paper</h2>
        <p className="text-sm text-muted-foreground">The mark scheme is required. Adding the question paper lets Test-Marking find where each answer is written.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FilePick label="Mark scheme PDF" hint="Required" file={ms} onFile={setMs} required />
        <FilePick label="Question paper PDF" hint="Blank paper, as printed" file={qp} onFile={setQp} />
      </div>
      <div>
        <Button disabled={!ms || !!progress} onClick={start}>
          {progress ? <><Loader2 className="h-4 w-4 animate-spin" />{progress}</> : "Upload and read questions"}
        </Button>
      </div>
    </section>
  );
}
