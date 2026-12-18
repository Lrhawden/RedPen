import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { SimilarAnswers } from "@/components/SimilarAnswers";
import { ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Minus, Plus, RefreshCw, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/AppShell";
import { SCRIPT_LABEL } from "@/components/ScriptList";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { supabase } from "@/integrations/supabase/client";
import { assessmentQuery, pagesQuery, paperQuery, profileQuery, questionsQuery, regionsQuery, scriptsQuery, studentsQuery, type Question, type Region } from "@/lib/data";
import { guidanceEntry, hasReaderNote, READER_NOTE_MESSAGE } from "@/lib/answer-similarity";
import { enqueueReadJobs, kickWorker, remarkScript, rewriteFeedback } from "@/lib/jobs.functions";
import { usePayForRemark } from "@/hooks/use-pay-for-remark";
import { withTabWork } from "@/lib/tab-work";
import { useTabTask } from "@/hooks/use-tab-work";
import { recalcScript, scriptReviewQuery, type ReviewAnswer, type ScriptReview } from "@/lib/review";
import { gradeFor, gradeText, readScale } from "@/lib/grades";

export const Route = createFileRoute("/_authenticated/assessments/$assessmentId_/scripts/$scriptId")({
  head: () => ({ meta: [{ title: "Review script — RedPen" }, { name: "description", content: "Check the AI's marks, readings and feedback for one student." }, { property: "og:title", content: "Review script — RedPen" }, { property: "og:description", content: "Check the AI's marks, readings and feedback for one student." }] }),
  loader: async ({ context, params }) => {
    const a = await context.queryClient.ensureQueryData(assessmentQuery(params.assessmentId));
    if (!a) throw notFound();
    const [r] = await Promise.all([
      context.queryClient.ensureQueryData(scriptReviewQuery(params.scriptId)),
      context.queryClient.ensureQueryData(studentsQuery(a.class_id)),
      context.queryClient.ensureQueryData(questionsQuery(a.paper_id)),
      context.queryClient.ensureQueryData(regionsQuery(a.paper_id)),
      context.queryClient.ensureQueryData(scriptsQuery(a.id)),
      context.queryClient.ensureQueryData(profileQuery),
    ]);
    if (!r.script || r.script.assessment_id !== a.id) throw notFound();
  },
  validateSearch: (s: Record<string, unknown>): { q?: string; from?: "flagged" } => ({
    ...(typeof s["q"] === "string" ? { q: s["q"] } : {}),
    ...(s["from"] === "flagged" ? { from: "flagged" as const } : {}),
  }),
  notFoundComponent: () => <EmptyState image="notFound" title="Script not found" body="It may have been deleted." action={<Button asChild variant="outline"><Link to="/assessments">Back to assessments</Link></Button>} />,
  component: ReviewPage,
});

const READING: Record<string, string> = { agree: "Both readers agree", single: "1 reader", unclear: "Unclear bits", differ: "Readers disagree", illegible: "Hard to read", not_found: "Answer not found", blank_auto: "auto: blank", teacher: "Corrected by you", typed: "Typed by the student", pending: "Not read yet" };
const AGREEMENT: Record<string, string> = { unanimous: "All agreed", majority: "2 of 3 agreed", refereed: "Refereed", single: "1 marker" };
const VERDICT: Record<string, string> = { correct: "Correct", partial: "Partly correct", incorrect: "Incorrect", unattempted: "Not attempted", unsure: "Unsure" };
const verdictClass = (v: string | null) => v === "correct" ? "bg-primary/10 text-primary" : v === "incorrect" || v === "unattempted" ? "bg-destructive/10 text-destructive" : "bg-mark-soft text-foreground";
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

function ReviewPage() {
  const { assessmentId, scriptId } = Route.useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: a } = useSuspenseQuery(assessmentQuery(assessmentId));
  const { data: review } = useSuspenseQuery(scriptReviewQuery(scriptId));
  const { data: students } = useSuspenseQuery(studentsQuery(a!.class_id));
  const { data: questions } = useSuspenseQuery(questionsQuery(a!.paper_id));
  const { data: regions } = useSuspenseQuery(regionsQuery(a!.paper_id));
  const { data: scripts } = useSuspenseQuery(scriptsQuery(assessmentId));
  const { data: profile } = useSuspenseQuery(profileQuery);
  const remark = useServerFn(remarkScript);
  const payForRemark = usePayForRemark();
  const rewrite = useServerFn(rewriteFeedback);
  const kick = useServerFn(kickWorker);
  const enqueue = useServerFn(enqueueReadJobs);
  const { data: paper } = useQuery(paperQuery(a!.paper_id));
  const { data: paperPages } = useQuery(pagesQuery(a!.paper_id));
  const turnTask = useTabTask(`turn:${scriptId}`);
  const rigour = a!.classes!.rigour;
  const script = review.script!;
  const student = students.find((s) => s.id === script.student_id);

  // Live status while the script is being re-marked.
  useQuery({ ...scriptReviewQuery(scriptId), refetchInterval: (q) => (["marked", "reviewed", "error"].includes(q.state.data?.script?.status ?? "") ? false : 5000) });

  const ordered = useMemo(() => questions.map((q) => ({ q, ans: review.answers.find((x) => x.question_id === q.id) })).filter((x): x is { q: Question; ans: ReviewAnswer } => !!x.ans), [questions, review.answers]);
  const [initialCheck] = useState(() => new Set(ordered.filter((x) => x.ans.needs_review).map((x) => x.ans.id)));
  const { q: jumpTo, from } = Route.useSearch();
  const fromFlagged = from === "flagged";
  const pilot = a!.pilot_mode;
  const [filter, setFilter] = useState<"check" | "all">(initialCheck.size && !jumpTo && !pilot ? "check" : "all");
  const list = filter === "check" ? ordered.filter((x) => initialCheck.has(x.ans.id)) : ordered;
  const [idx, setIdx] = useState(() => Math.max(0, jumpTo ? ordered.findIndex((x) => x.q.number === jumpTo) : 0));
  const cur = list[Math.min(idx, list.length - 1)];

  const invalidate = () => { qc.invalidateQueries({ queryKey: ["script_review", scriptId] }); qc.invalidateQueries({ queryKey: ["scripts", assessmentId] }); qc.invalidateQueries({ queryKey: ["flagged_answers", assessmentId] }); };
  // Opened from "Check flagged answers by question": the answer that brought the teacher here, and the way back.
  const flaggedTarget = fromFlagged ? ordered.find((x) => x.q.number === jumpTo) : undefined;
  const backToFlagged = () => void navigate({ to: "/assessments/$assessmentId", params: { assessmentId }, search: { tab: "mark", back: "flagged" } });
  async function saveAnswer(id: string, patch: Partial<ReviewAnswer>, recalc = false) {
    const { passes: _p, ...clean } = patch as ReviewAnswer;
    qc.setQueryData<ScriptReview>(["script_review", scriptId], (d) => d && { ...d, answers: d.answers.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
    const { error } = await supabase.from("answers").update(clean).eq("id", id);
    if (error) { toast.error("Couldn't save that change."); invalidate(); return; }
    if (recalc) await recalcScript(scriptId, rigour);
    invalidate();
  }
  // The last mark the teacher set here, so other students who wrote the same can be offered it too.
  const [lastSet, setLastSet] = useState<{ answerId: string; marks: number } | null>(null);
  const setMark = (x: { q: Question; ans: ReviewAnswer }, n: number) => {
    const v = Math.max(0, Math.min(x.q.max_marks, n));
    if (!pilot) setLastSet({ answerId: x.ans.id, marks: v });
    if (pilot) void saveAnswer(x.ans.id, { pilot_marks: v });
    // On a teacher-marked script the mark is always the teacher's, even where it matches the AI's.
    else void saveAnswer(x.ans.id, { teacher_marks: v === x.ans.marks && x.ans.teacher_marks_status == null ? null : v }, true);
  };

  const step = (d: number) => setIdx((i) => Math.max(0, Math.min(list.length - 1, i + d)));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || !cur) return;
      if (e.key === "j" || e.key === "J") { e.preventDefault(); step(1); }
      else if (e.key === "k" || e.key === "K") { e.preventDefault(); step(-1); }
      else if (/^[0-9]$/.test(e.key)) { e.preventDefault(); setMark(cur, Number(e.key)); }
      else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); step(1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const nextScript = () => [...scripts].filter((s) => s.id !== scriptId && s.status === "marked").sort((x, y) => (y.needs_review_count ?? 0) - (x.needs_review_count ?? 0))[0];
  async function markReviewed() {
    await recalcScript(scriptId, rigour);
    const { error } = await supabase.from("scripts").update({ status: "reviewed", reviewed_at: new Date().toISOString() }).eq("id", scriptId);
    if (error) { toast.error("Couldn't mark it as reviewed."); return; }
    invalidate();
    toast.success("Script reviewed.");
    if (fromFlagged) { backToFlagged(); return; }
    const n = nextScript();
    if (n) void navigate({ to: "/assessments/$assessmentId/scripts/$scriptId", params: { assessmentId, scriptId: n.id } });
    else void navigate({ to: "/assessments/$assessmentId", params: { assessmentId }, search: { tab: "mark" } });
  }
  async function remarkThis() {
    try { await remark({ data: { scriptId, mode: "keep_transcriptions" } }); void kick().catch(() => {}); invalidate(); toast.success("Re-marking from your corrected readings."); }
    catch (e) { if (!payForRemark(e, assessmentId, [script.student_id])) toast.error(e instanceof Error ? e.message : "Couldn't re-mark."); }
  }

  /** A page that came through upside down: turned, then this student's paper is read and marked again (turn-script-page.browser.ts). */
  async function turnPage(batchPageId: string) {
    if (!paper || !paperPages || turnTask) return;
    try {
      await withTabWork(`turn:${scriptId}`, "Turning a page and reading the paper again", async (task) => {
        const { turnPageAndReadAgain } = await import("@/lib/turn-script-page.browser");
        await turnPageAndReadAgain({ assessment: a!, paper, questions, regions, paperPages, scriptId, batchPageId, enqueue: (jobs) => enqueue({ data: { assessmentId, jobs, reason: "turn" } }), onProgress: (m) => task.report(m.replace(/…$/, "")) });
      }, "Turning…");
      void kick().catch(() => {});
      invalidate();
      toast.success("Page turned. This paper is being read and marked again; the page updates when it's done.", { duration: 8000 });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't turn the page."); }
  }

  const busy = !!turnTask || !["marked", "reviewed", "error"].includes(script.status ?? "");
  const edited = review.answers.some((x) => x.reading_status === "teacher");

  return (
    <div className="pb-24">
      <Link to="/assessments/$assessmentId" params={{ assessmentId }} search={fromFlagged ? { tab: "mark", back: "flagged" } : { tab: "mark" }} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />{fromFlagged ? "Back to flagged answers" : a!.title || a!.papers!.title}</Link>
      <div className="mb-4 flex flex-wrap items-end gap-x-6 gap-y-2">
        <h1 className="font-display text-3xl">{student ? `${student.first_name} ${student.last_name}` : "Unknown student"}</h1>
        {!pilot && <span className="tabular-nums">{script.total_marks ?? 0} / {a!.papers!.total_marks}</span>}
        {!pilot && (() => { const g = gradeFor(readScale(a!.papers!.grade_boundaries), script.total_marks ?? 0, a!.papers!.total_marks); return g != null && <Badge variant="outline">{gradeText(g)}</Badge>; })()}
        {pilot && <Badge>Pilot mode: AI marks hidden</Badge>}
        {!pilot && rigour !== "exam" && <span className="text-sm text-muted-foreground tabular-nums">Exam standard {script.exam_total ?? 0}</span>}
        <Badge variant="secondary">{SCRIPT_LABEL[script.status ?? "pending"]}</Badge>
      </div>

      {flaggedTarget && (() => {
        const t = flaggedTarget;
        const done = t.ans.teacher_marks != null || lastSet?.answerId === t.ans.id;
        const onIt = cur?.ans.id === t.ans.id;
        return (
          <div className={`sticky top-2 z-30 mb-4 flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm shadow-paper ${done ? "border-primary bg-primary/10" : "border-mark bg-mark-soft"}`}>
            <span>{done
              ? <>Question {t.q.number} settled at {lastSet?.answerId === t.ans.id ? lastSet.marks : t.ans.teacher_marks} / {t.q.max_marks}.</>
              : <>Flagged: question {t.q.number}. Set the mark below, then go back to the list.</>}</span>
            {!onIt && <Button size="sm" variant="outline" onClick={() => { const i = list.findIndex((x) => x.ans.id === t.ans.id); if (i >= 0) setIdx(i); else { setFilter("all"); setIdx(ordered.indexOf(t)); } }}>Show question {t.q.number}</Button>}
            <Button size="sm" variant={done ? "default" : "outline"} className="ml-auto" onClick={backToFlagged}><ArrowLeft className="h-4 w-4" />Back to flagged answers</Button>
          </div>
        );
      })()}
      {busy && <p className="mb-4 rounded-md border bg-muted p-3 text-sm">This script is being marked again. The page will update when it's done.</p>}
      {edited && !busy && (
        <div className="sticky top-2 z-20 mb-4 flex flex-wrap items-center gap-3 rounded-md border border-mark bg-mark-soft p-3 text-sm shadow-paper">
          <span>You've corrected some readings.</span>
          <Button size="sm" className="ml-auto" onClick={remarkThis}><RefreshCw className="h-4 w-4" />Re-mark from corrected readings</Button>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        {!pilot && <ToggleGroup type="single" value={filter} onValueChange={(v) => { if (v) { setFilter(v as "check" | "all"); setIdx(0); } }} variant="outline" size="sm">
          <ToggleGroupItem value="check">Needs checking ({initialCheck.size})</ToggleGroupItem>
          <ToggleGroupItem value="all">All ({ordered.length})</ToggleGroupItem>
        </ToggleGroup>}
        <span className="hidden text-xs text-muted-foreground md:inline">J / K next and previous · 0–9 sets the mark · Enter confirms</span>
      </div>

      {!pilot && list.length > 0 && (
        <div className="mb-4 flex gap-1 overflow-x-auto pb-1">
          {list.map((x, i) => (
            <button key={x.ans.id} onClick={() => setIdx(i)} className={`shrink-0 rounded-md border px-2 py-1 text-xs tabular-nums ${cur?.ans.id === x.ans.id ? "border-primary bg-primary text-primary-foreground" : x.ans.needs_review && x.ans.teacher_marks == null ? "border-mark bg-mark-soft" : "bg-card"}`}>
              {x.q.number}
            </button>
          ))}
        </div>
      )}

      {cur ? (
        <AnswerCard key={cur.ans.id} item={cur} review={review} regions={regions.filter((r) => r.question_id === cur.q.id)} isAdmin={profile.is_admin} pilot={pilot}
          scripts={scripts} scriptId={scriptId} teacherId={script.teacher_id} studentName={student ? student.first_name : "this student"}
          onTurnPage={paper && paperPages && !busy && !pilot ? turnPage : undefined}
          onSave={saveAnswer} onMark={(n) => setMark(cur, n)}
          onPrev={idx > 0 ? () => step(-1) : undefined} onNext={idx < list.length - 1 ? () => step(1) : undefined} />
      ) : (
        <EmptyState image="done" title="Nothing needs checking" body="Switch to All to look through every answer." />
      )}
      {cur && lastSet?.answerId === cur.ans.id && <div className="mt-3"><SimilarAnswers answerId={lastSet.answerId} marks={lastSet.marks} maxMarks={cur.q.max_marks} /></div>}

      {!pilot && <OverallFeedback review={review} scriptId={scriptId} teacherId={script.teacher_id} onRewrite={async () => {
        try { await rewrite({ data: { scriptId } }); void kick().catch(() => {}); invalidate(); toast.success("Rewriting feedback."); }
        catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't rewrite feedback."); }
      }} disabled={busy} />}

      <div className="mt-8 flex justify-end">
        <Button size="lg" onClick={markReviewed} disabled={busy}><Check className="h-4 w-4" />Mark script as reviewed</Button>
      </div>
    </div>
  );
}

interface CardProps {
  item: { q: Question; ans: ReviewAnswer }; review: ScriptReview; regions: Region[]; isAdmin: boolean; pilot: boolean;
  scripts: { id: string; status: string | null; assessment_id: string; student_id: string | null }[]; scriptId: string; teacherId: string; studentName: string;
  onTurnPage: ((batchPageId: string) => void) | undefined;
  onSave: (id: string, patch: Partial<ReviewAnswer>, recalc?: boolean) => Promise<void>; onMark: (n: number) => void;
  onPrev: (() => void) | undefined; onNext: (() => void) | undefined;
}

function AnswerCard({ item: { q, ans }, review, regions, isAdmin, pilot, scripts, scriptId, teacherId, studentName, onTurnPage, onSave, onMark, onPrev, onNext }: CardProps) {
  const qc = useQueryClient();
  const remark = useServerFn(remarkScript);
  const payForRemark = usePayForRemark();
  const kick = useServerFn(kickWorker);
  const [text, setText] = useState(ans.transcription);
  const [fb, setFb] = useState(ans.feedback);
  const [kw, setKw] = useState(ans.keyword);
  const [zoom, setZoom] = useState(false);
  const [full, setFull] = useState(false);
  const [added, setAdded] = useState<null | "accept" | "reject">(null);
  const [confirm, setConfirm] = useState(false);
  const [turnAsk, setTurnAsk] = useState(false);
  const crops = review.crops.filter((c) => c.question_id === q.id);
  const effective = ans.teacher_marks ?? ans.marks ?? 0;
  const fromPaper = ans.teacher_marks_status != null;
  const exam = fromPaper && ans.teacher_marks != null ? effective : Math.min(ans.exam_marks ?? 0, effective);
  const unreviewed = scripts.filter((s) => s.id !== scriptId && s.status === "marked");

  async function saveText(t: string, alt?: string) {
    if (t === ans.transcription && alt === undefined) return;
    await onSave(ans.id, { transcription: t, transcription_edited: true, reading_status: "teacher", reading_flags: [], ...(alt !== undefined ? { alt_transcription: alt } : {}) });
  }
  /**
   * Saves the teacher's mark for this wording to the mark scheme guidance. One button, driven by the
   * mark already set, so a refused answer cannot be saved as accepted and part marks keep their number.
   */
  async function addGuidance() {
    if (ans.teacher_marks == null) return;
    if (hasReaderNote(ans.transcription)) { toast.message(READER_NOTE_MESSAGE); return; }
    const entry = guidanceEntry(ans.transcription, ans.teacher_marks, q.max_marks);
    if (!entry) { toast.error("There's no wording to add."); return; }
    const { data: g } = await supabase.from("scheme_guidance").select("accept, reject").eq("question_id", q.id).maybeSingle();
    const listNow = (entry.list === "accept" ? g?.accept : g?.reject) ?? [];
    const next = listNow.includes(entry.text) ? listNow : [...listNow, entry.text];
    const { error } = await supabase.from("scheme_guidance").upsert({ question_id: q.id, teacher_id: teacherId, ...(entry.list === "accept" ? { accept: next } : { reject: next }), approved: true, approved_at: new Date().toISOString() }, { onConflict: "question_id" });
    if (error) { toast.error("Couldn't update the mark scheme guidance."); return; }
    qc.invalidateQueries({ queryKey: ["guidance"] });
    setAdded(entry.list);
    toast.success(ans.teacher_marks >= q.max_marks ? "Saved: answers worded like this get full marks." : ans.teacher_marks <= 0 ? "Saved: answers worded like this get no marks." : `Saved: answers worded like this get ${ans.teacher_marks} of ${q.max_marks}.`);
  }
  async function reopenAutoBlank() {
    await onSave(ans.id, { reading_status: "unclear", marks: null, exam_marks: null, verdict: "unsure", reason: "Auto-blank reopened for AI marking.", agreement: null, review_reasons: ["auto-blank reopened"], needs_review: true }, true);
    try {
      await remark({ data: { scriptId, mode: "keep_transcriptions" } });
      void kick().catch(() => {});
      toast.success("Answer reopened and queued for AI marking.");
    } catch (e) { const self = scripts.find((x) => x.id === scriptId); if (!self || !payForRemark(e, self.assessment_id, [self.student_id])) toast.error("Couldn't re-mark this answer."); }
  }
  async function remarkOthers() {
    setConfirm(false);
    let ok = 0;
    let unpaid: unknown = null;
    const needPay: (string | null)[] = [];
    for (const s of unreviewed) { try { await remark({ data: { scriptId: s.id, mode: "keep_transcriptions" } }); ok++; } catch (e) { unpaid = e; needPay.push(s.student_id); } }
    if (unpaid && unreviewed[0]) payForRemark(unpaid, unreviewed[0].assessment_id, needPay);
    void kick().catch(() => {});
    qc.invalidateQueries({ queryKey: ["scripts"] });
    toast.success(`Re-marking ${ok} script${ok === 1 ? "" : "s"}.`);
  }

  const page = crops[0] ? review.pages.find((p) => p.template_page_number === crops[0]!.page_number) : undefined;
  const pageRegions = regions.filter((r) => r.page_number === crops[0]?.page_number);

  return (
    <article className="grid gap-6 rounded-lg border bg-card p-4 md:grid-cols-2 md:p-6">
      <div className="grid content-start gap-3">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-2xl">Question {q.number}</h2>
          <span className="text-sm text-muted-foreground">{q.max_marks} mark{q.max_marks === 1 ? "" : "s"}</span>
        </div>
        {q.question_text && <p className="line-clamp-4 text-sm text-muted-foreground">{q.question_text}</p>}
        {page?.url && (
          <div className="flex flex-wrap items-center gap-2"><Switch id="full" checked={full} onCheckedChange={setFull} /><Label htmlFor="full" className="text-sm">Show full page</Label>
            {onTurnPage && page.batch_page_id && <Button size="sm" variant="ghost" className="ml-auto h-7 text-xs" onClick={() => setTurnAsk(true)}><RotateCw className="h-3.5 w-3.5" />Page upside down?</Button>}
          </div>
        )}
        <AlertDialog open={turnAsk} onOpenChange={setTurnAsk}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Turn this page the right way up?</AlertDialogTitle>
              <AlertDialogDescription>The answer boxes were cut from the page as it was scanned, so after turning it {studentName}'s whole paper is read and marked again. That takes a few minutes and costs about the same as marking one paper. Any readings or marks you've changed on this paper are replaced. Keep this tab open until the page has been turned.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => { setTurnAsk(false); if (page?.batch_page_id) onTurnPage?.(page.batch_page_id); }}>Turn and read again</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        {full && page?.url ? (
          <button className="relative block w-full overflow-hidden rounded-md border" onClick={() => setZoom(true)}>
            <img src={page.url} alt={`Page with question ${q.number}`} className="w-full" />
            {pageRegions.map((r) => <span key={r.id} className="absolute border-2 border-mark bg-mark/10" style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }} />)}
          </button>
        ) : crops.length ? (
          crops.map((c) => c.url && (
            <button key={c.id} onClick={() => setZoom(true)} className="block overflow-hidden rounded-md border bg-background"><img src={c.url} alt={`Answer to question ${q.number}`} className="w-full" loading="lazy" /></button>
          ))
        ) : <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">No answer image for this question.</p>}
        <Dialog open={zoom} onOpenChange={setZoom}>
          <DialogContent className="max-h-[95vh] max-w-4xl overflow-auto">
            <DialogTitle>Question {q.number}</DialogTitle>
            {full && page?.url ? <img src={page.url} alt={`Full page with question ${q.number}`} className="w-full" /> : crops.map((c) => c.url && <img key={c.id} src={c.url} alt={`Answer to question ${q.number}, enlarged`} className="w-full" />)}
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid content-start gap-4">
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-2"><Label htmlFor="wrote">What the student wrote</Label><Badge variant="outline">{READING[ans.reading_status] ?? ans.reading_status}</Badge>{ans.reading_flags.map((f) => <Badge key={f} variant="outline" className="border-mark">{f}</Badge>)}</div>
          <Textarea id="wrote" value={text} onChange={(e) => setText(e.target.value)} onBlur={() => void saveText(text)} rows={Math.min(10, Math.max(3, text.split("\n").length + 1))} className="font-[family-name:var(--font-hand)] text-lg leading-snug" />
          {ans.alt_transcription && ans.alt_transcription !== ans.transcription && (
            <div className="flex flex-wrap items-start gap-2 rounded-md bg-muted p-2 text-sm">
              <span className="text-muted-foreground">Other reader:</span>
              <span className="flex-1 whitespace-pre-wrap font-[family-name:var(--font-hand)] text-base">{ans.alt_transcription}</span>
              <Button size="sm" variant="outline" onClick={() => { const old = ans.transcription; setText(ans.alt_transcription); void saveText(ans.alt_transcription, old); }}>Use this</Button>
            </div>
          )}
        </div>

        {pilot ? (
          <div className="grid gap-1.5 sm:max-w-xs">
            <Label htmlFor="pilot-mark">Your mark (out of {q.max_marks})</Label>
            <Input key={`${ans.id}-${ans.pilot_marks}`} id="pilot-mark" type="number" min={0} max={q.max_marks} defaultValue={ans.pilot_marks ?? ""} onBlur={(e) => {
              const raw = e.target.value.trim();
              const v = raw === "" ? null : Math.max(0, Math.min(q.max_marks, Math.round(Number(raw))));
              if (raw !== "" && !Number.isFinite(v)) return;
              if (v !== ans.pilot_marks) void onSave(ans.id, { pilot_marks: v });
            }} />
          </div>
        ) : (<>
        <div className="flex flex-wrap items-center gap-2">
          {ans.verdict && <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${verdictClass(ans.verdict)}`}>{VERDICT[ans.verdict]}</span>}
          {ans.agreement && <Badge variant="secondary">{AGREEMENT[ans.agreement]}</Badge>}
          {ans.review_reasons.map((r) => <Badge key={r} variant="outline" className="border-mark">{r}</Badge>)}
        </div>
        {ans.reason && <p className="text-sm">{ans.reason}</p>}
        {ans.reading_status === "blank_auto" && <div className="flex flex-wrap items-center gap-2 rounded-md border p-3 text-sm"><Badge variant="secondary">auto: blank</Badge><span>No new ink was found.</span><Button size="sm" variant="outline" onClick={reopenAutoBlank}>Reopen and re-mark</Button></div>}

        <div className="grid gap-1">
          <div className="flex items-center gap-3">
            <Button size="icon" variant="outline" aria-label="One mark fewer" onClick={() => onMark(effective - 1)} disabled={effective <= 0}><Minus className="h-4 w-4" /></Button>
            <span className="min-w-16 text-center font-display text-3xl tabular-nums">{effective}<span className="text-lg text-muted-foreground"> / {q.max_marks}</span></span>
            <Button size="icon" variant="outline" aria-label="One mark more" onClick={() => onMark(effective + 1)} disabled={effective >= q.max_marks}><Plus className="h-4 w-4" /></Button>
          </div>
          {fromPaper ? <TeacherMarkNote ans={ans} onConfirm={() => onMark(effective)} /> : ans.teacher_marks != null && <span className="text-sm text-muted-foreground">AI gave {ans.marks ?? 0}</span>}
          {exam !== effective && <span className="text-sm text-muted-foreground">Exam standard: {exam} / {q.max_marks}</span>}
        </div>

        {!fromPaper && ans.teacher_marks != null && ans.transcription.trim() && !hasReaderNote(ans.transcription) && (
          <div className="grid gap-2 rounded-md border border-dashed p-3">
            {!added ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => void addGuidance()}>Mark this wording {ans.teacher_marks} / {q.max_marks} from now on</Button>
                <span className="text-sm text-muted-foreground">Saves your mark for this wording to the mark scheme guidance.</span>
              </div>
            ) : unreviewed.length > 0 ? (
              <Button size="sm" onClick={() => setConfirm(true)}><RefreshCw className="h-4 w-4" />Re-mark unreviewed scripts with this change</Button>
            ) : <span className="text-sm text-muted-foreground">Saved to the mark scheme guidance.</span>}
          </div>
        )}
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Re-mark {unreviewed.length} unreviewed script{unreviewed.length === 1 ? "" : "s"}?</AlertDialogTitle>
              <AlertDialogDescription>Handwriting readings and any marks you've set on those scripts are kept. Reviewed scripts aren't touched.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={remarkOthers}>Re-mark</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {ans.passes.filter((p) => p.pass_type !== "read").length > 0 && (
          <Collapsible>
            <CollapsibleTrigger className="flex items-center gap-1 text-sm font-medium"><ChevronDown className="h-4 w-4" />Markers</CollapsibleTrigger>
            <CollapsibleContent className="mt-2 grid gap-2">
              {ans.passes.filter((p) => p.pass_type !== "read").map((p) => (
                <div key={p.id} className="rounded-md bg-muted p-2 text-sm">
                  <div className="flex flex-wrap gap-x-3 font-medium"><span>{p.role}</span><span className="tabular-nums">{p.marks ?? 0} marks</span><span className="tabular-nums text-muted-foreground">exam {p.exam_marks ?? 0}</span>{isAdmin && <span className="text-xs text-muted-foreground">{p.model}</span>}</div>
                  {p.reason && <p className="mt-1 text-muted-foreground">{p.reason}</p>}
                </div>
              ))}
            </CollapsibleContent>
          </Collapsible>
        )}

        {q.mark_scheme.trim() && (
          <Collapsible defaultOpen>
            <CollapsibleTrigger className="flex items-center gap-1 text-sm font-medium"><ChevronDown className="h-4 w-4" />Mark scheme</CollapsibleTrigger>
            <CollapsibleContent className="mt-2">
              <div className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md border bg-background p-2 text-sm">{q.mark_scheme}</div>
            </CollapsibleContent>
          </Collapsible>
        )}

        <div className="grid gap-2">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="fb">Feedback</Label>
            <label className="flex items-center gap-2 text-sm text-muted-foreground" title="Questions chosen for feedback also get the paper's breakdown printed under them. Rewrite feedback chooses again from the assessment's settings.">
              Chosen for feedback<Switch checked={ans.feedback_selected} onCheckedChange={(v) => void onSave(ans.id, { feedback_selected: v })} />
            </label>
          </div>
          <Textarea id="fb" value={fb} onChange={(e) => setFb(e.target.value)} onBlur={() => fb !== ans.feedback && void onSave(ans.id, { feedback: fb })} rows={3} />
          <Label htmlFor="kw">Key word</Label>
          <Input id="kw" value={kw} onChange={(e) => setKw(e.target.value)} onBlur={() => kw !== ans.keyword && void onSave(ans.id, { keyword: kw })} />
        </div>

        </>)}
        <div className="flex justify-between">
          <Button variant="ghost" size="sm" onClick={onPrev} disabled={!onPrev}><ChevronLeft className="h-4 w-4" />Previous</Button>
          <Button variant="ghost" size="sm" onClick={onNext} disabled={!onNext}>Next<ChevronRight className="h-4 w-4" /></Button>
        </div>
      </div>
    </article>
  );
}

function OverallFeedback({ review, scriptId, teacherId, onRewrite, disabled }: { review: ScriptReview; scriptId: string; teacherId: string; onRewrite: () => void; disabled: boolean }) {
  const qc = useQueryClient();
  const [www, setWww] = useState(review.feedback?.www ?? "");
  const [ebi, setEbi] = useState(review.feedback?.ebi ?? "");
  useEffect(() => { setWww(review.feedback?.www ?? ""); setEbi(review.feedback?.ebi ?? ""); }, [review.feedback?.www, review.feedback?.ebi]);
  const save = async () => {
    if (www === (review.feedback?.www ?? "") && ebi === (review.feedback?.ebi ?? "")) return;
    const { error } = await supabase.from("script_feedback").upsert({ script_id: scriptId, teacher_id: teacherId, www, ebi });
    if (error) toast.error("Couldn't save the feedback.");
    else qc.invalidateQueries({ queryKey: ["script_review", scriptId] });
  };
  return (
    <section className="mt-8 grid gap-4 rounded-lg border bg-card p-4 md:grid-cols-2 md:p-6">
      <div className="grid gap-2"><Label htmlFor="www">What went well</Label><Textarea id="www" value={www} onChange={(e) => setWww(e.target.value)} onBlur={save} rows={4} /></div>
      <div className="grid gap-2"><Label htmlFor="ebi">Even better if</Label><Textarea id="ebi" value={ebi} onChange={(e) => setEbi(e.target.value)} onBlur={save} rows={4} /></div>
      <div className="md:col-span-2"><Button variant="outline" size="sm" onClick={onRewrite} disabled={disabled}><RefreshCw className="h-4 w-4" />Rewrite feedback</Button></div>
    </section>
  );
}

/** What was read off a teacher-marked page for this answer. A correction here teaches the reader the teacher's style. */
function TeacherMarkNote({ ans, onConfirm }: { ans: ReviewAnswer; onConfirm: () => void }) {
  const seen = ans.teacher_marks_seen.trim();
  const ai = <>AI's own mark: {ans.marks ?? "not yet"}.</>;
  if (ans.teacher_marks_status === "read") {
    const changed = ans.teacher_marks !== ans.teacher_marks_read;
    return <span className="text-sm text-muted-foreground">{changed ? `Read from your page as ${ans.teacher_marks_read ?? "no mark"}; you changed it.` : "Your mark, read from the page."}{seen && ` Seen: ${seen}.`} {ai}</span>;
  }
  if (ans.teacher_marks != null) return <span className="text-sm text-muted-foreground">Your mark, set here.{seen && ` Seen on the page: ${seen}.`} {ai}</span>;
  return <span className="text-sm text-mark">{ans.teacher_marks_status === "unsure" ? "We couldn't read your mark for this question" : "No mark from you was found for this question"}{seen && ` (seen: ${seen})`}. Set it with the buttons, or <button type="button" className="underline" onClick={onConfirm}>keep {ans.marks ?? 0}</button>; your choice is remembered for next time. {ai}</span>;
}
