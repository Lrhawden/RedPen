import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronRight, Loader2, MoreHorizontal, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { classJobsQuery, RIGOUR_OPTIONS, scriptsQuery, type Student } from "@/lib/data";
import { readingProgress } from "@/lib/reading-progress";
import { kickWorker, remarkScript, retryScript } from "@/lib/jobs.functions";
import { usePayForRemark } from "@/hooks/use-pay-for-remark";
import { estimateRequests } from "@/lib/resolveMarks";
import { gradeFor, gradeText, type GradeScale } from "@/lib/grades";

export const SCRIPT_LABEL: Record<string, string> = { pending: "Waiting its turn", reading: "Reading handwriting", marking: "Marking", refereeing: "Settling disagreements", feedback: "Writing feedback", marked: "Marked", reviewed: "Reviewed", error: "Problem", stuck: "Stuck — contact admin" };
const BUSY = ["pending", "reading", "marking", "refereeing", "feedback"];

/** grades: the paper's grade boundaries; each marked total is shown with its grade. */
interface Props { assessmentId: string; classId: string; students: Student[]; rigour: string; board: string; maxMarks: number; pagesPerScript: number; grades?: GradeScale | null }

export function ScriptList({ assessmentId, classId, students, rigour, board, maxMarks, pagesPerScript, grades = null }: Props) {
  const qc = useQueryClient();
  const retry = useServerFn(retryScript);
  const kick = useServerFn(kickWorker);
  const remark = useServerFn(remarkScript);
  const payForRemark = usePayForRemark();
  const { data: scripts = [] } = useQuery(scriptsQuery(assessmentId));
  const { data: classJobs = [] } = useQuery(classJobsQuery(assessmentId));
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
  const doRemark = async (scriptId: string, mode: "keep_transcriptions" | "full") => {
    try { await remark({ data: { scriptId, mode } }); void kick().catch(() => {}); refresh(); toast.success("Re-marking started."); }
    catch (e) { if (!payForRemark(e, assessmentId, [scripts.find((x) => x.id === scriptId)?.student_id])) toast.error(e instanceof Error ? e.message : "Couldn't re-mark."); }
  };
  if (!scripts.length) return <EmptyState image="scan" title="No scripts yet" body="Upload scans and confirm the split to start." />;
  const name = (id: string | null) => { const s = students.find((x) => x.id === id); return s ? `${s.first_name} ${s.last_name}` : "Unknown student"; };
  const rigourLabel = RIGOUR_OPTIONS.find((r) => r.value === rigour)?.label ?? rigour;
  const sorted = [...scripts].sort((a, b) => (b.needs_review_count ?? 0) - (a.needs_review_count ?? 0) || name(a.student_id).localeCompare(name(b.student_id)));

  return (
    <div className="grid gap-4">
      <section className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border bg-card p-4 text-sm">
        <span>{rigourLabel} · {board}</span>
        <Link to="/classes/$classId" params={{ classId }} className="text-primary underline-offset-4 hover:underline">change</Link>
        <span className="text-muted-foreground">About {estimateRequests(pagesPerScript, scripts.length)} AI requests for {scripts.length} papers</span>
      </section>
      <div className="grid gap-2">
        {sorted.slice(0, shown).map((s) => {
          const done = s.status === "marked" || s.status === "reviewed";
          // Only the pages of this paper's present run: one being read again keeps its earlier jobs.
          const reading = s.status === "reading" ? readingProgress(classJobs.filter((j) => j.kind === "read_page" && Date.parse(j.created_at) >= Date.parse(s.run_started_at)), s.id, now) : null;
          const busy = BUSY.includes(s.status ?? "pending");
          return (
            <div key={s.id} className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3">
              {done ? (
                <Link to="/assessments/$assessmentId/scripts/$scriptId" params={{ assessmentId, scriptId: s.id }} className="flex items-center gap-1 font-medium hover:underline">{name(s.student_id)}<ChevronRight className="h-4 w-4" /></Link>
              ) : <span className="font-medium">{name(s.student_id)}</span>}
              <Badge variant={s.status === "error" || s.status === "stuck" ? "destructive" : "secondary"} className="gap-1.5">{busy && s.status !== "pending" && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}{SCRIPT_LABEL[s.status ?? "pending"] ?? s.status}</Badge>
              {reading && !reading.stalled && reading.total > 0 && <span className="text-sm text-muted-foreground">Page {reading.page} of {reading.total}</span>}
              {reading?.stalled && <>
                <span className="text-sm text-muted-foreground">No page read for three minutes</span>
                <Button size="sm" variant="outline" onClick={async () => {
                  try { await kick(); toast.success("Nudge sent to the marking service. This paper should start moving within a minute."); }
                  catch { toast.error("Couldn't nudge the marking service."); }
                }}>Nudge</Button>
              </>}
              {done && <span className="text-sm tabular-nums">{s.total_marks ?? 0} / {maxMarks}</span>}
              {done && (() => { const g = gradeFor(grades, s.total_marks ?? 0, maxMarks); return g != null && <Badge variant="outline" className="tabular-nums">{gradeText(g)}</Badge>; })()}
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
