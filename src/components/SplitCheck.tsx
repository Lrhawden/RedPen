import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { DndContext, closestCenter, PointerSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, horizontalListSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Loader2, MoreHorizontal, ZoomIn } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { NameSort } from "@/components/NameSort";
import { batchPagesQuery, profileQuery, type Assessment, type Batch, type Paper, type PaperPage, type Question, type Region, type Student } from "@/lib/data";
import { looseNumbers, pageCountMessage, splitIssues } from "@/lib/scan-analysis";
import { enqueueReadJobs, kickWorker, budgetStatus } from "@/lib/jobs.functions";
import { estimateClassSet } from "@/lib/cost-estimate";
import { billingQuote, confirmPayment, startCheckout, type Quote } from "@/lib/billing.functions";
import { formatPence, PAGE_PENCE, PAYMENT_NEEDED } from "@/lib/billing";
import { isExtendedAnswer } from "@/lib/question-depth";
import { budgetLevel } from "@/lib/budget";
import type { StampCorner } from "@/lib/stamp";
import type { BatchPage } from "@/lib/data";
import { combinePages } from "@/lib/upload-group";
import { useTabTask } from "@/hooks/use-tab-work";
import { Progress } from "@/components/ui/progress";
import { startTabWork, withTabWork } from "@/lib/tab-work";

 type Page = Awaited<ReturnType<ReturnType<typeof batchPagesQuery>["queryFn"] & {}>>[number];
const ANSWER = new Set(["personalised", "answer"]);

interface Props {
  batch: Batch; assessment: Assessment; paper: Paper; students: Student[]; questions: Question[]; regions: Region[]; paperPages: PaperPage[];
  /** Called once the scripts are queued for reading and marking. */ onStarted?: () => void;
  /** Stripe Checkout's return: a session id once paid, or "cancelled". */ paid?: string | undefined;
  /** Called once the return from Stripe has been dealt with, to take it out of the address. */ onPaidSeen?: () => void;
}

export function SplitCheck({ batch, assessment, paper, students, questions, regions, paperPages, onStarted, paid, onPaidSeen }: Props) {
  const qc = useQueryClient();
  const { data } = useSuspenseQuery(batchPagesQuery(batch.id));
  const [pages, setPages] = useState<Page[]>(data);
  useEffect(() => setPages(data), [data]);
  const [zoom, setZoom] = useState<Page | null>(null);
  // Confirming, and splitting or cleaning a page, run in this tab and are kept outside this component (tab-work.ts):
  // it is taken off the screen when the teacher looks at the Mark tab, and must find its work still running when it
  // comes back, not offer a live Confirm button. Only the quick cost check is this component's own.
  const [checking, setChecking] = useState<string | null>(null);
  const confirmTask = useTabTask(`confirm:${assessment.id}`);
  const pageTask = useTabTask(`page:${batch.id}`);
  const busy = checking ?? (confirmTask ? `Confirming: ${confirmTask.detail.toLowerCase()}` : null) ?? pageTask?.detail ?? null;
  const setBusy = setChecking;
  const [assignAll, setAssignAll] = useState("");
  const [reopenBlankKeys, setReopenBlankKeys] = useState<Set<string>>(new Set());
  const { data: profile } = useSuspenseQuery(profileQuery);
  const [byName, setByName] = useState(true);
  const enqueue = useServerFn(enqueueReadJobs);
  const kick = useServerFn(kickWorker);
  const getBudget = useServerFn(budgetStatus);
  // Pages are never sent to the AI to be put in order: a page may carry a student's name (anonymity.ts). The teacher drags them.
  const sorting: string | null = null;
  // Students who already have pages from an earlier upload: the teacher adds these pages to theirs, or replaces them.
  const [earlier, setEarlier] = useState<Map<string, BatchPage[]> | null>(null);
  const [costCheck, setCostCheck] = useState<{ estimate: ReturnType<typeof estimateClassSet>; monthly: { spent: number; limit: number | null }; quote: Quote } | null>(null);
  const getQuote = useServerFn(billingQuote);
  const checkout = useServerFn(startCheckout);
  const confirmPaid = useServerFn(confirmPayment);
  const [paying, setPaying] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }));
  const expected = paper.layout_mode === "template" ? paperPages.length || null : null;
  // Only a page with somewhere to write an answer can be missing: not the cover, the paper's own blank pages or a booklet's padding.
  const needed = useMemo(() => (paper.layout_mode === "template" ? new Set(regions.map((r) => r.page_number)) : undefined), [paper.layout_mode, regions]);
  const name = (id: string | null) => { const s = students.find((x) => x.id === id); return s ? `${s.first_name} ${s.last_name}` : "Unknown"; };

  const groups = useMemo(() => {
    const m = new Map<string, Page[]>();
    for (const p of pages) if (p.student_id && p.kind && ANSWER.has(p.kind)) m.set(p.student_id, [...(m.get(p.student_id) ?? []), p]);
    for (const l of m.values()) l.sort((a, b) => (a.template_page_number ?? 1e9) - (b.template_page_number ?? 1e9) || a.page_index - b.page_index);
    return m;
  }, [pages]);
  // A page numbered twice or an unsplit spread must be put right. A missing page only warns: the teacher may have
  // left it out on purpose, and its questions come back as "answer not found" rather than as 0.
  const { blockers, warnings } = useMemo(() => {
    const out: string[] = [], warnings: string[] = [];
    for (const [sid, list] of groups) {
      const iss = splitIssues(list.map((p) => p.template_page_number), expected, needed);
      if (iss.duplicates.length) out.push(`${name(sid)}: page ${iss.duplicates.join(", ")} appears twice`);
      if (iss.missing.length) warnings.push(`${name(sid)}: missing page ${iss.missing.join(", ")}`);
      else if (iss.countMismatch && expected != null) warnings.push(`${name(sid)}: ${pageCountMessage(expected, list.length)}`);
    }
    // Only a page that will be read has to be split: a cover, a blank or an extra page is set aside as it is.
    if (pages.some((p) => p.flags.includes("possible_spread") && (!p.kind || ANSWER.has(p.kind) || p.kind === "unassigned"))) out.push("Split each landscape two-page spread into left and right pages.");
    if (pages.some((p) => p.flags.includes("cleanup_failed"))) out.push("Clean up each flagged photo so the whole A4 page is visible.");
    return { blockers: out, warnings };
  }, [groups, pages, expected, needed]);
  const unassigned = pages.filter((p) => p.kind === "unassigned");
  // Blank pages nobody has claimed are part of the pile, in scan order: a paper's own blank pages come
  // through the scanner too, and cutting the pile into papers without them put every later paper a page out.
  const loosePile = pages.filter((p) => p.kind === "unassigned" || (p.kind === "blank" && !p.student_id)).sort((a, b) => a.page_index - b.page_index);
  // A student's blank pages are shown with the rest of their paper, in their place, not in one pile for the whole class.
  const blanksOf = (sid: string) => pages.filter((p) => p.kind === "blank" && p.student_id === sid).sort((a, b) => (a.template_page_number ?? 1e9) - (b.template_page_number ?? 1e9) || a.page_index - b.page_index);
  const setAside = pages.filter((p) => p.kind === "extra" || p.kind === "cover" || (p.kind === "blank" && !(p.student_id && groups.has(p.student_id))));
  const missing = students.filter((s) => !groups.has(s.id));

  async function patch(ids: string[], values: Partial<Page>[] | Partial<Page>) {
    const list = Array.isArray(values) ? values : ids.map(() => values);
    setPages((ps) => ps.map((p) => { const i = ids.indexOf(p.id); return i < 0 ? p : { ...p, ...list[i] }; }));
    const res = await Promise.all(ids.map((id, i) => supabase.from("batch_pages").update(list[i] as never).eq("id", id)));
    if (res.some((r) => r.error)) { toast.error("Couldn't save the change."); qc.invalidateQueries({ queryKey: ["batch_pages", batch.id] }); }
  }
  /** Moving a page clears what sorting said about where it belonged, but not that nobody could tell which way up it is. */
  const keptFlags = (p: Page) => p.flags.filter((f) => f === "orientation_unsure");
  const nextNumber = (sid: string) => Math.max(0, ...(groups.get(sid) ?? []).map((p) => p.template_page_number ?? 0)) + 1;
  /** Gives a run of loose pages to one student in scan order, blank pages kept in their place (looseNumbers). */
  async function assignRun(run: Page[], sid: string) {
    const start = nextNumber(sid);
    const info = (p: Page) => p.qr_payload as { match?: number | null } | null;
    // The page's kind, not the scan's blank check: a page the teacher put back as not blank, then unassigned,
    // still carries qr_payload.blank, and filing it as blank again would leave its answers unread.
    const isBlank = (p: Page) => p.kind === "blank";
    // A student who already has pages is being added to, so the run is not a whole paper on its own.
    const numbers = looseNumbers(run.map(isBlank), run.map((p) => info(p)?.match ?? null), start === 1 ? expected : null, start, needed?.size ? { answerPages: needed } : undefined);
    await patch(run.map((p) => p.id), run.map((p, i) => ({ student_id: sid, kind: isBlank(p) ? "blank" : "answer", template_page_number: numbers[i]!, flags: keptFlags(p) })));
  }
  // A page taken for blank that goes back to its own student returns to its place in the paper, not to the end.
  const moveTo = (p: Page, sid: string) => patch([p.id], { student_id: sid, kind: p.kind === "personalised" ? "personalised" : "answer", template_page_number: p.kind === "blank" && p.student_id === sid && p.template_page_number != null ? p.template_page_number : nextNumber(sid), flags: keptFlags(p) });

  /**
   * Removes a scanned page from the upload for good. Its image goes at the next clean-up, which leaves it
   * alone if the page has been put back, so Undo only has to restore the row.
   */
  async function deletePage(p: Page) {
    const key = ["batch_pages", batch.id];
    setPages((ps) => ps.filter((x) => x.id !== p.id));
    const { error } = await supabase.from("batch_pages").delete().eq("id", p.id);
    // Read the pages again either way, so the saved list no longer holds the deleted page.
    void qc.invalidateQueries({ queryKey: key });
    if (error) { toast.error("Couldn't delete the page."); return; }
    toast.success("Page deleted.", { action: { label: "Undo", onClick: () => {
      const row: Partial<Page> = { ...p };
      delete row.url; delete row.thumbUrl;
      void supabase.from("batch_pages").insert(row as never).then(({ error: back }) => {
        if (back) toast.error("Couldn't put the page back. Re-process this upload to get it back.");
        return qc.invalidateQueries({ queryKey: key });
      });
    } } });
  }

  function onDragEnd(sid: string, e: DragEndEvent) {
    const list = groups.get(sid)!;
    if (!e.over || e.active.id === e.over.id) return;
    const next = arrayMove(list, list.findIndex((p) => p.id === e.active.id), list.findIndex((p) => p.id === e.over!.id));
    void patch(next.map((p) => p.id), next.map((_, i) => ({ template_page_number: i + 1 })));
  }

  async function recover(p: Page, action: "split" | "cleanup" | "turn" | "left" | "right") {
    if (busy) return;
    const words = { split: ["Splitting a page", "Splitting…", "Split into left and right pages."], cleanup: ["Cleaning up a page", "Cleaning up…", "Page cleaned up."], turn: ["Turning a page", "Turning…", "Page turned upside down."], left: ["Turning a page", "Turning…", "Page turned left."], right: ["Turning a page", "Turning…", "Page turned right."] }[action];
    try {
      await withTabWork(`page:${batch.id}`, words[0]!, async () => {
        const m = await import("@/lib/page-cleanup.browser");
        if (action === "split") await m.splitBatchPage(p);
        else if (action !== "cleanup") await m.turnBatchPage(p, undefined, { byHand: true, deg: action === "left" ? 270 : action === "right" ? 90 : 180 });
        else await m.cleanUpBatchPage(p, paper.stamp_corner as StampCorner);
        await qc.invalidateQueries({ queryKey: ["batch_pages", batch.id] });
      }, words[1]!);
      toast.success(words[2]!);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't fix this page."); }
  }

  async function confirm() {
    if (blockers.length) { toast.error(blockers[0]); return; }
    if (paper.layout_mode === "template" && !regions.length) { toast.error("The paper has no answer regions."); return; }
    setBusy("Estimating…");
    try {
      const [{ data: history, error }, monthly, quote] = await Promise.all([
        supabase.from("ai_calls").select("kind, role, input_tokens, output_tokens").eq("teacher_id", assessment.teacher_id).eq("ok", true).order("created_at", { ascending: false }).limit(2000),
        getBudget(),
        getQuote({ data: { assessmentId: assessment.id, papers: papersOf(pages) } }),
      ]);
      if (error) throw error;
      const pageTotal = [...groups.values()].reduce((n, list) => n + list.length, 0);
      const estimate = estimateClassSet({ scripts: groups.size, pagesPerScript: groups.size ? pageTotal / groups.size : 1, questionsPerScript: questions.length, extendedQuestions: questions.filter(isExtendedAnswer).length, history: (history ?? []).filter((h): h is { kind: string; role: string; input_tokens: number | null; output_tokens: number | null } => !!h.kind && !!h.role) });
      setCostCheck({ estimate, monthly, quote });
    } catch { toast.error("Couldn't work out the cost of marking."); }
    finally { setBusy(null); }
  }

  /** Each student's pages that will be read, as the server is asked to price them (billing.functions.ts). */
  function papersOf(list: BatchPage[]) {
    const m = new Map<string, number>();
    for (const p of list) if (p.student_id && p.kind && ANSWER.has(p.kind)) m.set(p.student_id, (m.get(p.student_id) ?? 0) + 1);
    return [...m].map(([studentId, n]) => ({ studentId, pages: n }));
  }

  /** Sends the teacher to Stripe Checkout. Marking starts when they come back paid (the paid prop). */
  async function pay() {
    setPaying(true);
    try {
      const { url } = await checkout({ data: { assessmentId: assessment.id, papers: papersOf(pages) } });
      if (url) { window.location.assign(url); return; }
      // Already covered (paid in another tab): carry straight on.
      setCostCheck(null);
      void startMarking();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't start the payment."); }
    setPaying(false);
  }

  // Back from Stripe: check the payment with Stripe, then start marking. Runs once per return.
  const paidSeen = useRef<string | null>(null);
  useEffect(() => {
    if (!paid || paidSeen.current === paid) return;
    paidSeen.current = paid;
    onPaidSeen?.();
    if (paid === "cancelled") { toast("Payment cancelled. Nothing was charged, and the papers are here when you are ready."); return; }
    void (async () => {
      try {
        const r = await confirmPaid({ data: { sessionId: paid } });
        if (!r.paid) { toast.error("Stripe hasn't confirmed the payment yet. Press Confirm and start marking again in a minute."); return; }
        toast.success("Payment received. Starting the marking now.");
        await startMarking();
      } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't check the payment."); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paid]);

  /** Pages from other uploads already in these students' scripts, by student. */
  async function pagesFromEarlierUploads(): Promise<Map<string, BatchPage[]>> {
    const ids = [...groups.keys()];
    const out = new Map<string, BatchPage[]>();
    if (!ids.length) return out;
    const { data, error } = await supabase.from("script_pages").select("scripts!inner(student_id, assessment_id), batch_pages!inner(*)")
      .eq("scripts.assessment_id", assessment.id).in("scripts.student_id", ids).neq("batch_pages.batch_id", batch.id);
    if (error) throw new Error("Couldn't check for earlier uploads.");
    for (const row of data ?? []) {
      const sid = (row.scripts as unknown as { student_id: string }).student_id;
      const page = row.batch_pages as unknown as BatchPage;
      out.set(sid, [...(out.get(sid) ?? []), page]);
    }
    return out;
  }

  /**
   * Confirms the split. A student who already has pages from an earlier upload is asked about first:
   * "add" keeps their earlier pages and adds these (a page scanned again replaces its earlier copy), and
   * "replace" makes these pages their whole paper (a rescan). Either way that student's paper is read and
   * marked again.
   */
  async function startMarking(choice?: "add" | "replace") {
    if (confirmTask) return;
    const task = startTabWork(`confirm:${assessment.id}`, "Confirming the split", "Starting");
    // "Preparing script 3 of 22…" from the confirmation becomes a count the bar can show.
    const report = (message: string) => { const n = /(\d+) of (\d+)/.exec(message); task.report(message.replace(/…$/, ""), n ? Number(n[1]) - 1 : null, n ? Number(n[2]) : null); };
    try {
      let list: BatchPage[] = pages;
      if (!choice) {
        const found = await pagesFromEarlierUploads();
        if (found.size) { setEarlier(found); return; }
      } else if (choice === "add" && earlier) {
        list = [...pages.filter((p) => !p.student_id || !earlier.has(p.student_id))];
        for (const [sid, before] of earlier) list.push(...combinePages(before, pages.filter((p) => p.student_id === sid)));
      }
      setEarlier(null);
      // Pages added from an earlier upload change the bill: ask again before anything is changed.
      const quote = await getQuote({ data: { assessmentId: assessment.id, papers: papersOf(list) } });
      if (quote.mode === "pay") {
        setCostCheck((old) => old ? { ...old, quote } : { estimate: { credits: 0, historicalRoles: 0, totalRoles: 0 }, monthly: { spent: 0, limit: null }, quote });
        return;
      }
      const { confirmSplit } = await import("@/lib/split-confirm.browser");
      const r = await confirmSplit({ assessment, paper, batch, pages: list, questions, regions, paperPages, reopenBlankKeys, enqueue: (jobs) => enqueue({ data: { assessmentId: assessment.id, jobs } }), onProgress: report });
      void kick().catch(() => console.warn("Worker will start on the next scheduled check"));
      toast.success(`${r.scripts} paper${r.scripts === 1 ? " is" : "s are"} now being read and marked. That runs on the server, so you can close this tab. Progress is on the Mark tab.`, { duration: 10000 });
      qc.invalidateQueries({ queryKey: ["batches", assessment.id] });
      qc.invalidateQueries({ queryKey: ["scripts", assessment.id] });
      onStarted?.();
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      toast.error(message === PAYMENT_NEEDED ? "These pages need paying for first. Press Confirm and start marking to see the bill." : message || "Couldn't start marking.");
    }
    finally { task.end(); }
  }

  const thumb = (p: Page, sid: string | null) => <Thumb key={p.id} p={p} sid={sid} students={students} onZoom={() => setZoom(p)} onNumber={(n) => patch([p.id], { template_page_number: n })}
    onMove={(s) => moveTo(p, s)} onKind={(k) => patch([p.id], { kind: k, ...(k === "unassigned" ? { student_id: null, template_page_number: null } : k === "blank" ? {} : { template_page_number: null }) })}
    onSplit={() => recover(p, "split")} onCleanup={() => recover(p, "cleanup")} onTurn={(how) => recover(p, how)} onDelete={() => void deletePage(p)} />;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{groups.size} student{groups.size === 1 ? "" : "s"} · {pages.length} pages. Check each row and the answer crops, then confirm.</p>
        <Button onClick={confirm} disabled={!!busy || !!sorting || groups.size === 0 || blockers.length > 0}>{busy || sorting ? <><Loader2 className="h-4 w-4 animate-spin" />{busy ?? "Putting pages in order…"}</> : "Confirm and start marking"}</Button>
      </div>

      {confirmTask && <div role="status" className="grid gap-2 rounded-lg border bg-accent p-4 text-sm">
        <p className="flex items-center gap-2 font-medium"><Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />Confirming the split: {confirmTask.detail.toLowerCase()}</p>
        {confirmTask.total != null && confirmTask.total > 0 && <Progress value={Math.round(((confirmTask.done ?? 0) / confirmTask.total) * 100)} aria-label="Papers prepared" />}
        <p className="text-muted-foreground">This part runs in your browser: each paper's answers are cut out and uploaded. <strong className="font-medium text-foreground">Keep this tab open until it finishes.</strong> After that, reading and marking run on the server and you can close the tab.</p>
      </div>}

      {blockers.length > 0 && <div role="alert" className="rounded-lg border border-destructive bg-destructive/10 p-4 text-sm">
        <h3 className="mb-2 font-medium">Resolve these page problems before marking</h3>
        <ul className="list-disc space-y-1 pl-5">{blockers.map((x) => <li key={x}>{x}</li>)}</ul>
      </div>}

      {warnings.length > 0 && <div role="status" className="rounded-lg border border-mark bg-mark-soft p-4 text-sm">
        <h3 className="mb-2 font-medium">Some papers do not have every page</h3>
        <p className="mb-2 text-muted-foreground">You can still start marking. A question on a page that was not scanned is shown as "answer not found" for you to mark, not given 0.</p>
        <ul className="list-disc space-y-1 pl-5">{warnings.map((x) => <li key={x}>{x}</li>)}</ul>
      </div>}

      {unassigned.length > 0 && (
        <div className="rounded-lg border border-mark bg-mark-soft p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h3 className="font-medium">Unassigned ({unassigned.length})</h3>
            <div className="ml-auto flex items-center gap-2">
              <Select value={assignAll} onValueChange={setAssignAll}><SelectTrigger className="h-8 w-48"><SelectValue placeholder="Assign all to…" /></SelectTrigger>
                <SelectContent>{students.map((s) => <SelectItem key={s.id} value={s.id}>{s.first_name} {s.last_name}</SelectItem>)}</SelectContent></Select>
              <Button size="sm" disabled={!assignAll} onClick={async () => {
                await assignRun(loosePile, assignAll);
              }}>Assign</Button>
            </div>
          </div>
          {unassigned.length > 1 && (
            <div className="mb-3 flex gap-2 text-sm">
              <Button size="sm" variant={byName ? "default" : "outline"} onClick={() => setByName(true)}>Sort by name</Button>
              <Button size="sm" variant={byName ? "outline" : "default"} onClick={() => setByName(false)}>Page by page</Button>
            </div>
          )}
          {byName && unassigned.length > 1
            ? <NameSort pages={loosePile} students={students} assignedIds={new Set(groups.keys())} paperPageCount={expected} classId={assessment.class_id} assessmentId={assessment.id}
                onZoom={setZoom}
                onAssign={assignRun} />
            : <div className="flex flex-wrap gap-3">{unassigned.map((p) => thumb(p, null))}</div>}
        </div>
      )}

      {[...groups.entries()].sort((a, b) => name(a[0]).localeCompare(name(b[0]))).map(([sid, list]) => {
        const iss = splitIssues(list.map((p) => p.template_page_number), expected, needed);
        const blanks = blanksOf(sid);
        return (
          <div key={sid} className="rounded-lg border bg-card p-4">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <h3 className="font-medium">{name(sid)}</h3>
              <span className="text-sm text-muted-foreground">{list.length} page{list.length === 1 ? "" : "s"}</span>
              {iss.countMismatch && expected != null && <Badge variant="outline">{pageCountMessage(expected, list.length)}</Badge>}
              {iss.duplicates.length > 0 && <Badge variant="destructive">Page {iss.duplicates.join(", ")} twice</Badge>}
              {iss.missing.length > 0 && <Badge variant="outline">Missing {iss.missing.join(", ")}</Badge>}
            </div>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => onDragEnd(sid, e)}>
              <SortableContext items={list.map((p) => p.id)} strategy={horizontalListSortingStrategy}>
                <div className="flex flex-wrap gap-3">{list.map((p) => thumb(p, sid))}</div>
              </SortableContext>
            </DndContext>
            {blanks.length > 0 && (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm text-muted-foreground">{blanks.length} blank page{blanks.length === 1 ? "" : "s"} in this paper</summary>
                <p className="mt-2 text-xs text-muted-foreground">Blank pages are not read. If one of these has writing on it, open its menu and choose "Not blank: put it back".</p>
                <div className="mt-2 flex flex-wrap gap-3">{blanks.map((p) => thumb(p, sid))}</div>
              </details>
            )}
            {paper.layout_mode === "template" && <CropPreview studentId={sid} pages={list} questions={questions} regions={regions} paper={paper} paperPages={paperPages} markedByTeacher={assessment.marked_by_teacher} reopened={reopenBlankKeys} onReopen={(key) => setReopenBlankKeys((old) => new Set(old).add(key))} />}
          </div>
        );
      })}

      {pages.some((p) => p.flags.includes("printed_for_other_assessment")) && <p className="text-sm text-muted-foreground">Some sheets were printed for another assessment of this class, so they have been given to the student named on them. Check they are this test.</p>}
      {pages.some((p) => p.flags.includes("other_assessment")) && <p className="text-sm text-destructive">Some sheets are for students who are not in this class. They are in Unassigned.</p>}

      {missing.length > 0 && (
        <div className="rounded-lg border bg-card p-4 text-sm">
          <h3 className="mb-2 font-medium">No scan found</h3>
          <p className="text-muted-foreground">{missing.map((s) => `${s.first_name} ${s.last_name}`).join(", ")}</p>
        </div>
      )}

      {setAside.length > 0 && (
        <details className="rounded-lg border bg-card p-4">
          <summary className="cursor-pointer text-sm font-medium">Cover sheets, blank and extra pages ({setAside.length})</summary>
          <div className="mt-3 flex flex-wrap gap-3">{setAside.map((p) => thumb(p, p.student_id))}</div>
        </details>
      )}

      <Dialog open={!!earlier} onOpenChange={(o) => !o && setEarlier(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-medium">Pages from an earlier upload</DialogTitle>
            <DialogDescription>
              {earlier && `${[...earlier.keys()].map(name).join(", ")} already ${earlier.size === 1 ? "has" : "have"} pages from an earlier upload.`}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 text-sm">
            <p><strong className="font-medium">Add these pages</strong> when the paper was split across scans: the earlier pages are kept, and a page scanned again replaces its earlier copy.</p>
            <p><strong className="font-medium">Replace</strong> when the whole paper was scanned again: only these pages are used.</p>
            <p className="text-muted-foreground">Either way, {earlier?.size === 1 ? "this paper is" : "these papers are"} read and marked again, and marks you set by hand on {earlier?.size === 1 ? "it" : "them"} are cleared.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEarlier(null)}>Back</Button>
            <Button variant="outline" disabled={!!busy} onClick={() => void startMarking("replace")}>Replace</Button>
            <Button disabled={!!busy} onClick={() => void startMarking("add")}>Add these pages</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!costCheck} onOpenChange={(o) => !o && setCostCheck(null)}>
        <DialogContent>
          {costCheck && costCheck.quote.mode !== "free" ? <>
            <DialogHeader><DialogTitle>{costCheck.quote.mode === "pay" ? "Pay and mark" : "Start marking"}</DialogTitle><DialogDescription>{groups.size} paper{groups.size === 1 ? "" : "s"} · {costCheck.quote.bill.newPages + costCheck.quote.bill.remarkPages} page{costCheck.quote.bill.newPages + costCheck.quote.bill.remarkPages === 1 ? "" : "s"} to read</DialogDescription></DialogHeader>
            <BillSummary quote={costCheck.quote} />
            {warnings.length > 0 && <p role="alert" className="rounded-md border border-mark bg-mark-soft p-3 text-sm">{warnings.length} paper{warnings.length === 1 ? " does" : "s do"} not have every page. Questions on a page that was not scanned will be shown as "answer not found".</p>}
            <DialogFooter>
              <Button variant="outline" onClick={() => setCostCheck(null)}>Back</Button>
              {costCheck.quote.mode === "pay"
                ? <Button disabled={paying || !!busy} onClick={() => void pay()}>{paying ? <><Loader2 className="h-4 w-4 animate-spin" />Opening payment…</> : `Pay ${formatPence(costCheck.quote.bill.amountPence)} and mark`}</Button>
                : <Button disabled={!!busy} onClick={() => { setCostCheck(null); void startMarking(); }}>Confirm and start marking</Button>}
            </DialogFooter>
          </> : <>
          <DialogHeader><DialogTitle>Confirm estimated marking cost</DialogTitle><DialogDescription>{groups.size} script{groups.size === 1 ? "" : "s"}</DialogDescription></DialogHeader>
          {costCheck && <div className="grid gap-3 text-sm">
            <p className="font-display text-3xl">About US${costCheck.estimate.credits.toFixed(3)}</p>
            <p className="text-muted-foreground">A planning estimate from page and question counts. {costCheck.estimate.historicalRoles} of {costCheck.estimate.totalRoles} roles use your real previous call averages; the rest use conservative defaults. Actual retries and disputes vary.</p>
            <p>US${costCheck.monthly.spent.toFixed(3)} estimated AI spend already this month{costCheck.monthly.limit == null ? "; no monthly limit set." : ` of US$${costCheck.monthly.limit}.`}</p>
            {warnings.length > 0 && <p role="alert" className="rounded-md border border-mark bg-mark-soft p-3">{warnings.length} paper{warnings.length === 1 ? " does" : "s do"} not have every page. Questions on a page that was not scanned will be shown as "answer not found".</p>}
            {budgetLevel(costCheck.monthly.spent, costCheck.monthly.limit, costCheck.estimate.credits) === "warning" && <p role="alert" className="rounded-md border border-mark bg-mark-soft p-3">This class set may take you above 80% of your monthly limit.</p>}
            {budgetLevel(costCheck.monthly.spent, costCheck.monthly.limit, costCheck.estimate.credits) === "stopped" && <p role="alert" className="rounded-md border border-destructive bg-destructive/10 p-3">This estimate would reach your monthly limit. Raise the limit in Settings before starting.</p>}
          </div>}
          <DialogFooter><Button variant="outline" onClick={() => setCostCheck(null)}>Back</Button><Button disabled={!!busy || !costCheck || budgetLevel(costCheck.monthly.spent, costCheck.monthly.limit, costCheck.estimate.credits) === "stopped"} onClick={() => { setCostCheck(null); void startMarking(); }}>Confirm and start marking</Button></DialogFooter>
          </>}
        </DialogContent>
      </Dialog>

      <Dialog open={!!zoom} onOpenChange={(o) => !o && setZoom(null)}>
        <DialogContent className="max-h-[95vh] max-w-4xl overflow-auto">
          <DialogTitle className="sr-only">Scanned page</DialogTitle>
          {zoom?.url && <img src={zoom.url} alt={`Scanned page ${zoom.page_index + 1}`} className="w-full" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The bill for confirming a class set, in plain words. */
export function BillSummary({ quote }: { quote: Exclude<Quote, { mode: "free" }> }) {
  const b = quote.bill;
  const pagesPence = b.amountPence - b.setupFeePence;
  return <div className="grid gap-2 text-sm">
    <p className="font-display text-3xl">{quote.mode === "pay" ? formatPence(b.amountPence) : "Nothing to pay"}</p>
    <ul className="grid gap-1 text-muted-foreground">
      {b.newPages > 0 && <li>{b.newPages} page{b.newPages === 1 ? "" : "s"} to mark at {PAGE_PENCE}p a page</li>}
      {b.freeRemarks > 0 && <li>{b.freeRemarks} paper{b.freeRemarks === 1 ? "" : "s"} marked again free (you have a few free re-marks for each class)</li>}
      {b.remarkPages > 0 && <li>{b.remarkPages} page{b.remarkPages === 1 ? "" : "s"} marked again at {PAGE_PENCE}p a page</li>}
      {b.pagesCovered > 0 && <li>{b.pagesCovered} page{b.pagesCovered === 1 ? " is" : "s are"} already paid for</li>}
      {quote.mode === "pay" && <li>{b.pagesDue} page{b.pagesDue === 1 ? "" : "s"}: {formatPence(pagesPence)}{b.minimumApplied ? " (the smallest payment is £2; pages left over cover later re-marks of this class)" : ""}</li>}
      {b.setupFeePence > 0 && <li>New paper set-up, once only: {formatPence(b.setupFeePence)}</li>}
    </ul>
    {quote.mode === "pay" && <p>You pay by card, Google Pay or Apple Pay on a secure Stripe page. Marking starts as soon as the payment goes through.</p>}
  </div>;
}

function CropPreview({ studentId, pages, questions, regions, paper, paperPages, reopened, onReopen, markedByTeacher }: { studentId: string; pages: Page[]; questions: Question[]; regions: Region[]; paper: Paper; paperPages: PaperPage[]; reopened: Set<string>; onReopen: (key: string) => void; markedByTeacher: boolean }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<import("@/lib/answer-crops.browser").CropPreview[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoading(true); setError("");
    import("@/lib/answer-crops.browser").then((m) => m.previewAnswerCrops({ pages, questions, regions, paper, paperPages, markedByTeacher })).then((crops) => {
      if (live) setItems(crops); else crops.forEach((c) => URL.revokeObjectURL(c.url));
    }).catch((e) => { if (live) setError(e instanceof Error ? e.message : "Couldn't preview crops"); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; setItems((old) => { old.forEach((c) => URL.revokeObjectURL(c.url)); return []; }); };
  }, [open, pages, questions, regions, paper, paperPages, markedByTeacher]);
  return <details className="mt-4 border-t pt-3" onToggle={(e) => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer text-sm font-medium">Answer crops labelled by question</summary>
    {open && <div className="mt-3">
      {loading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Preparing answer crops…</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{items.map((c) => <figure key={`${c.questionId}-${c.regionIndex}`} className="rounded border p-2">
        <img src={c.url} alt={`Question ${c.number} answer crop`} className="h-32 w-full bg-background object-contain" loading="lazy" />
        <figcaption className="mt-1 flex flex-wrap items-center gap-1 text-xs"><span>Question {c.number} · page {c.pageNumber}</span>{c.flags.filter((f) => f !== "auto_blank").map((f) => <Badge key={f} variant="destructive">{f === "mostly_background" ? "Mostly background" : "Wrong page"}</Badge>)}{c.flags.includes("auto_blank") && (reopened.has(`${studentId}:${c.questionId}`)
          ? <Button size="sm" variant="ghost" className="h-6 px-1 text-xs" disabled>Will be read</Button>
          : <><Badge variant="secondary">auto: blank</Badge><Button size="sm" variant="ghost" className="h-6 px-1 text-xs" onClick={() => onReopen(`${studentId}:${c.questionId}`)}>Treat as answered</Button></>)}</figcaption>
      </figure>)}</div>
      {!loading && !items.length && !error && <p className="text-sm text-muted-foreground">No crops can be made until the missing pages are assigned.</p>}
    </div>}
  </details>;
}

function Thumb({ p, sid, students, onZoom, onNumber, onMove, onKind, onSplit, onCleanup, onTurn, onDelete }: {
  p: Page; sid: string | null; students: Student[]; onZoom: () => void; onNumber: (n: number) => void; onMove: (sid: string) => void; onKind: (k: string) => void; onSplit: () => void; onCleanup: () => void; onTurn: (how: "turn" | "left" | "right") => void; onDelete: () => void;
}) {
  const sortable = useSortable({ id: p.id, disabled: !sid || !p.kind || !ANSWER.has(p.kind) });
  const [num, setNum] = useState(String(p.template_page_number ?? ""));
  useEffect(() => setNum(String(p.template_page_number ?? "")), [p.template_page_number]);
  const label = p.kind === "cover" ? "Cover" : p.kind === "blank" ? (p.template_page_number != null ? `Blank · p${p.template_page_number}` : "Blank") : p.kind === "extra" ? "Extra" : null;
  const flag = p.flags.includes("other_assessment") ? "Not this class" : p.flags.includes("unknown_student") ? "Unknown student" : p.flags.includes("possible_spread") ? "Two-page spread" : p.flags.includes("cleanup_failed") ? "Clean-up needed" : null;
  const askTurn = !flag && p.flags.includes("orientation_unsure");
  return (
    <div ref={sortable.setNodeRef} style={{ transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition }} className="w-28">
      <div className="relative overflow-hidden rounded border bg-muted touch-none" {...sortable.attributes} {...sortable.listeners}>
        {p.thumbUrl ? <img src={p.thumbUrl} alt={`Scan page ${p.page_index + 1}`} className="block aspect-[1/1.414] w-full object-cover object-top" loading="lazy" draggable={false} /> : <div className="aspect-[1/1.414]" />}
        <button className="absolute right-1 top-1 rounded bg-background/90 p-1" aria-label="Zoom" onPointerDown={(e) => e.stopPropagation()} onClick={onZoom}><ZoomIn className="h-3.5 w-3.5" /></button>
        {flag && <span className="absolute bottom-1 left-1 rounded bg-destructive px-1 text-[10px] text-destructive-foreground">{flag}</span>}
        {askTurn && <span className="absolute bottom-1 left-1 rounded bg-mark px-1 text-[10px] text-white" title="No QR code, print or lettering said which way up this page is. If it is upside down or on its side, use Turn upside down on its menu.">Check which way up</span>}
        {!flag && !askTurn && p.flags.includes("printed_for_other_assessment") && <span className="absolute bottom-1 left-1 rounded bg-background/90 px-1 text-[10px]" title="Printed for another assessment of this class">Earlier print</span>}
      </div>
      <div className="mt-1 flex items-center gap-1">
        {label ? <span className="flex-1 text-xs text-muted-foreground">{label}</span> : (
          <Input aria-label="Page number" className="h-7 flex-1 px-1 text-xs" inputMode="numeric" value={num} disabled={!sid} placeholder="p"
            onChange={(e) => setNum(e.target.value)} onBlur={() => { const n = parseInt(num, 10); if (n >= 1 && n !== p.template_page_number) onNumber(n); else setNum(String(p.template_page_number ?? "")); }} />
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Page options"><MoreHorizontal className="h-3.5 w-3.5" /></Button></DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-80 overflow-y-auto">
            {p.flags.includes("possible_spread") && <DropdownMenuItem onClick={onSplit}>Split into two pages</DropdownMenuItem>}
            {(p.flags.includes("cleanup_failed") || p.flags.includes("possible_spread")) && <DropdownMenuItem onClick={onCleanup}>Clean up page</DropdownMenuItem>}
            {p.image_path && <>
              <DropdownMenuItem onClick={() => onTurn("right")}>Turn right</DropdownMenuItem>
              <DropdownMenuItem onClick={() => onTurn("left")}>Turn left</DropdownMenuItem>
              <DropdownMenuItem onClick={() => onTurn("turn")}>Turn upside down</DropdownMenuItem>
            </>}
            {p.kind === "blank" && sid && <><DropdownMenuItem onClick={() => onMove(sid)}>Not blank: put it back</DropdownMenuItem><DropdownMenuSeparator /></>}
            <DropdownMenuLabel>Move to</DropdownMenuLabel>
            {students.filter((s) => s.id !== sid || !p.kind || !ANSWER.has(p.kind)).map((s) => <DropdownMenuItem key={s.id} onClick={() => onMove(s.id)}>{s.first_name} {s.last_name}</DropdownMenuItem>)}
            <DropdownMenuSeparator />
            {p.kind !== "blank" && <DropdownMenuItem onClick={() => onKind("blank")}>Mark blank</DropdownMenuItem>}
            {p.kind !== "extra" && <DropdownMenuItem onClick={() => onKind("extra")}>Mark extra</DropdownMenuItem>}
            {p.kind !== "unassigned" && <DropdownMenuItem onClick={() => onKind("unassigned")}>Unassign</DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={onDelete}>Delete page</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
