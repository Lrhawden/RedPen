import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { EmptyState, PageHeader } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { billingEstimate } from "@/lib/billing.functions";
import { formatPence } from "@/lib/billing";
import { assessmentsQuery, classesQuery, papersQuery, profileQuery, scriptStatusesQuery } from "@/lib/data";
import { BUSY_STATUSES, listStatus } from "@/lib/marking-progress";
import { cn } from "@/lib/utils";
import { useFieldGuide } from "@/hooks/use-field-guide";

export const Route = createFileRoute("/_authenticated/assessments/")({
  head: () => ({ meta: [{ title: "Assessments — RedPen" }, { name: "description", content: "Link a class to a paper, print sheets and upload scans." }, { property: "og:title", content: "Assessments — RedPen" }, { property: "og:description", content: "Link a class to a paper, print sheets and upload scans." }] }),
  loader: ({ context }) => Promise.all([
    context.queryClient.ensureQueryData(assessmentsQuery),
    context.queryClient.ensureQueryData(classesQuery),
    context.queryClient.ensureQueryData(papersQuery),
    context.queryClient.ensureQueryData(profileQuery),
  ]),
  component: AssessmentsPage,
});

function AssessmentsPage() {
  const { data: list } = useSuspenseQuery(assessmentsQuery);
  const [open, setOpen] = useState(false);
  const { data: papers } = useSuspenseQuery(papersQuery);
  // With no assessment yet and a paper ready to sit, New assessment is the next step and glows.
  const glowNew = list.length === 0 && !open && papers.some((p) => p.status === "ready");
  // Where each assessment's marking has got to, refreshed every few seconds while any of them is being marked.
  const { data: statuses = [] } = useQuery({ ...scriptStatusesQuery, refetchInterval: (q) => ((q.state.data ?? []).some((s) => BUSY_STATUSES.includes(s.status ?? "pending")) ? 8000 : false) });
  return (
    <>
      <PageHeader title="Assessments" description="Link a class to a paper, print sheets and upload scans." action={<Button className={cn(glowNew && "glow")} onClick={() => setOpen(true)}><Plus className="h-4 w-4" />New assessment</Button>} />
      {list.length === 0 ? (
        <EmptyState image="print" title="No assessments yet" body="Choose a class and a ready paper to get started." action={<Button onClick={() => setOpen(true)}>New assessment</Button>} />
      ) : (
        <div className="grid gap-3">
          {list.map((a) => (
            <Link key={a.id} to="/assessments/$assessmentId" params={{ assessmentId: a.id }} className="rounded-lg border bg-card p-4 transition-colors hover:border-ring">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">{a.title || a.papers?.title}</span>
                {(() => {
                  const status = listStatus(statuses.filter((s) => s.assessment_id === a.id));
                  if (!status) return null;
                  return <Badge variant={status.tone === "problem" ? "destructive" : "secondary"} className="gap-1.5 font-normal">{status.tone === "working" && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}{status.text}</Badge>;
                })()}
              </div>
              <div className="text-sm text-muted-foreground">{a.classes?.name} · {a.papers?.title} · {new Date(a.created_at).toLocaleDateString("en-GB")}</div>
            </Link>
          ))}
        </div>
      )}
      <NewAssessment open={open} onOpenChange={setOpen} />
    </>
  );
}

function NewAssessment({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: classes } = useSuspenseQuery(classesQuery);
  const { data: papers } = useSuspenseQuery(papersQuery);
  const { data: profile } = useSuspenseQuery(profileQuery);
  const ready = papers.filter((p) => p.status === "ready");
  const [classId, setClassId] = useState("");
  const [paperId, setPaperId] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  // Filled in one field at a time: the class glows, then the paper, then the title, then Create.
  const guide = useFieldGuide([
    { key: "class", done: !!classId, required: true },
    { key: "paper", done: !!paperId, required: true },
    { key: "title", done: !!title.trim() },
  ]);
  const { reset } = guide;
  // Pay per batch: the most this class set can cost, before anything is printed (billing.ts).
  const estimateFn = useServerFn(billingEstimate);
  const { data: estimate } = useQuery({
    queryKey: ["billing-estimate", classId, paperId],
    queryFn: () => estimateFn({ data: { classId, paperId } }),
    enabled: open && !!classId && !!paperId,
    staleTime: 60_000,
  });
  useEffect(() => { if (open) reset(); }, [open, reset]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!classId || !paperId) return;
    setBusy(true);
    const { data, error } = await supabase.from("assessments")
      .insert({ teacher_id: profile.id, class_id: classId, paper_id: paperId, title: title.trim() || null })
      .select("id").single();
    setBusy(false);
    if (error || !data) { toast.error("Couldn't create the assessment."); return; }
    qc.invalidateQueries({ queryKey: ["assessments"] });
    onOpenChange(false);
    navigate({ to: "/assessments/$assessmentId", params: { assessmentId: data.id } });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle className="font-display text-2xl font-medium">New assessment</DialogTitle></DialogHeader>
        <form onSubmit={create} className="grid gap-4">
          <div className="grid gap-1.5"><Label>Class</Label>
            <Select value={classId} onValueChange={setClassId}><SelectTrigger className={guide.glow("class")} {...guide.track("class")}><SelectValue placeholder={classes.length ? "Choose a class" : "Add a class first"} /></SelectTrigger>
              <SelectContent>{classes.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select>
          </div>
          <div className="grid gap-1.5"><Label>Paper</Label>
            <Select value={paperId} onValueChange={(v) => { setPaperId(v); if (!title) setTitle(ready.find((p) => p.id === v)?.title ?? ""); }}>
              <SelectTrigger className={guide.glow("paper")} {...guide.track("paper")}><SelectValue placeholder={ready.length ? "Choose a ready paper" : "No papers are ready yet"} /></SelectTrigger>
              <SelectContent>{ready.map((p) => <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>)}</SelectContent></Select>
          </div>
          <div className="grid gap-1.5"><Label htmlFor="at">Title</Label><Input id="at" className={guide.glow("title")} {...guide.track("title")} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Year 10 mock — Physics 1" /></div>
          {estimate && !estimate.free && estimate.students > 0 && estimate.pages > 0 && (
            <p className="rounded-md border bg-muted/40 p-3 text-sm">
              Marking costs up to <strong className="font-medium">{formatPence(estimate.upToPence)}</strong> ({estimate.students} student{estimate.students === 1 ? "" : "s"} × {estimate.pages} page{estimate.pages === 1 ? "" : "s"} at 2p{estimate.setupDue ? ", plus £3 once for a new paper" : ""}). You pay only for the pages you scan, after uploading them.
            </p>
          )}
          <DialogFooter><Button type="submit" className={guide.glow("submit")} disabled={busy || !classId || !paperId}>Create</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
