import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, Save, Loader2, Pencil } from "lucide-react";
import { useTabTask } from "@/hooks/use-tab-work";
import { startTabWork } from "@/lib/tab-work";
import { toast } from "sonner";
import { EmptyState } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useServerFn } from "@tanstack/react-start";
import { enqueuePaperJob, kickWorker } from "@/lib/jobs.functions";
import { SUPPORT_LEVELS, missingExplainers, type Support } from "@/lib/concise";
import { supabase } from "@/integrations/supabase/client";
import { analysisCsv, buildAnalysis, effectiveMark, marksCsv, type AQuestion, type AStudent } from "@/lib/analysis";
import { describeScale, gradeCounts, gradeFor, readScale, type GradeScale } from "@/lib/grades";
import { GradeBoundaries } from "@/components/GradeBoundaries";
import type { Json } from "@/integrations/supabase/types";
import { pilotRunStats, pilotStats, type PilotStats } from "@/lib/pilot";
import { DIFFERS_REASON } from "@/lib/teacher-marks";
import { ExaminerReport } from "@/components/ExaminerReport";
import { fetchAllPages, fetchInChunks, PILOT_JOB_CHUNK_SIZE } from "@/lib/query-pagination";

export const assessmentAnswersQuery = (assessmentId: string) => ({
  queryKey: ["assessment_answers", assessmentId],
  queryFn: async () => {
    // A class of 30 on a 34-question paper is 1,020 answers: one request would silently drop the rest.
    const rows = await fetchAllPages(async (from, to) => {
      const { data, error } = await supabase.from("answers")
        .select("id, question_id, script_id, marks, exam_marks, teacher_marks, teacher_marks_status, pilot_marks, needs_review, review_reasons, transcription_edited, scripts!inner(student_id, assessment_id, status, run_started_at), passes(role, pass_type, marks)")
        .eq("scripts.assessment_id", assessmentId)
        .order("id")
        .range(from, to);
      if (error) throw error;
      return data;
    });
    return rows.map((a) => {
      const s = a.scripts as unknown as { student_id: string | null; status: string | null; run_started_at: string };
      return { ...a, student_id: s.student_id, status: s.status, run_started_at: s.run_started_at, strict_marks: a.passes.find((p) => p.pass_type === "mark" && p.role === "Strict")?.marks ?? null };
    });
  },
});

const csvDownload = async (name: string, text: string) => {
  const { download } = await import("@/lib/printables.browser");
  download(name, new TextEncoder().encode("\uFEFF" + text), "text/csv;charset=utf-8");
};
const heat = (p: number | null) => (p == null ? "bg-muted" : p >= 80 ? "bg-primary/70 text-primary-foreground" : p >= 60 ? "bg-primary/40" : p >= 40 ? "bg-mark-soft" : p >= 20 ? "bg-destructive/25" : "bg-destructive/50");

interface GradePaper { id: string; title: string; total_marks: number; grade_boundaries: Json | null }
interface Props { assessmentId: string; title: string; className: string; rigour: string; pilotMode: boolean; students: (AStudent & { id: string })[]; questions: (AQuestion & { question_text: string; breakdown?: unknown })[]; maxMarks: number; feedbackParts: string[]; paper: GradePaper; /** Feedback is the assessment's next step: the downloads glow. */ glowFeedback?: boolean }

export function Analysis({ assessmentId, feedbackParts, title, className, rigour, pilotMode, students, questions, maxMarks, paper, glowFeedback = false }: Props) {
  const { data: answers = [] } = useQuery(assessmentAnswersQuery(assessmentId));
  const [threshold, setThreshold] = useState(40);
  const marked = answers.filter((a) => a.status === "marked" || a.status === "reviewed");
  const hasPilot = answers.some((a) => a.pilot_marks != null);
  if (!marked.length) return (
    <div className="grid gap-6">
      {!pilotMode && hasPilot && <PilotReport assessmentId={assessmentId} answers={answers} students={students} questions={questions} />}
      <EmptyState image="feedback" title="Nothing to analyse yet" body="Class analysis will appear once scripts are marked." />
    </div>
  );
  const an = buildAnalysis(students, questions, marked, rigour, threshold);
  // Grades come from each student's total as given (teacher's mark first), as on their sheet, never exam standard.
  const scale = readScale(paper.grade_boundaries);
  const given = new Map<string, number>();
  for (const a of marked) if (a.student_id) given.set(a.student_id, (given.get(a.student_id) ?? 0) + effectiveMark(a));
  const gradeOf = (id: string) => gradeFor(scale, given.get(id) ?? 0, an.max);
  const fname = title.replace(/[^\w\- ]+/g, "").trim() || "assessment";

  return (
    <div className="grid gap-6">
      {!pilotMode && hasPilot && <PilotReport assessmentId={assessmentId} answers={answers} students={students} questions={questions} />}
      <Grades paper={paper} scale={scale} max={an.max} totals={an.rows.map((r) => ({ name: `${r.student.first_name} ${r.student.last_name}`, got: given.get(r.student.id) ?? 0 }))} />
      <MarkedPapers assessmentId={assessmentId} feedbackParts={feedbackParts} title={title} className={className} students={students} questions={questions} maxMarks={maxMarks} fname={fname} grades={scale} glow={glowFeedback} />
      <section className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => csvDownload(`${fname} marks.csv`, marksCsv(students, questions, marked, rigour, scale))}><Download className="h-4 w-4" />Marks (CSV)</Button>
        <Button variant="outline" onClick={() => csvDownload(`${fname} analysis.csv`, analysisCsv(an))}><Download className="h-4 w-4" />Analysis (CSV)</Button>
      </section>

      <ExaminerReport assessmentId={assessmentId} title={title} className={className} markedCount={new Set(marked.map((a) => a.script_id)).size} />
      <MarkDifferences assessmentId={assessmentId} answers={marked} students={students} questions={questions} />
      <p className="text-sm text-muted-foreground">Analysis uses exam-standard marks.</p>
      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Students by question</h2>
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="text-xs tabular-nums">
            <thead><tr><th className="sticky left-0 bg-card p-2 text-left">Student</th>{questions.map((q) => <th key={q.id} className="p-1 font-medium">{q.number}</th>)}<th className="p-2">Total</th>{scale && <th className="p-2" title="From the student's total as given, as on their sheet">Grade</th>}</tr></thead>
            <tbody>
              {an.rows.map((r) => (
                <tr key={r.student.id} className="border-t">
                  <td className="sticky left-0 whitespace-nowrap bg-card p-2">{r.student.first_name} {r.student.last_name}</td>
                  {r.cellPct.map((p, i) => <td key={i} className={`min-w-10 p-1 text-center ${heat(p)}`} title={`${r.cells[i] ?? "–"} / ${questions[i]!.max_marks}`}>{p == null ? "–" : `${Math.round(p)}`}</td>)}
                  <td className="p-2 text-center font-medium">{Math.round(r.pct)}%</td>
                  {scale && <td className="whitespace-nowrap p-2 text-center font-medium">{gradeOf(r.student.id) ?? ""}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">Each cell shows the % of that question's marks.{scale ? " The grade is from the student's total as given, as on their sheet." : ""}</p>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="grid content-start gap-2">
          <h2 className="text-lg font-medium">Weakest questions</h2>
          <ol className="grid gap-1 text-sm">{an.weakest.map((p) => <li key={p.question.id} className="flex justify-between rounded-md border bg-card p-2"><span>{p.question.number}{p.question.topic ? ` · ${p.question.topic}` : ""}</span><span className="tabular-nums">{p.avg} / {p.question.max_marks} ({p.pct}%)</span></li>)}</ol>
        </section>
        <section className="grid content-start gap-2">
          <h2 className="text-lg font-medium">By topic</h2>
          <ul className="grid gap-1 text-sm">{an.perTopic.map((t) => <li key={t.topic} className="flex justify-between rounded-md border bg-card p-2"><span>{t.topic}</span><span className="tabular-nums">{t.pct}%</span></li>)}</ul>
        </section>
        <section className="grid content-start gap-2">
          <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-medium">Students below</h2>
            <Input type="number" min={0} max={100} value={threshold} onChange={(e) => setThreshold(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} className="h-8 w-20" aria-label="Threshold percentage" /><span>%</span></div>
          {an.below.length ? <ul className="grid gap-1 text-sm">{an.below.map((r) => <li key={r.student.id} className="flex justify-between rounded-md border bg-card p-2"><span>{r.student.first_name} {r.student.last_name}</span><span className="tabular-nums">{r.total} / {an.max} ({r.pct}%)</span></li>)}</ul> : <p className="text-sm text-muted-foreground">No one is below {threshold}%.</p>}
        </section>
        <section className="grid content-start gap-2">
          <h2 className="text-lg font-medium">Every question</h2>
          <ul className="grid max-h-80 gap-1 overflow-y-auto text-sm">{an.perQuestion.map((p) => <li key={p.question.id} className="flex justify-between rounded-md border bg-card p-2"><span>{p.question.number}</span><span className="tabular-nums">{p.avg} / {p.question.max_marks}</span></li>)}</ul>
        </section>
      </div>
    </div>
  );
}

/**
 * How the class did by grade, with the boundaries one click away: they are often settled only once the
 * results are in, and a change here shows at once on this page and in every download.
 */
function Grades({ paper, scale, max, totals }: { paper: GradePaper; scale: GradeScale | null; max: number; totals: { name: string; got: number }[] }) {
  const [open, setOpen] = useState(false);
  const counts = scale ? gradeCounts(scale, totals, max) : [];
  return (
    <section className="grid gap-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-medium">Grades</h2>
        <Button size="sm" variant="outline" className="ml-auto" onClick={() => setOpen(true)}><Pencil className="h-4 w-4" />{scale ? "Change grade boundaries" : "Add grade boundaries"}</Button>
      </div>
      {scale ? (
        <>
          <ul className="flex flex-wrap gap-2">
            {counts.map((c) => (
              <li key={c.label} className="min-w-16 rounded-md border bg-background px-3 py-2 text-center" title={c.names.join(", ") || "No one"}>
                <div className="font-display text-xl">{c.label}</div>
                <div className="text-xs text-muted-foreground tabular-nums">{c.count} student{c.count === 1 ? "" : "s"}</div>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">{describeScale(scale)}. Hover over a grade to see who earned it.</p>
        </>
      ) : <p className="text-sm text-muted-foreground">Add grade boundaries to show every student's total with a grade, here and on the student sheets, marked papers, class report and marks spreadsheet.</p>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Grade boundaries</DialogTitle>
            <DialogDescription>These belong to the paper "{paper.title}" and apply to every class that sits it. Change them as often as you like: nothing is marked again.</DialogDescription>
          </DialogHeader>
          <GradeBoundaries key={JSON.stringify(paper.grade_boundaries)} paper={paper} compact onSaved={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </section>
  );
}

function MarkedPapers({ assessmentId, feedbackParts, title, className, students, questions, maxMarks, fname, grades, glow }: { glow: boolean; assessmentId: string; feedbackParts: string[]; title: string; className: string; students: AStudent[]; questions: (AQuestion & { question_text: string; breakdown?: unknown })[]; maxMarks: number; fname: string; grades: GradeScale | null }) {
  // "Concise" is one page per student (concise.ts); "full" is every question with the student's answer.
  const [version, setVersion] = useState("concise");
  const [classAverage, setClassAverage] = useState(true);
  const [tryAgain, setTryAgain] = useState(true);
  const [support, setSupport] = useState<Support>("none");
  const enqueue = useServerFn(enqueuePaperJob);
  const kick = useServerFn(kickWorker);
  const [perStudent, setPerStudent] = useState("combined");
  const [feedbackOnly, setFeedbackOnly] = useState(false);
  const [attach, setAttach] = useState(false);
  // The PDFs are built in this tab, a paper at a time; the state is kept outside this component (tab-work.ts).
  const taskId = `download:${assessmentId}`;
  const busy = useTabTask(taskId)?.detail ?? null;
  async function make() {
    if (busy) return;
    const task = startTabWork(taskId, version === "concise" ? "Making the student sheets" : "Making the marked papers", "Loading the papers…");
    const setBusy = (message: string) => { const n = /(\d+) of (\d+)/.exec(message); task.report(message, n ? Number(n[1]) - 1 : null, n ? Number(n[2]) : null); };
    try {
      const m = await import("@/lib/marked-papers.browser");
      const { download, downloadZip } = await import("@/lib/printables.browser");
      const scripts = await m.loadScripts(assessmentId, students);
      if (!scripts.length) { toast.error("No marked scripts yet."); return; }
      const author = await m.loadAuthor().catch(() => "");
      if (version === "concise") {
        const { conciseSheets, loadRetry, tryAgainPlans } = await import("@/lib/concise.browser");
        const retry = tryAgain ? await loadRetry(questions) : undefined;
        // The breakdowns as stored now: this page's copy may be from before the explainers were written.
        const qs = retry ? questions.map((q) => ({ ...q, breakdown: retry.breakdown.get(q.id) ?? q.breakdown })) : questions;
        const opt = { showClassAverage: classAverage, tryAgain, support };
        if (retry?.paperId) {
          // The explainers and sentence starters are written once for the paper, the first time they are needed.
          const plans = await tryAgainPlans({ title, className, questions: qs, author, grades }, scripts, opt);
          const missing = missingExplainers([...plans.values()].flatMap((p) => [...p.items.map((i) => i.id), ...(p.test ? [p.test.id] : [])]), qs);
          if (missing.length && await writeExplainers(retry.paperId)) return;
        }
        const sheets = await conciseSheets({ title, className, questions: qs, author, grades }, scripts, opt, perStudent === "zip", (n) => setBusy(`Making ${n} of ${scripts.length}…`), retry);
        // The answer slips are their own file, printed and cut up separately; in a ZIP they go in with the sheets.
        if (sheets.combined) {
          download(`${fname} student sheets.pdf`, sheets.combined);
          if (sheets.slips) download(`${fname} answer slips.pdf`, sheets.slips);
        } else await downloadZip(`${fname} student sheets.zip`, [...sheets.perStudent, ...(sheets.slips ? [{ name: "Answer slips.pdf", bytes: sheets.slips }] : [])]);
        return;
      }
      const out = await m.markedPapers({ title, className, questions, maxMarks, author, feedbackParts, grades }, scripts, { feedbackOnly, attachOriginals: attach }, perStudent === "zip", (n) => setBusy(`Making ${n} of ${scripts.length}…`));
      if (out.combined) download(`${fname} marked papers.pdf`, out.combined);
      else await downloadZip(`${fname} marked papers.zip`, out.perStudent);
    } catch { toast.error("Couldn't make the marked papers."); }
    finally { task.end(); }
  }
  /**
   * Queues the paper's explainers and returns true, so the download waits for them; returns false once a run
   * has just finished without them (a question it missed), so the sheets are made with what there is.
   */
  async function writeExplainers(paperId: string): Promise<boolean> {
    const { data: jobs } = await supabase.from("ai_jobs").select("status, updated_at").eq("paper_id", paperId).eq("kind", "write_breakdown").order("created_at", { ascending: false }).limit(1);
    const last = jobs?.[0];
    if (last && (last.status === "queued" || last.status === "running")) {
      toast.info("The explainers for this paper are still being written. Download again in a minute.");
      return true;
    }
    if (last?.status === "done" && Date.now() - new Date(last.updated_at).getTime() < 10 * 60_000) return false;
    await enqueue({ data: { kind: "write_breakdown", paperId, payload: {} } });
    void kick().catch(() => console.warn("Worker will start on the next scheduled check"));
    toast.info("Writing the explainers and sentence starters for this paper, once. Download again in a minute or two.");
    return true;
  }

  // The class report takes its "what went wrong" and "teach" wording from the examiner report, when one has been written.
  async function classReport() {
    if (busy) return;
    const task = startTabWork(taskId, "Making the class report", "Loading the papers…");
    try {
      const m = await import("@/lib/marked-papers.browser");
      const [{ conciseReport }, { download }, { readReport }] = await Promise.all([import("@/lib/concise.browser"), import("@/lib/printables.browser"), import("@/lib/examiner-report")]);
      const scripts = await m.loadScripts(assessmentId, students);
      if (!scripts.length) { toast.error("No marked scripts yet."); return; }
      const { data: row } = await supabase.from("examiner_reports").select("content").eq("assessment_id", assessmentId).maybeSingle();
      const report = readReport(row?.content);
      const words = new Map((report?.questions ?? []).map((q) => [q.number, { errors: q.errors, teaching: q.teaching }]));
      const author = await m.loadAuthor().catch(() => "");
      download(`${fname} class report.pdf`, await conciseReport({ title, className, questions, author, grades }, scripts, words, report?.next_steps ?? []));
    } catch { toast.error("Couldn't make the class report."); }
    finally { task.end(); }
  }
  // Each student's retry questions with the answers, by name, for checking the "Act on your feedback" work.
  async function retrySheet() {
    if (busy) return;
    const task = startTabWork(taskId, "Making the retry answers", "Loading the papers…");
    try {
      const m = await import("@/lib/marked-papers.browser");
      const { download } = await import("@/lib/printables.browser");
      const scripts = await m.loadScripts(assessmentId, students);
      if (!scripts.length) { toast.error("No marked scripts yet."); return; }
      const author = await m.loadAuthor().catch(() => "");
      const file = await m.retryAnswers({ title, className, questions, maxMarks, author, feedbackParts }, scripts);
      if (!file) { toast.error("No student has a retry question. Retries are written when Try this question is ticked in the feedback settings."); return; }
      download(`${fname} retry answers.pdf`, file);
    } catch { toast.error("Couldn't make the retry answers."); }
    finally { task.end(); }
  }
  return (
    <section className={`grid gap-3 rounded-lg border bg-card p-4${glow ? " glow" : ""}`}>
      <h2 className="text-lg font-medium">Marked papers</h2>
      <RadioGroup value={version} onValueChange={setVersion} className="flex flex-wrap gap-4">
        <div className="flex items-center gap-2"><RadioGroupItem value="concise" id="mp-v-c" /><Label htmlFor="mp-v-c">Concise: one page per student, with marks by topic and three questions to fix</Label></div>
        <div className="flex items-center gap-2"><RadioGroupItem value="full" id="mp-v-f" /><Label htmlFor="mp-v-f">Full: every question with the student's answer</Label></div>
      </RadioGroup>
      <RadioGroup value={perStudent} onValueChange={setPerStudent} className="flex flex-wrap gap-4">
        <div className="flex items-center gap-2"><RadioGroupItem value="combined" id="mp-c" /><Label htmlFor="mp-c">One PDF for the class</Label></div>
        <div className="flex items-center gap-2"><RadioGroupItem value="zip" id="mp-z" /><Label htmlFor="mp-z">ZIP, one PDF per student</Label></div>
      </RadioGroup>
      {version === "concise" ? (
        <div className="flex flex-wrap gap-4">
          <div className="flex items-center gap-2"><Checkbox id="mp-avg" checked={classAverage} onCheckedChange={(v) => setClassAverage(!!v)} /><Label htmlFor="mp-avg">Show the class average beside each student's marks</Label></div>
          <div className="flex items-center gap-2"><Checkbox id="mp-try" checked={tryAgain} onCheckedChange={(v) => setTryAgain(!!v)} /><Label htmlFor="mp-try" title="A second side with three short questions and explainers, leading into one question from the test printed word for word, and a separate file of answer slips, one per student, for marking in class.">Add a "Try it again" side and answer slips</Label></div>
          {tryAgain && (
            <div className="flex items-center gap-2"><Label htmlFor="mp-support">Support</Label>
              <Select value={support} onValueChange={(v) => setSupport(v as Support)}>
                <SelectTrigger id="mp-support" className="h-8 w-64" title="For lower sets: key words under the test question; then its sentence starter too; full support adds starters on the short questions and a box of key words to tick off."><SelectValue /></SelectTrigger>
                <SelectContent>{SUPPORT_LEVELS.map((l) => <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>)}</SelectContent>
              </Select></div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap gap-4">
          <div className="flex items-center gap-2"><Checkbox id="mp-f" checked={feedbackOnly} onCheckedChange={(v) => setFeedbackOnly(!!v)} /><Label htmlFor="mp-f">Feedback only (hide marks)</Label></div>
          <div className="flex items-center gap-2"><Checkbox id="mp-a" checked={attach} onCheckedChange={(v) => setAttach(!!v)} /><Label htmlFor="mp-a">Attach original pages at the end</Label></div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={make} disabled={!!busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}{busy ?? (version === "concise" ? "Download student sheets" : "Download marked papers")}</Button>
        <Button variant="outline" onClick={classReport} disabled={!!busy} title="The whole class on one grid, then the questions to go over and who lost marks on them. Names are worked out in your browser and are not sent anywhere.">Download class report</Button>
        <Button variant="outline" onClick={retrySheet} disabled={!!busy} title="Each student's retry questions from Act on your feedback, with the answers, by name, for checking.">Download retry answers</Button>
      </div>
    </section>
  );
}

type AnswerRow = Awaited<ReturnType<ReturnType<typeof assessmentAnswersQuery>["queryFn"]>>[number];
function PilotReport({ assessmentId, answers, students, questions }: { assessmentId: string; answers: AnswerRow[]; students: AStudent[]; questions: AQuestion[] }) {
  const qc = useQueryClient();
  const name = (id: string | null) => { const s = students.find((x) => x.id === id); return s ? `${s.first_name} ${s.last_name}` : "Unknown"; };
  const pilotRows = answers.map((a) => {
    const q = questions.find((x) => x.id === a.question_id);
    return { answer_id: a.id, script_id: a.script_id, student: name(a.student_id), question: q?.number ?? "?", type: q?.type ?? null, pilot_marks: a.pilot_marks, marks: a.marks, strict_marks: a.strict_marks, transcription_edited: a.transcription_edited };
  });
  const stats: PilotStats = pilotStats(pilotRows);
  const runKey = [...new Map(answers.map((a) => [a.script_id, a.run_started_at])).entries()].map(([id, at]) => `${id}:${at}`).join("|");
  const { data: creditsByScript = {} } = useQuery({ queryKey: ["pilot-run-credits", assessmentId, runKey], enabled: answers.length > 0, queryFn: async () => {
    const scriptIds = [...new Set(answers.map((a) => a.script_id))];
    const jobs = await fetchAllPages(async (from, to) => {
      const { data, error } = await supabase.from("ai_jobs").select("id, script_id").in("script_id", scriptIds).order("id").range(from, to);
      if (error) throw error;
      return data;
    });
    const ids = jobs.map((j) => j.id);
    const calls = await fetchInChunks(ids, PILOT_JOB_CHUNK_SIZE, (chunk) => fetchAllPages(async (from, to) => {
      const { data, error } = await supabase.from("ai_calls").select("job_id, cost_credits, created_at").in("job_id", chunk).order("id").range(from, to);
      if (error) throw error;
      return data;
    }));
    const result: Record<string, number> = {};
    for (const scriptId of scriptIds) {
      const started = answers.find((a) => a.script_id === scriptId)?.run_started_at;
      const ownJobs = new Set((jobs ?? []).filter((j) => j.script_id === scriptId).map((j) => j.id));
      result[scriptId] = (calls ?? []).filter((c) => c.job_id && ownJobs.has(c.job_id) && (!started || c.created_at >= started)).reduce((n, c) => n + Number(c.cost_credits ?? 0), 0);
    }
    return result;
  } });
  const run = pilotRunStats(pilotRows, creditsByScript);
  const { data: saved = [] } = useQuery({ queryKey: ["pilot_reports", assessmentId], queryFn: async () => (await supabase.from("pilot_reports").select("id, created_at").eq("assessment_id", assessmentId).order("created_at", { ascending: false })).data ?? [] });
  async function save() {
    const { error } = await supabase.from("pilot_reports").insert({ assessment_id: assessmentId, stats: { ...stats, run } as never });
    if (error) { toast.error("Couldn't save the report."); return; }
    toast.success("Pilot report saved.");
    qc.invalidateQueries({ queryKey: ["pilot_reports", assessmentId] });
  }
  const f = (p: number | null) => (p == null ? "–" : `${p}%`);
  return (
    <section className="grid gap-4 rounded-lg border border-primary/40 bg-card p-4">
      <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-medium">Pilot report</h2><span className="text-sm text-muted-foreground">{stats.compared} answers compared</span>
        <Button size="sm" variant="outline" className="ml-auto" onClick={save}><Save className="h-4 w-4" />Save report</Button></div>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm"><thead><tr className="bg-muted text-left"><th className="p-2">Scripts</th><th className="p-2">Teacher agreement</th><th className="p-2">Reading accuracy*</th><th className="p-2">Estimated cost / script (US$)</th></tr></thead>
          <tbody><tr className="border-t"><td className="p-2 tabular-nums">{run.scripts}</td><td className="p-2">{f(run.exactPct)}</td><td className="p-2">{f(run.readingAccuracyPct)}</td><td className="p-2 tabular-nums">{run.creditsPerScript?.toFixed(3) ?? "–"}</td></tr></tbody></table>
      </div>
      <p className="text-xs text-muted-foreground">* Reading accuracy is the percentage of readings you did not edit, a comparison proxy rather than independent adjudication. Costs are estimated from Anthropic list prices and cover the current run, including retries; your invoice can differ.</p>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
        {[["Exact agreement", f(stats.exactPct)], ["Within 1 mark", f(stats.within1Pct)], ["Strict marker alone", f(stats.strictExactPct)], ["Final AI mark", f(stats.ensembleExactPct)], ["Readings you edited", f(stats.editedPct)]].map(([k, v]) => (
          <div key={k} className="rounded-md bg-muted p-3"><dt className="text-muted-foreground">{k}</dt><dd className="font-display text-2xl">{v}</dd></div>
        ))}
      </dl>
      {stats.byType.length > 0 && <p className="text-sm">Exact agreement by type: {stats.byType.map((t) => `${t.type.replace("_", " ")} ${f(t.exactPct)} (${t.compared})`).join(" · ")}</p>}
      {stats.disagreements.length > 0 && (
        <table className="text-sm">
          <thead><tr className="text-left text-muted-foreground"><th className="p-1">Student</th><th className="p-1">Question</th><th className="p-1">You</th><th className="p-1">AI</th></tr></thead>
          <tbody>{stats.disagreements.map((d) => (
            <tr key={d.answer_id} className="border-t"><td className="p-1"><Link to="/assessments/$assessmentId/scripts/$scriptId" params={{ assessmentId, scriptId: d.script_id }} search={{ q: d.question }} className="underline-offset-4 hover:underline">{d.student}</Link></td><td className="p-1">{d.question}</td><td className="p-1 tabular-nums">{d.teacher}</td><td className="p-1 tabular-nums">{d.ai}</td></tr>
          ))}</tbody>
        </table>
      )}
      {saved.length > 0 && <p className="text-xs text-muted-foreground">Saved {saved.length} time{saved.length === 1 ? "" : "s"}, last on {new Date(saved[0]!.created_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}.</p>}
    </section>
  );
}

/**
 * On a teacher-marked test, the answers where the AI's own mark is far from the teacher's.
 * The teacher's mark counts either way; this only catches a mark read off wrongly, a missed page or an adding-up slip.
 */
function MarkDifferences({ assessmentId, answers, students, questions }: {
  assessmentId: string;
  answers: { id: string; script_id: string; student_id: string | null; question_id: string; marks: number | null; teacher_marks: number | null; review_reasons: string[] }[];
  students: (AStudent & { id: string })[];
  questions: AQuestion[];
}) {
  const rows = answers.filter((a) => a.review_reasons.includes(DIFFERS_REASON));
  if (!rows.length) return null;
  const qNum = new Map(questions.map((q) => [q.id, q.number]));
  const order = new Map(questions.map((q, i) => [q.id, i]));
  const who = (id: string | null) => { const s = students.find((x) => x.id === id); return s ? `${s.first_name} ${s.last_name}` : "Unknown student"; };
  return (
    <details className="rounded-lg border bg-card p-4">
      <summary className="cursor-pointer text-sm font-medium">Your mark and the AI's differ a lot on {rows.length} answer{rows.length === 1 ? "" : "s"}</summary>
      <p className="mt-2 text-sm text-muted-foreground">Your marks count. These are worth a glance in case a mark was read off the page wrongly or a page is missing.</p>
      <table className="mt-2 text-sm">
        <thead><tr className="text-left"><th className="p-1">Student</th><th className="p-1">Question</th><th className="p-1">Yours</th><th className="p-1">AI</th></tr></thead>
        <tbody>
          {[...rows].sort((x, y) => who(x.student_id).localeCompare(who(y.student_id)) || (order.get(x.question_id) ?? 0) - (order.get(y.question_id) ?? 0)).map((a) => (
            <tr key={a.id} className="border-t">
              <td className="p-1"><Link to="/assessments/$assessmentId/scripts/$scriptId" params={{ assessmentId, scriptId: a.script_id }} search={{ q: qNum.get(a.question_id) ?? "" }} className="underline-offset-4 hover:underline">{who(a.student_id)}</Link></td>
              <td className="p-1">{qNum.get(a.question_id)}</td><td className="p-1 tabular-nums">{a.teacher_marks}</td><td className="p-1 tabular-nums">{a.marks ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
