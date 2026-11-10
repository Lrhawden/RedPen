import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronRight, MoreHorizontal, Play, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { readingJobsQuery, RIGOUR_OPTIONS, scriptsQuery, type Student } from "@/lib/data";
import { readingProgress } from "@/lib/reading-progress";
import { kickWorker, remarkScript, retryScript } from "@/lib/jobs.functions";
import { estimateRequests } from "@/lib/resolveMarks";

export const SCRIPT_LABEL: Record<string, string> = { pending: "Waiting", reading: "Reading handwriting", marking: "Marking", refereeing: "Settling disagreements", feedback: "Writing feedback", marked: "Marked", reviewed: "Reviewed", error: "Problem", stuck: "Stuck — contact admin" };
const BUSY = ["pending", "reading", "marking", "refereeing", "feedback"];

interface Props { assessmentId: string; classId: string; students: Student[]; rigour: string; board: string; passes: string | null; modelProfile: string; maxMarks: number; pagesPerScript: number }

export function ScriptList({ assessmentId, classId, students, rigour, board, passes, modelProfile, maxMarks, pagesPerScript }: Props) {
  const qc = useQueryClient();
  const retry = useServerFn(retryScript);
  const kick = useServerFn(kickWorker);
  const remark = useServerFn(remarkScript);
  const { data: scripts = [] } = useQuery(scriptsQuery(assessmentId));
  const { data: readingJobs = [] } = useQuery(readingJobsQuery(assessmentId));
  const [shown, setShown] = useState(50);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const ch = supabase.channel(`scripts-${assessmentId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "scripts", filter: `assessment_id=eq.${assessmentId}` }, () => qc.invalidateQueries({ queryKey: ["scripts", assessmentId] }))
      .subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [assessmentId, qc]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["scripts", assessmentId] });
  const doRemark = async (scriptId: string, mode: "keep_transcriptions" | "full", profile?: "economy" | "premium", markingMode?: "standard" | "thorough" | "quick") => {
    try { await remark({ data: { scriptId, mode, ...(profile ? { profile } : {}), ...(markingMode ? { markingMode } : {}) } }); void kick().catch(() => {}); refresh(); toast.success("Re-marking started."); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't re-mark."); }
  };
  const resume = async () => {
    try {
      await Promise.all(scripts.filter((s) => s.status === "error").map((s) => retry({ data: { scriptId: s.id } })));
      void kick().catch(() => {}); refresh(); toast.success("Marking resumed.");
    } catch { toast.error("Couldn't resume marking."); }
  };

  if (!scripts.length) return <EmptyState title="No scripts yet" body="Upload scans and confirm the split to start." />;
  const name = (id: string | null) => { const s = students.find((x) => x.id === id); return s ? `${s.first_name} ${s.last_name}` : "Unknown student"; };
  const counts = scripts.reduce<Record<string, number>>((m, s) => ({ ...m, [s.status ?? "pending"]: (m[s.status ?? "pending"] ?? 0) + 1 }), {});
  const anyBusy = scripts.some((s) => BUSY.includes(s.status ?? ""));
  const anyError = !!counts["error"];
  const rigourLabel = RIGOUR_OPTIONS.find((r) => r.value === rigour)?.label ?? rigour;
  const sorted = [...scripts].sort((a, b) => (b.needs_review_count ?? 0) - (a.needs_review_count ?? 0) || name(a.student_id).localeCompare(name(b.student_id)));

  return (
    <div className="grid gap-4">
      <section className="grid gap-3 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span>{rigourLabel} · {board} · {modelProfile === "economy" ? "Economy" : "Premium"} · {passes === "quick" ? "Quick" : passes === "standard" ? "Standard" : "Thorough"} marking</span>
          <Link to="/classes/$classId" params={{ classId }} className="text-primary underline-offset-4 hover:underline">change</Link>
          <span className="text-muted-foreground">About {estimateRequests(passes, pagesPerScript, scripts.length)} AI requests for {scripts.length} scripts</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {Object.entries(counts).map(([k, n]) => <Badge key={k} variant={k === "error" || k === "stuck" ? "destructive" : "secondary"}>{SCRIPT_LABEL[k] ?? k}: {n}</Badge>)}
          {(anyError || anyBusy) && (
            <Button size="sm" className="ml-auto" onClick={resume}><Play className="h-4 w-4" />{anyError ? "Resume" : "Mark all"}</Button>
          )}
        </div>
      </section>
      <div className="grid gap-2">
        {sorted.slice(0, shown).map((s) => {
          const done = s.status === "marked" || s.status === "reviewed";
          const reading = s.status === "reading" ? readingProgress(readingJobs, s.id, now) : null;
          return (
            <div key={s.id} className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3">
              {done ? (
                <Link to="/assessments/$assessmentId/scripts/$scriptId" params={{ assessmentId, scriptId: s.id }} className="flex items-center gap-1 font-medium hover:underline">{name(s.student_id)}<ChevronRight className="h-4 w-4" /></Link>
              ) : <span className="font-medium">{name(s.student_id)}</span>}
              <Badge variant={s.status === "error" || s.status === "stuck" ? "destructive" : "secondary"}>{SCRIPT_LABEL[s.status ?? "pending"] ?? s.status}</Badge>
              {reading && !reading.stalled && reading.total > 0 && <span className="text-sm text-muted-foreground">Reading page {reading.page} of {reading.total}</span>}
              {reading?.stalled && <>
                <span className="text-sm text-muted-foreground">Waiting for the marking service</span>
                <Button size="sm" variant="outline" onClick={async () => {
                  try { await kick(); toast.success("Nudge sent to the marking service."); }
                  catch { toast.error("Couldn't nudge the marking service."); }
                }}>Nudge</Button>
              </>}
              <span className="text-xs text-muted-foreground">{s.model_profile === "economy" ? "Economy" : "Premium"} · {s.marking_mode === "quick" ? "Quick" : s.marking_mode === "standard" ? "Standard" : "Thorough"}</span>
              {done && <span className="text-sm tabular-nums">{s.total_marks ?? 0} / {maxMarks}</span>}
              {done && rigour !== "exam" && <span className="text-sm text-muted-foreground tabular-nums">Exam standard {s.exam_total ?? 0} / {maxMarks}</span>}
              {done && !!s.needs_review_count && <Badge className="bg-mark-soft text-foreground hover:bg-mark-soft">{s.needs_review_count} to check</Badge>}
              {s.error && <span className="text-sm text-destructive">{s.error}</span>}
              <div className="ml-auto flex items-center gap-1">
                {s.status === "error" && (
                  <Button size="sm" variant="outline" onClick={async () => {
                    try { await retry({ data: { scriptId: s.id } }); void kick().catch(() => {}); refresh(); }
                    catch { toast.error("Couldn't retry."); }
                  }}><RotateCcw className="h-4 w-4" />Retry</Button>
                )}
                {!BUSY.includes(s.status ?? "") && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" aria-label="Script actions"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => doRemark(s.id, "keep_transcriptions")}>Re-mark (keep handwriting readings)</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => doRemark(s.id, "full")}>Re-read and re-mark</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => doRemark(s.id, "full", "economy", "standard")}>Compare: Economy · Standard</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => doRemark(s.id, "full", "premium", "thorough")}>Compare: Premium · Thorough</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </div>
          );
        })}
        {sorted.length > shown && <Button variant="outline" onClick={() => setShown((n) => n + 50)}>Show more ({sorted.length - shown} left)</Button>}
      </div>
    </div>
  );
}
