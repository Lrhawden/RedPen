import { NextStep } from "@/components/NextStep";
import { paperNextStep } from "@/lib/next-step";
import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { DndContext, closestCenter, PointerSensor, KeyboardSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { AlertTriangle, ArrowLeft, CheckCheck, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/AppShell";
import { JobsPanel } from "@/components/JobsPanel";
import { PaperUpload } from "@/components/PaperUpload";
import { DeletePaperButton, PaperFiles } from "@/components/PaperFiles";
import { QuestionCard } from "@/components/QuestionCard";
import { RegionEditor } from "@/components/RegionEditor";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { readinessIssues } from "@/lib/regions";
import { supabase } from "@/integrations/supabase/client";
import { useJobs } from "@/hooks/use-jobs";
import { AnswerKey } from "@/components/AnswerKey";
import { GradeBoundaries } from "@/components/GradeBoundaries";
import { keyIssue, openQueries } from "@/lib/answer-key";
import { guidanceQuery, pagesQuery, paperQuery, questionsQuery, regionsQuery, type Guidance, type Question } from "@/lib/data";
import { enqueuePaperJob, kickWorker } from "@/lib/jobs.functions";
import { readBreakdown, type Breakdown } from "@/lib/feedback-tailoring";
import { PaperLevel, type LevelValues } from "@/components/PaperLevel";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/papers/$paperId")({
  head: () => ({ meta: [{ title: "Paper — RedPen" }, { name: "description", content: "Check the questions and mark scheme." }, { property: "og:title", content: "Paper — RedPen" }, { property: "og:description", content: "Check the questions and mark scheme." }] }),
  loader: async ({ context, params }) => {
    const p = await context.queryClient.ensureQueryData(paperQuery(params.paperId));
    if (!p) throw notFound();
    await Promise.all([
      context.queryClient.ensureQueryData(questionsQuery(params.paperId)),
      context.queryClient.ensureQueryData(guidanceQuery(params.paperId)),
      context.queryClient.ensureQueryData(regionsQuery(params.paperId)),
      context.queryClient.ensureQueryData(pagesQuery(params.paperId)),
    ]);
  },
  notFoundComponent: () => <EmptyState image="notFound" title="Paper not found" body="It may have been deleted." action={<Button asChild variant="outline"><Link to="/papers">Back to papers</Link></Button>} />,
  component: PaperDetail,
});

function PaperDetail() {
  const { paperId } = Route.useParams();
  const qc = useQueryClient();
  const { data: paper } = useSuspenseQuery(paperQuery(paperId));
  const { data: questions } = useSuspenseQuery(questionsQuery(paperId));
  const { data: guidance } = useSuspenseQuery(guidanceQuery(paperId));
  const { data: regions } = useSuspenseQuery(regionsQuery(paperId));
  const { data: pages } = useSuspenseQuery(pagesQuery(paperId));
  const { data: jobs = [] } = useJobs({ paperId });
  const enqueue = useServerFn(enqueuePaperJob);
  const kick = useServerFn(kickWorker);
  const sensors = useSensors(useSensor(PointerSensor), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const gByQ = new Map(guidance.map((g) => [g.question_id, g as Guidance]));
  const total = questions.reduce((n, q) => n + q.max_marks, 0);
  const active = (kind: string) => jobs.some((j) => j.kind === kind && (j.status === "queued" || j.status === "running"));
  const extracting = active("extract_paper");
  const expanding = active("expand_scheme");
  const approved = questions.filter((q) => gByQ.get(q.id)?.approved).length;
  const proposing = active("propose_regions");
  const writing = active("write_breakdown");
  const withBreakdown = questions.filter((q) => readBreakdown(q.breakdown)).length;
  const prevWriting = useRef(writing);
  useEffect(() => {
    if (prevWriting.current && !writing) qc.invalidateQueries({ queryKey: ["questions", paperId] });
    prevWriting.current = writing;
  }, [writing, qc, paperId]);
  const regionCounts = new Map<string, number>();
  for (const r of regions) regionCounts.set(r.question_id, (regionCounts.get(r.question_id) ?? 0) + 1);
  // Mark scheme lines that can be read two ways wait for the teacher's decision (answer-key.ts).
  const keyOpen = openQueries(questions, (id) => gByQ.get(id)?.approved === true).length;
  const blockers = paper ? readinessIssues(paper.layout_mode, questions, regionCounts) : [];
  const issues = [...blockers, ...[keyIssue(keyOpen)].filter((x): x is string => !!x)];
  const ready = issues.length === 0;
  // The paper's next step glows (workflow.ts): the answer key until every question is ticked, then the answer
  // regions if they still stop it being marked ready, then Mark paper ready.
  const [tab, setTab] = useState("key");
  const unchecked = questions.length - approved;
  const paperGlow = !paper || paper.status === "ready" || questions.length === 0 || extracting ? null
    : keyOpen > 0 || unchecked > 0 ? "key" : blockers.length > 0 ? "regions" : "ready";
  const prevProposing = useRef(proposing);
  useEffect(() => {
    if (prevProposing.current && !proposing) qc.invalidateQueries({ queryKey: ["regions", paperId] });
    prevProposing.current = proposing;
  }, [proposing, qc, paperId]);

  if (!paper) return null;

  async function setLayout(mode: string) {
    const { error } = await supabase.from("papers").update({ layout_mode: mode, ...(paper!.status === "ready" ? { status: "draft" } : {}) }).eq("id", paperId);
    if (error) { toast.error("Couldn't update."); return; }
    qc.invalidateQueries({ queryKey: ["paper", paperId] });
  }
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["questions", paperId] });
    qc.invalidateQueries({ queryKey: ["papers"] });
  };

  async function syncTotal(qs: Question[]) {
    const t = qs.reduce((n, q) => n + q.max_marks, 0);
    await supabase.from("papers").update({ total_marks: t }).eq("id", paperId);
    qc.invalidateQueries({ queryKey: ["paper", paperId] });
  }

  async function saveQ(q: Question, patch: Partial<Question>) {
    const { error } = await supabase.from("questions").update(patch).eq("id", q.id);
    if (error) { toast.error(error.code === "23505" ? "Another question already has that number." : "Couldn't save."); refresh(); return; }
    // Editing the paper invalidates "ready"
    if (paper!.status === "ready") await supabase.from("papers").update({ status: "draft" }).eq("id", paperId);
    const next = questions.map((x) => (x.id === q.id ? { ...x, ...patch } : x));
    qc.setQueryData(questionsQuery(paperId).queryKey, next);
    if ("max_marks" in patch) await syncTotal(next);
    refresh();
  }

  async function saveG(questionId: string, patch: Partial<Guidance>) {
    const full = { ...patch, ...(patch.approved !== undefined ? { approved_at: patch.approved ? new Date().toISOString() : null } : {}) };
    const { error } = await supabase.from("scheme_guidance").update(full).eq("question_id", questionId);
    if (error) { toast.error("Couldn't save."); return; }
    qc.invalidateQueries({ queryKey: ["guidance", paperId] });
  }

  // The answer key can be checked before the mark scheme is expanded, so a question may have no guidance row yet.
  async function saveKeyG(q: Question, patch: Partial<Guidance>) {
    if (gByQ.has(q.id)) return saveG(q.id, patch);
    const { error } = await supabase.from("scheme_guidance").insert({ question_id: q.id, teacher_id: paper!.teacher_id, ...patch, ...(patch.approved ? { approved_at: new Date().toISOString() } : {}) });
    if (error) { toast.error("Couldn't save."); return; }
    qc.invalidateQueries({ queryKey: ["guidance", paperId] });
  }

  async function addQ() {
    const last = questions[questions.length - 1];
    let n = questions.length + 1;
    while (questions.some((q) => q.number === String(n))) n++;
    const { error } = await supabase.from("questions").insert({ teacher_id: paper!.teacher_id, paper_id: paperId, number: String(n), order_index: (last?.order_index ?? -1) + 1, max_marks: 1, type: "short" });
    if (error) { toast.error("Couldn't add a question."); return; }
    refresh();
    await syncTotal([...questions, { max_marks: 1 } as Question]);
  }

  async function delQ(q: Question) {
    const { error } = await supabase.from("questions").delete().eq("id", q.id);
    if (error) { toast.error("Couldn't delete."); return; }
    await syncTotal(questions.filter((x) => x.id !== q.id));
    refresh();
  }

  async function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const from = questions.findIndex((q) => q.id === e.active.id);
    const to = questions.findIndex((q) => q.id === e.over!.id);
    const next = arrayMove(questions, from, to).map((q, i) => ({ ...q, order_index: i }));
    qc.setQueryData(questionsQuery(paperId).queryKey, next);
    await Promise.all(next.map((q) => supabase.from("questions").update({ order_index: q.order_index }).eq("id", q.id)));
    refresh();
  }

  async function expand() {
    try {
      await enqueue({ data: { kind: "expand_scheme", paperId } });
      void kick().catch(() => console.warn("Worker will start on the next scheduled check"));
      qc.invalidateQueries({ queryKey: ["jobs", paperId, null] });
    } catch { toast.error("Couldn't start."); }
  }

  // Editing a breakdown changes only what is printed under feedback, so the paper stays ready.
  async function saveBreakdown(q: Question, b: Breakdown) {
    const { error } = await supabase.from("questions").update({ breakdown: b }).eq("id", q.id);
    if (error) { toast.error("Couldn't save."); return; }
    qc.setQueryData(questionsQuery(paperId).queryKey, questions.map((x) => (x.id === q.id ? { ...x, breakdown: b } : x)));
  }

  // The level changes how explanations and extension questions are worded, so breakdowns already written can be written again for it.
  async function saveLevel(v: LevelValues) {
    const { error } = await supabase.from("papers").update(v).eq("id", paperId);
    if (error) { toast.error("Couldn't save the level."); return; }
    qc.invalidateQueries({ queryKey: ["paper", paperId] });
    qc.invalidateQueries({ queryKey: ["papers"] });
    if (withBreakdown > 0) toast.success("Level saved", { description: "The breakdowns already written are for the old level.", action: { label: "Rewrite breakdowns", onClick: () => void writeBreakdowns() } });
    else toast.success("Level saved");
  }

  async function writeBreakdowns() {
    try {
      await enqueue({ data: { kind: "write_breakdown", paperId, payload: { rewrite: withBreakdown > 0 } } });
      void kick().catch(() => console.warn("Worker will start on the next scheduled check"));
      qc.invalidateQueries({ queryKey: ["jobs", paperId, null] });
    } catch { toast.error("Couldn't start."); }
  }

  async function approveAll() {
    // Approving a question settles its answer-key query, so one click must not settle them all unread.
    const waiting = new Set(openQueries(questions, (id) => gByQ.get(id)?.approved === true).map((x) => x.question.id));
    const settled = questions.filter((q) => !waiting.has(q.id));
    const { error } = await supabase.from("scheme_guidance").update({ approved: true, approved_at: new Date().toISOString() }).in("question_id", settled.map((q) => q.id));
    if (error) { toast.error("Couldn't approve."); return; }
    if (settled.length < questions.length) toast.message("Questions that need your decision on the Answer key tab were left unapproved.");
    qc.invalidateQueries({ queryKey: ["guidance", paperId] });
  }

  async function markReady() {
    const { error } = await supabase.from("papers").update({ status: "ready", total_marks: total }).eq("id", paperId);
    if (error) { toast.error("Couldn't update."); return; }
    toast.success("Paper is ready for marking");
    qc.invalidateQueries({ queryKey: ["paper", paperId] });
    qc.invalidateQueries({ queryKey: ["papers"] });
  }

  return (
    <>
      <Link to="/papers" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Papers</Link>
      <PageHeader
        title={paper.title}
        description={[paper.board, paper.layout_mode === "whole_page" ? "No question paper" : null].filter(Boolean).join(" · ")}
        action={
          <div className="flex items-center gap-3">
            <PaperLevel paper={paper} onSave={saveLevel} />
            {questions.length > 0 && <>
              <span className="font-display text-2xl">{total} <span className="text-base text-muted-foreground">marks</span></span>
              {paper.status === "ready" ? <Badge>Ready</Badge> : <Button className={cn(paperGlow === "ready" && "glow")} disabled={!ready} onClick={markReady} title={ready ? undefined : issues.join(". ")}>Mark paper ready</Button>}
            </>}
            <DeletePaperButton paper={paper} />
          </div>
        }
      />
      <JobsPanel paperId={paperId} />
      {(() => { const step = paperNextStep({ questions: questions.length, extracting, status: paper.status, ready, openQueries: keyOpen, blockers, unchecked }); return step && <NextStep step={step} />; })()}
      {paper.stated_total != null && questions.length > 0 && paper.stated_total !== total && (
        <div className="mb-6 flex items-start gap-3 rounded-lg border border-mark bg-mark-soft p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-mark" />
          <p>The paper says it's out of <strong>{paper.stated_total}</strong>, but the questions add up to <strong>{total}</strong>. Check for a missing or merged part.</p>
        </div>
      )}
      {questions.length === 0 ? (
        extracting ? null : <div className="grid gap-4"><PaperUpload paper={paper} /><PaperFiles paper={paper} showReplace={false} /></div>
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="mb-4">
            <TabsTrigger value="key" className={cn(paperGlow === "key" && tab !== "key" && "glow")}>Answer key{keyOpen ? " •" : ""}</TabsTrigger>
            <TabsTrigger value="questions">Questions</TabsTrigger>
            <TabsTrigger value="regions" className={cn(paperGlow === "regions" && tab !== "regions" && "glow")}>Answer regions{paper.layout_mode === "template" && questions.some((q) => !regionCounts.get(q.id)) ? " •" : ""}</TabsTrigger>
            <TabsTrigger value="grades">Grades</TabsTrigger>
            <TabsTrigger value="files">Files</TabsTrigger>
          </TabsList>
          <TabsContent value="key">
            <AnswerKey questions={questions} guidance={gByQ} onSave={saveQ} onGuidance={saveKeyG} />
          </TabsContent>
          <TabsContent value="grades">
            <GradeBoundaries key={paper.id} paper={paper} />
          </TabsContent>
          <TabsContent value="files">
            <PaperFiles paper={paper} showReplace />
          </TabsContent>
          <TabsContent value="regions">
            <RadioGroup value={paper.layout_mode} onValueChange={setLayout} className="mb-4 flex flex-wrap gap-4">
              <div className="flex items-center gap-2"><RadioGroupItem value="template" id="lm-t" disabled={!pages.length} /><Label htmlFor="lm-t">Use answer regions (recommended)</Label></div>
              <div className="flex items-center gap-2"><RadioGroupItem value="whole_page" id="lm-w" /><Label htmlFor="lm-w">Read whole pages (for tests on plain paper)</Label></div>
            </RadioGroup>
            {paper.layout_mode === "template"
              ? <RegionEditor paper={paper} questions={questions} busy={proposing} />
              : <p className="text-sm text-muted-foreground">Each student page will be read in full. Switch to answer regions for printed question papers.</p>}
          </TabsContent>
          <TabsContent value="questions">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-medium">Questions <span className="text-muted-foreground">({questions.length})</span></h2>
            <div className="flex flex-wrap items-center gap-2">
              {guidance.length > 0 && <span className="text-sm text-muted-foreground">{approved}/{questions.length} approved</span>}
              {guidance.length > 0 && approved < questions.length && <Button size="sm" variant="outline" onClick={approveAll}><CheckCheck className="h-4 w-4" />Approve all</Button>}
              <Button size="sm" variant="outline" disabled={writing} onClick={writeBreakdowns} title="The idea, steps, key facts, common mistake, model answer and extension questions for each question, printed on the student sheets. Breakdowns you have edited are kept.">{withBreakdown ? "Rewrite breakdowns" : "Write breakdowns"}</Button>
              <Button size="sm" variant="outline" disabled={expanding} onClick={expand}><Sparkles className="h-4 w-4" />{guidance.length ? "Re-expand mark scheme" : "Expand mark scheme"}</Button>
            </div>
          </div>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={questions.map((q) => q.id)} strategy={verticalListSortingStrategy}>
              <div className="grid gap-3">
                {questions.map((q) => (
                  <QuestionCard key={q.id} q={q} guidance={gByQ.get(q.id)} onSave={(p) => saveQ(q, p)} onDelete={() => delQ(q)} onGuidance={(p) => saveG(q.id, p)} onBreakdown={(b) => saveBreakdown(q, b)} />
                ))}
              </div>
            </SortableContext>
          </DndContext>
          <Button variant="outline" className="mt-4" onClick={addQ}><Plus className="h-4 w-4" />Add question</Button>
          </TabsContent>
        </Tabs>
      )}
    </>
  );
}
