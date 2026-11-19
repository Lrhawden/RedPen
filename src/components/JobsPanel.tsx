import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Clock, Loader2, RotateCcw, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useJobs, type Job } from "@/hooks/use-jobs";
import { kickWorker, retryJob, stopSchemeExpansion } from "@/lib/jobs.functions";
import { agoText, STALL_MS } from "@/lib/marking-progress";

/** The jobs that set a paper up. A paper's reading and marking jobs carry its id too, and are shown on the assessment, not here. */
const LABEL: Record<string, string> = {
  extract_paper: "Reading the mark scheme",
  expand_scheme: "Expanding the mark scheme",
  propose_regions: "Finding answer spaces",
  write_breakdown: "Writing question breakdowns",
};
/** Longer than this for one of these jobs is unusual. */
const SLOW_MS = 5 * 60_000;
const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/**
 * What one job is doing, in a sentence, and whether it looks stuck. A job waits to be picked up, runs,
 * and if it fails is tried again a little later before it is given up on.
 */
function describe(j: Job, now: number): { line: string; stuck: boolean } {
  const since = (iso: string | null) => (iso ? Math.max(0, now - Date.parse(iso)) : 0);
  if (j.status === "running") {
    const running = since(j.locked_at ?? j.updated_at);
    return running >= SLOW_MS
      ? { line: `Started ${agoText(running)}, which is longer than usual.`, stuck: true }
      : { line: `Started ${agoText(running)}. This usually takes a minute or two.`, stuck: false };
  }
  if (j.attempts > 0) {
    const at = Date.parse(j.run_after);
    return { line: at - now > 45_000 ? `It did not go through and will be tried again at ${clock(at)}.` : "It did not go through and will be tried again in a moment.", stuck: false };
  }
  const waiting = since(j.updated_at);
  return waiting >= STALL_MS
    ? { line: `Waiting to start for ${Math.floor(waiting / 60_000)} minutes. The service should have picked it up by now.`, stuck: true }
    : { line: "Waiting to start. It should begin within a minute.", stuck: false };
}

/** Shows a paper's set-up jobs that are running, waiting or failed; hides finished ones. */
export function JobsPanel({ paperId }: { paperId: string }) {
  const { data: jobs = [] } = useJobs({ paperId });
  const retry = useServerFn(retryJob);
  const kick = useServerFn(kickWorker);
  const stop = useServerFn(stopSchemeExpansion);
  const qc = useQueryClient();
  const [stopping, setStopping] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [nudged, setNudged] = useState<number | null>(null);
  // Only the latest job of each kind matters
  const latest = new Map<string, Job>();
  for (const j of jobs) if (LABEL[j.kind] && !latest.has(j.kind)) latest.set(j.kind, j);
  const visible = [...latest.values()].filter((j) => j.status !== "done" && j.status !== "cancelled");
  const active = visible.some((j) => j.status !== "failed");
  // A clock that ticks while something is running, so "started 40 seconds ago" is seen to move.
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  if (!visible.length) return null;

  const nudge = async () => {
    try { await kick(); setNudged(Date.now()); await qc.invalidateQueries({ queryKey: ["jobs", paperId, null] }); }
    catch { toast.error("Couldn't reach the service. Check your connection and try again."); }
  };

  return (
    <div className="mb-6 grid gap-2">
      {visible.map((j) => {
        const failed = j.status === "failed";
        const state = failed ? null : describe(j, now);
        return (
          <div key={j.id} role="status" className={`paper flex flex-wrap items-center gap-3 p-4 ${failed || state?.stuck ? "border-mark bg-mark-soft" : ""}`}>
            {failed || state?.stuck ? <AlertTriangle className="h-4 w-4 shrink-0 text-mark" aria-hidden /> : j.status === "running" ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden /> : <Clock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">{LABEL[j.kind]}{failed ? ": failed" : ""}</p>
              {state && <p className="text-muted-foreground">{state.line}</p>}
              {j.error && <p className="text-muted-foreground">{j.error}</p>}
              {state?.stuck && nudged != null && <p className="text-muted-foreground">Nudge sent {agoText(now - nudged)}. If nothing changes within a minute, press it again.</p>}
            </div>
            {state?.stuck && <Button size="sm" onClick={nudge}>Nudge the service</Button>}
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
            {failed && (
              <Button size="sm" variant="outline" onClick={async () => {
                try { await retry({ data: { jobId: j.id } }); void kick().catch(() => console.warn("Worker will start on the next scheduled check")); toast.success("Trying again."); } catch { toast.error("Couldn't retry."); }
              }}><RotateCcw className="h-4 w-4" />Retry</Button>
            )}
          </div>
        );
      })}
      {active && <p className="text-xs text-muted-foreground">This runs on Test-Marking's servers, not in your browser: you can leave this page and it carries on. The page updates by itself when each step finishes.</p>}
    </div>
  );
}
