import { NextStep } from "@/components/NextStep";
import { assessmentNextStep } from "@/lib/next-step";
import { AssessmentTrail } from "@/components/WorkflowTrail";
import { assessmentStage } from "@/lib/workflow";
import { cn } from "@/lib/utils";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { EmptyState, PageHeader } from "@/components/AppShell";
import { Printables } from "@/components/Printables";
import { ScanUpload } from "@/components/ScanUpload";
import { TypedAnswers } from "@/components/TypedAnswers";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import { REPROCESS_BODY, REPROCESS_TITLE, canReprocess, resumeMustReprocess } from "@/lib/batch-reprocess";
import { SplitCheck } from "@/components/SplitCheck";
import { InboxAddress, NewScanBanner, useBatchesRealtime } from "@/components/EmailScans";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { purgeDeletedFiles } from "@/lib/jobs.functions";
import { confirmPayment } from "@/lib/billing.functions";
import { Analysis } from "@/components/Analysis";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { ScriptList } from "@/components/ScriptList";
import { FeedbackSettings } from "@/components/FeedbackSettings";
import { FlaggedByQuestion } from "@/components/FlaggedByQuestion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTabTasks } from "@/hooks/use-tab-work";
import { startTabWork, tabTask } from "@/lib/tab-work";
import { BUSY_STATUSES } from "@/lib/marking-progress";
import { ignoresQr, openUpload, UPLOAD_IGNORING_QR } from "@/lib/upload-group";
import { assessmentQuery, batchesQuery, classJobsQuery, pagesQuery, questionsQuery, regionsQuery, scriptsQuery, studentsQuery, type Batch } from "@/lib/data";
import { MarkingProgress } from "@/components/MarkingProgress";
import { readScale } from "@/lib/grades";

export const Route = createFileRoute("/_authenticated/assessments/$assessmentId")({
  head: () => ({ meta: [{ title: "Assessment — RedPen" }, { name: "description", content: "Print sheets, upload scans and check the split by student." }, { property: "og:title", content: "Assessment — RedPen" }, { property: "og:description", content: "Print sheets, upload scans and check the split by student." }] }),
  loader: async ({ context, params }) => {
    const a = await context.queryClient.ensureQueryData(assessmentQuery(params.assessmentId));
    if (!a) throw notFound();
    await Promise.all([
      context.queryClient.ensureQueryData(studentsQuery(a.class_id)),
      context.queryClient.ensureQueryData(questionsQuery(a.paper_id)),
      context.queryClient.ensureQueryData(regionsQuery(a.paper_id)),
      context.queryClient.ensureQueryData(pagesQuery(a.paper_id)),
      context.queryClient.ensureQueryData(batchesQuery(a.id)),
      context.queryClient.ensureQueryData(scriptsQuery(a.id)),
    ]);
  },
  validateSearch: (s: Record<string, unknown>): { tab?: "scans" | "mark" | "analysis"; process?: string; back?: "flagged"; paid?: string } => ({
    ...(["scans", "mark", "analysis"].includes(s["tab"] as string) ? { tab: s["tab"] as "scans" | "mark" | "analysis" } : {}),
    ...(typeof s["process"] === "string" ? { process: s["process"] } : {}),
    ...(s["back"] === "flagged" ? { back: "flagged" as const } : {}),
    // Set by Stripe Checkout on the way back: a session id once paid, or "cancelled" (billing.functions.ts).
    ...(typeof s["paid"] === "string" ? { paid: s["paid"] } : {}),
  }),
  notFoundComponent: () => <EmptyState image="notFound" title="Assessment not found" body="It may have been deleted." action={<Button asChild variant="outline"><Link to="/assessments">Back to assessments</Link></Button>} />,
  component: AssessmentPage,
});

const STATUS: Record<string, string> = { rejected: "Sender not allowed", received: "Uploaded", processing: "Sorting pages", awaiting_confirmation: "Check the split", confirmed: "Confirmed", error: "Problem" };

function AssessmentPage() {
  const { assessmentId } = Route.useParams();
  const qc = useQueryClient();
  const search = Route.useSearch();
  const go = useNavigate();
  const purge = useServerFn(purgeDeletedFiles);
  const navigate = Route.useNavigate();
  // Once the flagged answers have scrolled back to where the teacher was, drop the marker so a reload stays put.
  const clearBack = useCallback(() => { void navigate({ search: ({ back: _b, ...s }) => s, replace: true }); }, [navigate]);
  const { data: a } = useSuspenseQuery(assessmentQuery(assessmentId));
  const { data: students } = useSuspenseQuery(studentsQuery(a!.class_id));
  const { data: questions } = useSuspenseQuery(questionsQuery(a!.paper_id));
  const { data: regions } = useSuspenseQuery(regionsQuery(a!.paper_id));
  const { data: paperPages } = useSuspenseQuery(pagesQuery(a!.paper_id));
  const { data: batches } = useSuspenseQuery(batchesQuery(assessmentId));
  // While the server is reading and marking, the papers and their jobs are fetched again every few seconds, so
  // the page is seen to move whether or not the live connection to the database is working.
  const isBusy = (list: { status: string | null }[] | undefined) => (list ?? []).some((s) => BUSY_STATUSES.includes(s.status ?? "pending"));
  const { data: scripts = [] } = useQuery({ ...scriptsQuery(assessmentId), refetchInterval: (q) => (isBusy(q.state.data) ? 5000 : false) });
  const { data: classJobs = [] } = useQuery({ ...classJobsQuery(assessmentId), refetchInterval: isBusy(scripts) ? 5000 : false });
  const [open, setOpen] = useState<string | null>(null);
  useBatchesRealtime([["batches", assessmentId]]);
  // Sorting runs in this tab. Its progress is kept outside this page (tab-work.ts), so it is still here, and the
  // same upload cannot be sorted twice at once, when the teacher goes to another page and comes back.
  const tabWork = useTabTasks();
  const sorting = (batchId: string) => tabWork.find((t) => t.id === `sort:${batchId}`) ?? null;
  const marking = scripts.filter((s) => BUSY_STATUSES.includes(s.status ?? "pending")).length;
  const refreshMarking = () => { void qc.invalidateQueries({ queryKey: ["scripts", assessmentId] }); void qc.invalidateQueries({ queryKey: ["class-jobs", assessmentId] }); };
  // One last look at the jobs when the class stops being busy, so "finished at" is the real time.
  const idle = marking === 0;
  useEffect(() => { void qc.invalidateQueries({ queryKey: ["class-jobs", assessmentId] }); }, [idle, assessmentId, qc]);
  // Back from paying for re-marks, with no split check on the page to take the payment: check it with Stripe and say so.
  const confirmPaid = useServerFn(confirmPayment);
  const paidSeen = useRef<string | null>(null);
  const splitWaiting = batches.some((x) => x.status === "awaiting_confirmation");
  useEffect(() => {
    const paid = search.paid;
    if (!paid || splitWaiting || paidSeen.current === paid) return;
    paidSeen.current = paid;
    void navigate({ search: ({ paid: _p, ...rest }) => rest, replace: true });
    if (paid === "cancelled") { toast("Payment cancelled. Nothing was charged."); return; }
    void confirmPaid({ data: { sessionId: paid } })
      .then((r) => (r.paid ? toast.success("Payment received. Press re-mark again to mark those papers.") : toast.error("Stripe hasn't confirmed the payment yet. Try again in a minute.")))
      .catch(() => toast.error("Couldn't check the payment."));
  }, [search.paid, splitWaiting, confirmPaid, navigate]);
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !search.process) return;
    const b = batches.find((x) => x.id === search.process && x.status === "received");
    if (b) { started.current = true; void process(b); }
  });
  // Printing leaves no trace in the database, so this browser remembers that a print file was made, and the glow
  // moves on to the upload box (workflow.ts).
  const printedKey = `redpen:printed:${assessmentId}`;
  const [printed, setPrinted] = useState(() => typeof window !== "undefined" && window.localStorage.getItem(printedKey) === "1");
  const notePrinted = (e: React.MouseEvent) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b || b.disabled || b.getAttribute("role") || /preview/i.test(b.textContent ?? "")) return;
    try { window.localStorage.setItem(printedKey, "1"); } catch { /* private browsing: the glow just stays on Print */ }
    setPrinted(true);
  };
  const stage = assessmentStage({ printed, batches, scripts, busy: BUSY_STATUSES, sorting: batches.some((b) => !!sorting(b.id)) });
  if (!a || !a.papers || !a.classes) return null;
  const emailed = batches.filter((b) => b.source === "email" && b.status === "received" && !sorting(b.id));
  const paper = a.papers;

  /** Checks every page of a sorted upload again and turns any that are not upright (reorientBatch). */
  async function reorient(b: Batch) {
    if (tabTask(`sort:${b.id}`)) return;
    const task = startTabWork(`sort:${b.id}`, "Turning pages upright", "Checking pages");
    try {
      const { reorientBatch } = await import("@/lib/scan-process.browser");
      const r = await reorientBatch(b, (done, total) => task.report(`Page ${Math.min(done + 1, total)} of ${total}`, done, total));
      toast.success(`${r.turned ? `${r.turned} page${r.turned === 1 ? "" : "s"} turned the right way up.` : "Every page was already the right way up."}${r.unsure ? ` ${r.unsure} could not be told: they are labelled "Check which way up".` : ""}`, { duration: 8000 });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't turn the pages."); }
    finally { task.end(); qc.invalidateQueries({ queryKey: ["batch_pages", b.id] }); }
  }

  /** Sorts an unconfirmed upload again with its QR codes ignored, or used again (upload-group.ts). */
  async function setIgnoreQr(b: Batch, ignore: boolean) {
    const source = ignore ? UPLOAD_IGNORING_QR : "upload";
    const { error } = await supabase.from("batches").update({ source }).eq("id", b.id);
    if (error) { toast.error("Couldn't change the upload."); return; }
    await process({ ...b, source }, true);
  }

  async function process(b: Batch, reprocess = resumeMustReprocess(b), append?: string[]) {
    if (tabTask(`sort:${b.id}`)) return;
    const task = startTabWork(`sort:${b.id}`, "Sorting pages", "Opening the files");
    if (reprocess && open === b.id) setOpen(null);
    try {
      const { processBatch } = await import("@/lib/scan-process.browser");
      // The number of pages is not known until every file has been opened, so there is a count but no total until the end.
      await processBatch(b, new Set(students.map((s) => s.id)), (done, total) => task.report(total ? `Putting ${total} pages in order` : `Page ${done + 1}`, done, total), { reprocess, ...(append ? { append } : {}) });
      setOpen(b.id);
      toast.success("Pages sorted. Check the split, then confirm to start marking.");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't sort the pages."); }
    finally {
      task.end();
      qc.invalidateQueries({ queryKey: ["batches", assessmentId] });
      qc.invalidateQueries({ queryKey: ["batch_pages", b.id] });
    }
  }

  return (
    <>
      <Link to="/assessments" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Assessments</Link>
      <PageHeader title={a.title || paper.title} description={`${a.classes.name} · ${paper.title}`} />
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border bg-card p-3 text-sm">
        <Switch id="pilot" checked={a.pilot_mode} onCheckedChange={async (v) => {
          const { error } = await supabase.from("assessments").update({ pilot_mode: v }).eq("id", a.id);
          if (error) { toast.error("Couldn't change pilot mode."); return; }
          qc.invalidateQueries({ queryKey: ["assessment", a.id] });
          toast.success(v ? "Pilot mode on: AI marks are hidden while you mark." : "Pilot mode off: see the pilot report under Analysis.");
        }} />
        <Label htmlFor="pilot">Pilot mode</Label>
        <span className="text-muted-foreground">Mark blind to compare your marks with the AI's.</span>
        <span className="mx-2 hidden h-5 border-l sm:inline" aria-hidden />
        <Switch id="by-teacher" checked={a.marked_by_teacher} onCheckedChange={async (v) => {
          const { error } = await supabase.from("assessments").update({ marked_by_teacher: v }).eq("id", a.id);
          if (error) { toast.error("Couldn't change that."); return; }
          qc.invalidateQueries({ queryKey: ["assessment", a.id] });
          toast.success(v ? "Your marks will be read off the scans and count ahead of the AI's. Describe how you mark under Settings." : "The AI will mark these scripts.");
        }} />
        <Label htmlFor="by-teacher">I've marked these myself</Label>
        <span className="text-muted-foreground">Turn on before uploading scans. Scan in colour if you can.</span>
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="outline" onClick={async () => {
            const next = a.status === "archived" ? "open" : "archived";
            const { error } = await supabase.from("assessments").update({ status: next }).eq("id", a.id);
            if (error) { toast.error("Couldn't change that."); return; }
            qc.invalidateQueries({ queryKey: ["assessment", a.id] }); qc.invalidateQueries({ queryKey: ["assessments"] });
            toast.success(next === "archived" ? "Archived. Scans will be deleted in 30 days; marks are kept." : "Assessment reopened.");
          }}>{a.status === "archived" ? "Reopen" : "Archive"}</Button>
          <AlertDialog>
            <AlertDialogTrigger asChild><Button size="sm" variant="outline" className="text-destructive">Delete</Button></AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader><AlertDialogTitle>Delete this assessment?</AlertDialogTitle>
                <AlertDialogDescription>All scans, marks and feedback for it are deleted for good.</AlertDialogDescription></AlertDialogHeader>
              <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={async () => {
                  const { error } = await supabase.from("assessments").delete().eq("id", a.id);
                  if (error) { toast.error("Couldn't delete the assessment."); return; }
                  void purge().catch(() => {});
                  qc.invalidateQueries({ queryKey: ["assessments"] });
                  toast.success("Assessment deleted.");
                  void go({ to: "/assessments" });
                }}>Delete</AlertDialogAction></AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>
      {students.length > 0 && <AssessmentTrail stage={stage} onTab={(t) => navigate({ search: { tab: t }, replace: true })} />}
      <NextStep step={assessmentNextStep({ students: students.length, batches, scripts, sorting: batches.some((b) => !!sorting(b.id)) })}
        currentTab={search.tab ?? "scans"} onTab={(t) => navigate({ search: { tab: t }, replace: true })} />
      <Tabs value={search.tab ?? "scans"} onValueChange={(t) => navigate({ search: { tab: t as "scans" | "mark" | "analysis" }, replace: true })}>
        <TabsList className="mb-4">
          <TabsTrigger value="scans">Scans</TabsTrigger>
          <TabsTrigger value="mark">Mark{marking > 0 && <><Loader2 className="ml-1.5 h-3 w-3 animate-spin" aria-hidden /><span className="sr-only">, marking in progress</span></>}</TabsTrigger>
          <TabsTrigger value="analysis">Analysis</TabsTrigger>
        </TabsList>
        <TabsContent value="scans" className="grid gap-6">
          <div onClickCapture={notePrinted} className={cn("rounded-lg", stage === "print" && "glow")}><Printables assessmentId={a.id} title={a.title || paper.title} className={a.classes.name} paper={paper} students={students} questions={questions} pages={paperPages} /></div>
          <TypedAnswers assessmentId={a.id} title={a.title || paper.title} paper={paper} students={students} questions={questions} regions={regions} />
          <section className="grid gap-3">
            <h2 className="text-lg font-medium">Upload scans</h2>
            {emailed.map((b) => <NewScanBanner key={b.id} onProcess={() => process(b)} />)}
            <div className={cn("rounded-lg", stage === "scan" && "glow")}><ScanUpload assessment={a} openBatch={openUpload(batches, (b) => !!sorting(b.id))} onAppended={async (id, paths) => {
              const { data } = await qc.fetchQuery({ ...batchesQuery(assessmentId), staleTime: 0 }).then((d) => ({ data: d }));
              const b = data.find((x) => x.id === id);
              if (b) void process(b, false, paths);
            }} onUploaded={async (id) => {
              const { data } = await qc.fetchQuery({ ...batchesQuery(assessmentId), staleTime: 0 }).then((d) => ({ data: d }));
              const b = data.find((x) => x.id === id);
              if (b) void process(b);
            }} /></div>
            <InboxAddress code={a.inbox_code} />
          </section>
          {batches.map((b) => {
            const pr = sorting(b.id);
            const isOpen = open === b.id || (open === null && b.status === "awaiting_confirmation");
            return (
              <section key={b.id} className={cn("rounded-lg border bg-card p-4", b.status === "awaiting_confirmation" && !pr && "glow")}>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-medium">Upload {new Date(b.created_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</span>
                  <Badge variant={b.status === "error" ? "destructive" : "secondary"}>{STATUS[b.status ?? "received"]}</Badge>
                  <span className="text-sm text-muted-foreground">{b.source === "email" ? `Emailed${b.sender_email ? ` by ${b.sender_email}` : ""} · ` : ""}{ignoresQr(b) ? "QR codes ignored · " : ""}{b.file_paths.length} file{b.file_paths.length === 1 ? "" : "s"}{b.page_count ? ` · ${b.page_count} pages` : ""}</span>
                  <div className="ml-auto flex gap-2">
                    {!pr && b.status !== "awaiting_confirmation" && b.status !== "confirmed" && b.status !== "rejected" && b.file_paths.length > 0 && <Button size="sm" variant="outline" onClick={() => process(b)}>{b.status === "received" ? "Sort pages" : "Continue"}</Button>}
                    {b.status === "awaiting_confirmation" && <Button size="sm" variant="ghost" onClick={() => setOpen(isOpen ? "" : b.id)}>{isOpen ? "Hide" : "Check the split"}</Button>}
                    {!pr && canReprocess(b) && <ConfirmDelete title={REPROCESS_TITLE} body={REPROCESS_BODY} confirmLabel="Re-process" onConfirm={() => void process(b, true)}
                      trigger={<Button size="sm" variant="ghost">Re-process this upload</Button>} />}
                    {!pr && b.status === "awaiting_confirmation" && <Button size="sm" variant="ghost" onClick={() => void reorient(b)}>Turn pages upright</Button>}
                    {!pr && canReprocess(b) && b.source !== "email" && <ConfirmDelete title={ignoresQr(b) ? "Sort again using QR codes?" : "Sort again ignoring QR codes?"}
                      body={ignoresQr(b) ? "Pages are given to students and numbered by their QR codes again. Changes you made on the split check are redone." : "For rescanned or photocopied papers, or papers printed for another test: their QR codes name the wrong student or page. Pages are matched to the question paper by their print instead, and you give them to students on the split check (Sort by name). Changes you made on the split check are redone."}
                      confirmLabel="Sort again" onConfirm={() => void setIgnoreQr(b, !ignoresQr(b))}
                      trigger={<Button size="sm" variant="ghost">{ignoresQr(b) ? "Use QR codes" : "Ignore QR codes"}</Button>} />}
                  </div>
                </div>
                {b.error && <p className="mt-2 text-sm text-destructive">{b.error}</p>}
                {pr && (
                  <div className="mt-3 grid gap-1">
                    <Progress value={pr.total ? 100 : Math.min(95, (pr.done ?? 0) * 3)} />
                    <span className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Sorting: {pr.detail.toLowerCase()}. This runs in your browser, so keep this tab open.</span>
                  </div>
                )}
                {b.status === "awaiting_confirmation" && isOpen && (
                  <div className="mt-4">
                    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading pages…</p>}>
                      <SplitCheck batch={b} assessment={a} paper={paper} students={students} questions={questions} regions={regions} paperPages={paperPages}
                        paid={b.id === batches.find((x) => x.status === "awaiting_confirmation")?.id ? search.paid : undefined}
                        onPaidSeen={() => void navigate({ search: ({ paid: _p, ...rest }) => rest, replace: true })}
                        onStarted={() => void navigate({ search: { tab: "mark" }, replace: true })} />
                    </Suspense>
                  </div>
                )}
              </section>
            );
          })}
        </TabsContent>
        <TabsContent value="mark"><MarkingProgress scripts={scripts} jobs={classJobs} onChanged={refreshMarking} /><FeedbackSettings key={a.id} assessment={a} />{!a.pilot_mode && <div className={cn("rounded-lg", stage === "review" && "glow")}><FlaggedByQuestion assessmentId={a.id} questions={questions} students={students} returning={search.back === "flagged"} onReturned={clearBack} /></div>}<ScriptList assessmentId={a.id} classId={a.class_id} students={students} rigour={a.classes.rigour} board={paper.board ?? "AQA"} maxMarks={paper.total_marks} pagesPerScript={Math.max(1, paperPages.length)} grades={readScale(paper.grade_boundaries)} /></TabsContent>
        <TabsContent value="analysis"><Analysis assessmentId={a.id} feedbackParts={a.feedback_parts} title={a.title || paper.title} className={a.classes.name} rigour={a.classes.rigour} pilotMode={a.pilot_mode} students={students} questions={questions} maxMarks={paper.total_marks} paper={paper} glowFeedback={stage === "feedback"} /></TabsContent>
      </Tabs>
    </>
  );
}
