import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileDown, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { readReport, statsLine } from "@/lib/examiner-report";
import { PriorityReport } from "@/components/ExaminerReportView";
import { requestExaminerReport } from "@/lib/jobs.functions";

/**
 * The class examiner report on the Analysis tab: how the class did on each question and what to
 * teach next, written by the examiner_report job from the marked scripts.
 */
export function ExaminerReport({ assessmentId, title, className, markedCount }: { assessmentId: string; title: string; className: string; markedCount: number }) {
  const qc = useQueryClient();
  const request = useServerFn(requestExaminerReport);
  const [starting, setStarting] = useState(false);
  const { data: row } = useQuery({
    queryKey: ["examiner_report", assessmentId],
    queryFn: async () => {
      const { data, error } = await supabase.from("examiner_reports").select("content, job_id, scripts_count, updated_at").eq("assessment_id", assessmentId).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const { data: job } = useQuery({
    queryKey: ["examiner_report_job", row?.job_id ?? null],
    enabled: !!row?.job_id,
    queryFn: async () => {
      const { data } = await supabase.from("ai_jobs").select("status, error").eq("id", row!.job_id!).maybeSingle();
      return data;
    },
    refetchInterval: (q) => (q.state.data && ["queued", "running"].includes(q.state.data.status) ? 4000 : false),
  });
  const writing = !!job && ["queued", "running"].includes(job.status);
  // When the job finishes, load the report it wrote.
  const wasWriting = useRef(writing);
  useEffect(() => {
    if (wasWriting.current && !writing) qc.invalidateQueries({ queryKey: ["examiner_report", assessmentId] });
    wasWriting.current = writing;
  }, [writing, qc, assessmentId]);
  const report = readReport(row?.content);

  async function write() {
    setStarting(true);
    try {
      await request({ data: { assessmentId } });
      await qc.invalidateQueries({ queryKey: ["examiner_report", assessmentId] });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't start the report."); }
    finally { setStarting(false); }
  }

  async function download() {
    if (!report) return;
    try {
      const [{ examinerReportPdf }, { download: save }, { loadAuthor }] = await Promise.all([import("@/lib/examiner-report.browser"), import("@/lib/download"), import("@/lib/marked-papers.browser")]);
      const author = await loadAuthor().catch(() => "");
      const name = `${[className, title].filter(Boolean).join(" ")} examiner report`.replace(/[^\w\- ]+/g, "").trim();
      save(`${name || "examiner report"}.pdf`, await examinerReportPdf(report, { title, className, author }));
    } catch { toast.error("Couldn't make the PDF."); }
  }

  return (
    <section className="grid gap-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium">Examiner report</h2>
          <p className="text-sm text-muted-foreground">Where the class lost most marks, the misconceptions behind them, and a short lesson action for each. Student names are never sent.</p>
        </div>
        <div className="flex gap-2">
          {report && <Button variant="outline" size="sm" onClick={download}><FileDown className="h-4 w-4" />PDF</Button>}
          <Button size="sm" disabled={writing || starting} onClick={write}>
            {writing || starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {writing ? "Writing…" : report ? "Rewrite" : "Write examiner report"}
          </Button>
        </div>
      </div>
      {job?.status === "failed" && <p className="text-sm text-destructive">The report couldn't be written{job.error ? `: ${job.error}` : ""}. Press Rewrite to try again.</p>}
      {report && !writing && report.scripts < markedCount && <p className="text-sm text-mark">Written from {report.scripts} script{report.scripts === 1 ? "" : "s"}; {markedCount} are marked now. Rewrite to include them all.</p>}
      {report && (report.priorities ? <PriorityReport report={report} /> : (
        <article className="grid gap-4 text-sm leading-relaxed">
          <p className="text-xs text-muted-foreground">{report.scripts} marked script{report.scripts === 1 ? "" : "s"} · written {new Date(report.written_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</p>
          {report.overview && <p>{report.overview}</p>}
          {report.questions.map((q) => (
            <div key={q.number} className="grid gap-1 border-t pt-3">
              <h3 className="font-medium">{/^\d/.test(q.number) ? `Question ${q.number}` : q.number} <span className="font-normal text-muted-foreground">({q.max_marks} mark{q.max_marks === 1 ? "" : "s"})</span></h3>
              <p className="text-xs text-muted-foreground">{statsLine(q.stats)}</p>
              {q.summary && <p>{q.summary}</p>}
              {q.did_well && <p><span className="font-medium">Done well:</span> {q.did_well}</p>}
              {q.errors && <p><span className="font-medium">Common errors:</span> {q.errors}</p>}
              {q.teaching && <p><span className="font-medium">Teaching point:</span> {q.teaching}</p>}
            </div>
          ))}
          {report.next_steps.length > 0 && (
            <div className="border-t pt-3">
              <h3 className="mb-1 font-medium">Next steps for this class</h3>
              <ol className="list-decimal space-y-1 pl-5">{report.next_steps.map((s) => <li key={s}>{s}</li>)}</ol>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}

