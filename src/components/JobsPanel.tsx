import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, RotateCcw, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useJobs, type Job } from "@/hooks/use-jobs";
import { kickWorker, retryJob, stopSchemeExpansion } from "@/lib/jobs.functions";

const LABEL: Record<string, string> = {
  extract_paper: "Reading the mark scheme",
  expand_scheme: "Expanding the mark scheme",
  propose_regions: "Finding answer spaces",
  write_breakdown: "Writing question breakdowns",
};

/** Shows active and failed jobs; hides finished ones. */
export function JobsPanel({ paperId }: { paperId: string }) {
  const { data: jobs = [] } = useJobs({ paperId });
  const retry = useServerFn(retryJob);
  const kick = useServerFn(kickWorker);
  const stop = useServerFn(stopSchemeExpansion);
  const qc = useQueryClient();
  const [stopping, setStopping] = useState(false);
  // Only the latest job of each kind matters
  const latest = new Map<string, Job>();
  for (const j of jobs) if (!latest.has(j.kind)) latest.set(j.kind, j);
  const visible = [...latest.values()].filter((j) => j.status !== "done" && j.status !== "cancelled");
  if (!visible.length) return null;

  return (
    <div className="mb-6 grid gap-2">
      {visible.map((j) => (
        <div key={j.id} className={`paper flex items-center gap-3 p-4 ${j.status === "failed" ? "border-mark bg-mark-soft" : ""}`}>
          {j.status === "failed" ? null : <Loader2 className="h-4 w-4 animate-spin text-primary" />}
          <div className="flex-1 text-sm">
            <p className="font-medium">{LABEL[j.kind] ?? j.kind}{j.status === "failed" ? " — failed" : j.status === "queued" && j.attempts > 0 ? " — will retry shortly" : "…"}</p>
            {j.status === "running" && <p className="text-muted-foreground">This usually takes a minute or two.</p>}
            {j.error && <p className="text-muted-foreground">{j.error}</p>}
          </div>
          {j.kind === "expand_scheme" && ["queued", "running"].includes(j.status) && (
            <Button size="sm" variant="outline" disabled={stopping} onClick={async () => {
              setStopping(true);
              try {
                await stop({ data: { paperId } });
                await qc.invalidateQueries({ queryKey: ["jobs", paperId, null] });
                await qc.invalidateQueries({ queryKey: ["guidance", paperId] });
                toast.success("Mark-scheme expansion stopped");
              } catch { toast.error("Couldn't stop expansion. Try again."); }
              finally { setStopping(false); }
            }}><Square className="h-4 w-4" />{stopping ? "Stopping…" : "Stop expanding mark scheme"}</Button>
          )}
          {j.status === "failed" && (
            <Button size="sm" variant="outline" onClick={async () => {
              try { await retry({ data: { jobId: j.id } }); void kick().catch(() => console.warn("Worker will start on the next scheduled check")); } catch { toast.error("Couldn't retry."); }
            }}><RotateCcw className="h-4 w-4" />Retry</Button>
          )}
        </div>
      ))}
    </div>
  );
}
